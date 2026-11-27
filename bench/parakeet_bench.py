"""Benchmark the Greek Parakeet TDT 0.6B v3 fine-tune (int8 ONNX via onnx-asr) on the same
clips as stt_bench.py. Usage: .venv/bin/python bench/parakeet_bench.py [--threads 4]"""
import argparse, json, sys, time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stt_bench import load_fleurs, load_script_clips, wer  # noqa: E402

ROOT = Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--n", type=int, default=10)
    args = ap.parse_args()
    import onnxruntime as ort
    import onnx_asr
    from huggingface_hub import snapshot_download

    path = snapshot_download("myned-ai/parakeet-tdt-0.6b-v3-greek",
                             allow_patterns=["config.json", "vocab.txt", "nemo128.onnx", "*.int8.onnx"])
    so = ort.SessionOptions()
    so.intra_op_num_threads = args.threads
    t0 = time.perf_counter()
    model = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", path, quantization="int8", sess_options=so)
    load_s = time.perf_counter() - t0
    model.recognize(np.zeros(16000, np.float32))

    sets = {"el (FLEURS)": load_fleurs("el_gr", args.n)}
    sc = load_script_clips()
    if "el" in sc:
        sets["el (scam script, TTS)"] = sc["el"]
    results = {"load_s": round(load_s, 1)}
    for name, clips in sets.items():
        lat, dur, wers = [], [], []
        for _, ref, a in clips:
            t = time.perf_counter()
            hyp = model.recognize(a)
            lat.append(time.perf_counter() - t)
            dur.append(len(a) / 16000)
            wers.append(wer(ref, hyp))
        pl = []
        for _, _, a in clips[:5]:
            t = time.perf_counter(); model.recognize(a[:32000]); pl.append(time.perf_counter() - t)
        r = {"clips": len(clips), "avg_audio_s": round(float(np.mean(dur)), 2),
             "avg_latency_s": round(float(np.mean(lat)), 2), "p90_latency_s": round(float(np.percentile(lat, 90)), 2),
             "rtf": round(float(np.sum(lat) / np.sum(dur)), 3), "wer": round(float(np.mean(wers)), 3),
             "partial_2s_latency_s": round(float(np.mean(pl)), 2)}
        results[name] = r
        print(f"parakeet-el-int8 {name:26s} {json.dumps(r)}", flush=True)
    (ROOT / f"results-parakeet-threads{args.threads}.json").write_text(json.dumps(results, indent=1))


if __name__ == "__main__":
    main()
