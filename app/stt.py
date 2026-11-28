"""Streaming speech-to-text on the server CPU.

Per speaker: a FIXED-SIZE int16 ring buffer in RAM (never written to disk), WebRTC VAD
on 30 ms frames to cut utterances, a partial transcript every ~1.2 s while someone is
talking and a final one at the end of the utterance. At call end the ring is zeroed.

Engines: faster-whisper (int8) or the Greek Parakeet TDT fine-tune (int8 ONNX via
onnx-asr). Both take float32 16 kHz numpy arrays; no audio file is ever created.
"""
from __future__ import annotations

import asyncio
import logging
import re
import threading
import time
from collections.abc import Awaitable, Callable
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import webrtcvad

log = logging.getLogger("fylax.stt")
SR = 16000
FRAME = 480  # 30 ms
FRAME_MS = 30
START_FRAMES = 3        # ~90 ms of speech starts an utterance
LEAD_IN_FRAMES = 13     # an utterance starts 13 frames (390 ms) before the frame that confirmed speech
MIN_AUDIO_S = 0.35      # shorter chunks are not sent to the ASR
NO_SPEECH_MAX = 0.7     # whisper segments above this no-speech probability are dropped
COMPRESSION_MAX = 2.4   # ... and above this compression ratio (repetition loops)

# Whisper's well-known silence/noise hallucinations (subtitle credits etc.)
_HALLU = re.compile(r"(υπότιτλοι|subtitles|amara\.org|thank you for watching|ευχαριστώ που παρακολουθήσατε|"
                    r"продолжение следует|субтитры|redacted|www\.|\.com)", re.I)


class Engine:
    """Loads the ASR model once; transcribe() is thread-safe enough for N workers."""

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.name = cfg.get("engine", "whisper")
        self.model_name = cfg["model"]
        self.ready = False
        self.error = None
        self.pool = ThreadPoolExecutor(max_workers=int(cfg.get("workers", 2)), thread_name_prefix="stt")
        self._whisper = None
        self._parakeet = None
        self._lock = threading.Lock()

    def load(self) -> None:
        """Download (first run) and load the model(s), then warm them up. Errors are kept in .error, never raised."""
        t = time.perf_counter()
        try:
            if self.name == "parakeet":
                import onnx_asr
                import onnxruntime as ort
                from huggingface_hub import snapshot_download
                path = snapshot_download("myned-ai/parakeet-tdt-0.6b-v3-greek",
                                         allow_patterns=["config.json", "vocab.txt", "nemo128.onnx", "*.int8.onnx"])
                so = ort.SessionOptions()
                so.intra_op_num_threads = int(self.cfg.get("cpu_threads", 4))
                self._parakeet = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", path, quantization="int8", sess_options=so)
                self._parakeet.recognize(np.zeros(SR, np.float32))
            if self.name == "whisper" or self.cfg.get("whisper_for_non_greek", True):
                from faster_whisper import WhisperModel
                self._whisper = WhisperModel(self.model_name, device="cpu", compute_type=self.cfg.get("compute_type", "int8"),
                                             cpu_threads=int(self.cfg.get("cpu_threads", 4)),
                                             num_workers=int(self.cfg.get("workers", 2)))
                list(self._whisper.transcribe(np.zeros(SR, np.float32), language="en", beam_size=1)[0])
            self.ready = True
            log.info("stt ready: %s/%s in %.1fs", self.name, self.model_name, time.perf_counter() - t)
        except Exception as e:  # noqa: BLE001  any load failure: Lemon keeps running without speech-to-text
            self.error = f"{type(e).__name__}: {e}"
            log.error("stt load failed: %s", self.error)

    def label(self) -> str:
        """Human-readable engine description for the dashboard."""
        if self.name == "parakeet":
            return f"parakeet-tdt-0.6b-v3-greek int8 (el) + whisper-{self.model_name} int8 (en/ru)"
        return f"faster-whisper {self.model_name} {self.cfg.get('compute_type', 'int8')}"

    def transcribe(self, audio: np.ndarray, lang: str | None) -> str:
        """float32 16 kHz mono -> text ('' when not ready, silent or a known hallucination). Greek goes to Parakeet if loaded."""
        if not self.ready:
            return ""
        if self._parakeet is not None and lang == "el":
            return (self._parakeet.recognize(audio) or "").strip()
        segs, _info = self._whisper.transcribe(
            audio, language=lang, beam_size=1, temperature=0.0, vad_filter=False,
            condition_on_previous_text=False, without_timestamps=True, no_speech_threshold=0.6,
            compression_ratio_threshold=2.2, log_prob_threshold=-1.0)
        out = []
        for s in segs:
            if s.no_speech_prob > NO_SPEECH_MAX or s.compression_ratio > COMPRESSION_MAX:
                continue
            out.append(s.text)
        text = " ".join(out).strip()
        return "" if _HALLU.search(text) else text


