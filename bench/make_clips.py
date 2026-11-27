"""Synthesise the demo scripts with Piper TTS.

Writes bench/clips/script/:
  <script>_<n>.wav           one file per line (for the STT benchmark), index.json
  <script>_caller.wav        whole call, caller track (silence while the customer talks)
  <script>_customer.wav      whole call, customer track
The two role tracks line up in time, so two headless browsers fed one each act out
the call. A 4 s lead-in leaves time for the call to connect; a long tail stops the
fake mic from looping straight back into the script.
"""
import json, wave
from pathlib import Path

import numpy as np
from piper import PiperVoice, SynthesisConfig

from scripts import SCRIPTS

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "clips" / "script"
VOICES = ROOT / "voices"
SR_OUT = 16000

voices = {
    ("el", "caller"): ("el_GR-rapunzelina-low", 1.0),
    ("el", "customer"): ("el_GR-rapunzelina-low", 1.18),  # slower = a different-sounding speaker
    ("en", "caller"): ("en_GB-alan-medium", 1.0),
    ("en", "customer"): ("en_US-lessac-medium", 1.0),
}
_loaded = {}


def synth(lang, role, text):
    name, ls = voices[(lang, role)]
    if name not in _loaded:
        _loaded[name] = PiperVoice.load(str(VOICES / f"{name}.onnx"))
    v = _loaded[name]
    chunks = list(v.synthesize(text, syn_config=SynthesisConfig(length_scale=ls)))
    sr = chunks[0].sample_rate
    a = np.concatenate([c.audio_float_array for c in chunks]).astype(np.float32)
    if sr != SR_OUT:  # linear resample is fine for test audio
        n = int(len(a) * SR_OUT / sr)
        a = np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a).astype(np.float32)
    return a


def write(path, a):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR_OUT)
        w.writeframes((np.clip(a, -1, 1) * 32767).astype(np.int16).tobytes())


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    index = []
    for key, lines in SCRIPTS.items():
        tracks = {"caller": [np.zeros(SR_OUT * 4, np.float32)], "customer": [np.zeros(SR_OUT * 4, np.float32)]}
        for i, (role, lang, text) in enumerate(lines):
            a = synth(lang, role, text)
            f = f"{key}_{i:02d}.wav"
            write(OUT / f, a)
            index.append({"file": f, "lang": lang, "role": role, "text": text, "script": key})
            gap = np.zeros(int(SR_OUT * 1.0), np.float32)
            other = "customer" if role == "caller" else "caller"
            tracks[role] += [a, gap]
            tracks[other] += [np.zeros(len(a), np.float32), gap]
        for role, parts in tracks.items():
            parts.append(np.zeros(SR_OUT * 90, np.float32))
            write(OUT / f"{key}_{role}.wav", np.concatenate(parts))
        print(key, "ok")
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
