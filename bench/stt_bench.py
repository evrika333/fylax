"""Benchmark faster-whisper (int8, CPU) on Greek + English FLEURS clips and on the
synthetic scam-call lines. Prints per-model latency, real-time factor and WER.

Usage: .venv/bin/python bench/stt_bench.py [--models small,medium] [--n 10] [--threads 4]
Clips: bench/clips/fleurs/{el_gr,en_us}-dev.{tsv,tar.gz} (downloaded separately).
"""
import argparse, csv, io, json, os, re, sys, tarfile, time, unicodedata, wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
CLIPS = ROOT / "clips" / "fleurs"


def strip_accents(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def norm(s):
    s = strip_accents(s.lower())
    s = re.sub(r"[^\w\s]", " ", s)
    return s.split()


def wer(ref, hyp):
    r, h = norm(ref), norm(hyp)
    d = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(h) + 1):
            cur = d[j]
            d[j] = min(d[j] + 1, d[j - 1] + 1, prev + (r[i - 1] != h[j - 1]))
            prev = cur
    return d[len(h)] / max(1, len(r))


def read_wav(data):
    """Minimal RIFF reader: PCM16 or float32 mono/stereo -> float32 mono."""
    import struct
    pos, fmt, sr, ch, bits, pcm = 12, None, None, None, None, None
    while pos + 8 <= len(data):
        cid, size = data[pos:pos + 4], struct.unpack('<I', data[pos + 4:pos + 8])[0]
        body = data[pos + 8:pos + 8 + size]
        if cid == b'fmt ':
            fmt, ch, sr = struct.unpack('<HHI', body[:8]); bits = struct.unpack('<H', body[14:16])[0]
        elif cid == b'data':
            pcm = body
        pos += 8 + size + (size & 1)
    a = np.frombuffer(pcm, np.float32) if fmt == 3 else np.frombuffer(pcm, np.int16).astype(np.float32) / 32768
    if ch > 1:
        a = a.reshape(-1, ch).mean(1)
    return a.astype(np.float32), sr


def load_fleurs(lang, n):
    rows, seen = [], set()
    with open(CLIPS / f"{lang}-dev.tsv", encoding="utf-8") as f:
        for row in csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            if row[0] in seen:
                continue
            seen.add(row[0])
            rows.append((row[1], row[2]))
    want = dict(rows[: n * 3])
    out = []
    with tarfile.open(CLIPS / f"{lang}-dev.tar.gz") as tf:
        for m in tf:
            name = os.path.basename(m.name)
            if name in want:
                a, sr = read_wav(tf.extractfile(m).read())
                assert sr == 16000, sr
                if 3.0 < len(a) / sr < 14.0:
                    out.append((name, want[name], a))
                if len(out) >= n:
                    break
    return out


def load_script_clips():
    p = ROOT / "clips" / "script" / "index.json"
    if not p.exists():
        return {}
    idx = json.loads(p.read_text())
    out = {}
    for item in idx:
        with wave.open(str(ROOT / "clips" / "script" / item["file"])) as w:
            a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
        out.setdefault(item["lang"], []).append((item["file"], item["text"], a))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default="small,medium")
    ap.add_argument("--n", type=int, default=10)
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--beam", type=int, default=1)
    args = ap.parse_args()

    from faster_whisper import WhisperModel

    sets = {"el (FLEURS)": ("el", load_fleurs("el_gr", args.n)), "en (FLEURS)": ("en", load_fleurs("en_us", args.n))}
    for lang, clips in load_script_clips().items():
        sets[f"{lang} (scam script, TTS)"] = (lang, clips)

    results = {}
    for model_name in args.models.split(","):
        t0 = time.perf_counter()
        model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=args.threads)
        load_s = time.perf_counter() - t0
        # warm-up
        model.transcribe(np.zeros(16000, np.float32), language="en", beam_size=1)
        for set_name, (lang, clips) in sets.items():
            lat, dur, wers = [], [], []
            for name, ref, a in clips:
                t = time.perf_counter()
                segs, _ = model.transcribe(a, language=lang, beam_size=args.beam, vad_filter=False,
                                           condition_on_previous_text=False, without_timestamps=True)
                hyp = " ".join(s.text for s in segs).strip()
                lat.append(time.perf_counter() - t)
                dur.append(len(a) / 16000)
                wers.append(wer(ref, hyp))
            r = {
                "clips": len(clips),
                "avg_audio_s": round(float(np.mean(dur)), 2),
                "avg_latency_s": round(float(np.mean(lat)), 2),
                "p90_latency_s": round(float(np.percentile(lat, 90)), 2),
                "rtf": round(float(np.sum(lat) / np.sum(dur)), 3),
                "wer": round(float(np.mean(wers)), 3),
                # latency for a 2 s partial window ~= rtf * 2 s + fixed overhead; measured directly below
            }
            # direct partial-window measurement: first 2 s of each clip
            pl = []
            for _, _, a in clips[:5]:
                t = time.perf_counter()
                list(model.transcribe(a[: 32000], language=lang, beam_size=1, without_timestamps=True,
                                      condition_on_previous_text=False)[0])
                pl.append(time.perf_counter() - t)
            r["partial_2s_latency_s"] = round(float(np.mean(pl)), 2)
            results[f"{model_name} | {set_name}"] = r
            print(f"{model_name:7s} {set_name:26s} {json.dumps(r)}", flush=True)
        results[f"{model_name} | load_s"] = round(load_s, 1)
        del model
    out = ROOT / f"results-threads{args.threads}.json"
    out.write_text(json.dumps(results, indent=1, ensure_ascii=False))
    print("wrote", out)


if __name__ == "__main__":
    main()