class RingBuffer:
    """Fixed-size int16 ring. Holds at most `seconds` of audio; overwritten in place."""

    def __init__(self, seconds: float):
        self.buf = np.zeros(int(seconds * SR), np.int16)
        self.n = len(self.buf)
        self.total = 0  # absolute samples written

    def write(self, pcm: np.ndarray) -> None:
        """Append samples, overwriting the oldest (only the last `seconds` are kept)."""
        k = len(pcm)
        if k >= self.n:
            pcm = pcm[-self.n:]
            k = self.n
        start = self.total % self.n
        end = start + k
        if end <= self.n:
            self.buf[start:end] = pcm
        else:
            cut = self.n - start
            self.buf[start:] = pcm[:cut]
            self.buf[:end - self.n] = pcm[cut:]
        self.total += len(pcm)

    def read(self, abs_start: int, abs_end: int) -> np.ndarray:
        """Copy of samples [abs_start, abs_end) in absolute sample numbers, clipped to what is still in the ring."""
        abs_start = max(abs_start, self.total - self.n)
        k = abs_end - abs_start
        if k <= 0:
            return np.zeros(0, np.int16)
        s = abs_start % self.n
        if s + k <= self.n:
            return self.buf[s:s + k].copy()
        return np.concatenate([self.buf[s:], self.buf[:k - (self.n - s)]])

    def wipe(self) -> int:
        """Zero the buffer in place; returns the bytes cleared."""
        self.buf.fill(0)
        return self.buf.nbytes


ResultCb = Callable[[dict], Awaitable[None]]


class SpeakerStream:
    """VAD-chunked streaming ASR for one side of the call."""

    def __init__(self, role: str, engine: Engine, cfg: dict, lang_getter: Callable[[], str | None], on_result: ResultCb):
        self.role = role
        self.engine = engine
        self.lang = lang_getter
        self.on_result = on_result
        self.ring = RingBuffer(float(cfg.get("ring_seconds", 12)))
        self.vad = webrtcvad.Vad(int(cfg.get("vad_aggressiveness", 2)))
        self.partial_every = int(float(cfg.get("partial_every_s", 1.2)) * SR)
        self.endpoint_frames = int(int(cfg.get("endpoint_silence_ms", 600)) / FRAME_MS)
        self.max_utt = int(float(cfg.get("max_utterance_s", 9)) * SR)
        self._pending = np.zeros(0, np.int16)
        self.in_speech = False
        self.voiced_run = 0
        self.silence_run = 0
        self.utt_start = 0
        self.utt_id = 0
        self.last_partial_at = 0
        self.last_voiced_wall = 0.0
        self.busy = False
        self.want_final: tuple | None = None
        self.bytes_in = 0
        self.closed = False
        self.loop = asyncio.get_running_loop()

    def feed(self, data: bytes) -> None:
        """16-bit little-endian PCM from the phone: into the ring, then VAD frame by frame."""
        if self.closed:
            return
        self.bytes_in += len(data)
        pcm = np.frombuffer(data, np.int16)
        self.ring.write(pcm)
        self._pending = np.concatenate([self._pending, pcm]) if len(self._pending) else pcm.copy()
        base = self.ring.total - len(self._pending)
        off = 0
        while len(self._pending) - off >= FRAME:
            frame = self._pending[off:off + FRAME]
            self._frame(frame, base + off + FRAME)
            off += FRAME
        self._pending = self._pending[off:].copy()

    def _frame(self, frame: np.ndarray, abs_end: int) -> None:
        voiced = self.vad.is_speech(frame.tobytes(), SR)
        if voiced:
            self.voiced_run += 1
            self.silence_run = 0
            self.last_voiced_wall = time.time()
        else:
            self.voiced_run = 0
            self.silence_run += 1
        if not self.in_speech:
            if self.voiced_run >= START_FRAMES:  # ~90 ms of speech starts an utterance (keep 300 ms lead-in)
                self.in_speech = True
                self.utt_id += 1
                self.utt_start = max(0, abs_end - FRAME * LEAD_IN_FRAMES)
                self.last_partial_at = abs_end
            return
        length = abs_end - self.utt_start
        if self.silence_run >= self.endpoint_frames or length >= self.max_utt:
            end = abs_end - (self.silence_run - START_FRAMES) * FRAME if self.silence_run >= self.endpoint_frames else abs_end
            self.in_speech = False
            self._schedule(self.utt_id, self.utt_start, end, final=True)
            return
        if abs_end - self.last_partial_at >= self.partial_every and not self.busy:
            self.last_partial_at = abs_end
            self._schedule(self.utt_id, self.utt_start, abs_end, final=False)

    def _schedule(self, uid: int, start: int, end: int, final: bool) -> None:
        if self.busy:
            if final:
                self.want_final = (uid, start, end)
            return
        self.busy = True
        audio = self.ring.read(start, end)
        self.loop.create_task(self._run(uid, audio, final, time.time()))

    async def _run(self, uid: int, audio_i16: np.ndarray, final: bool, t_audio_end: float) -> None:
        try:
            if len(audio_i16) >= int(MIN_AUDIO_S * SR):
                audio = audio_i16.astype(np.float32) / 32768.0
                t0 = time.perf_counter()
                text = await self.loop.run_in_executor(self.engine.pool, self.engine.transcribe, audio, self.lang())
                asr_ms = (time.perf_counter() - t0) * 1000
                audio.fill(0)
                if text and not self.closed:
                    await self.on_result({"role": self.role, "utt": uid, "final": final, "text": text,
                                          "asr_ms": round(asr_ms), "delay_ms": round((time.time() - t_audio_end) * 1000),
                                          "since_speech_ms": round((time.time() - self.last_voiced_wall) * 1000) if final else None,
                                          "audio_s": round(len(audio_i16) / SR, 2)})
            audio_i16.fill(0)
        except Exception as e:  # noqa: BLE001  (never log audio or text)
            log.error("stt job failed: %s", type(e).__name__)
        finally:
            self.busy = False
            if self.want_final and not self.closed:
                uid, s, e = self.want_final
                self.want_final = None
                self._schedule(uid, s, e, final=True)

    def flush(self) -> None:
        """End of call: finalise an utterance in progress."""
        if self.in_speech:
            self.in_speech = False
            self._schedule(self.utt_id, self.utt_start, self.ring.total, final=True)

    def wipe(self) -> dict:
        """Call end: stop, zero the ring and pending samples, report what was cleared."""
        self.closed = True
        ring_bytes = self.ring.wipe()
        if len(self._pending):
            self._pending.fill(0)
        self._pending = np.zeros(0, np.int16)
        return {"ring_bytes": ring_bytes, "audio_bytes_processed": self.bytes_in}
