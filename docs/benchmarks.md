# Speech-to-text benchmarks

Machine: a laptop CPU (Intel i5-1035G1, 8 threads, no GPU), 4 threads per engine.
Scripts: `bench/stt_bench.py`, `bench/parakeet_bench.py`; raw numbers in `bench/results-*.json`.
Data: 10 FLEURS dev clips per language (real speech, ~9 s each) plus the synthetic call scripts (Piper TTS, `bench/make_clips.py`).

| Engine | Greek WER | Greek latency / utterance | 2 s partial | English WER | English latency |
|---|---|---|---|---|---|
| faster-whisper **small** int8 | 31.4 % | 1.99 s | 2.11 s | 3.7 % | 1.73 s |
| faster-whisper **medium** int8 | 26.2 % | 6.87 s (too slow) | 4.76 s | 3.6 % | 5.14 s (too slow) |
| **Parakeet TDT 0.6B v3 Greek** int8 | **10.3 %** | **0.68 s** | **0.30 s** | n/a | n/a |

**Chosen:** Parakeet for Greek, Whisper small for English, Russian and auto-detect (`config.toml [stt]`). Medium misses the ~3 s budget. Whisper pads every chunk to 30 s, so its partial results cost as much as full utterances; Parakeet's cost scales with the audio length.

**Caveats.** FLEURS may overlap with Parakeet's training data. The model card reports 26 % (fp32) / 34 % (int8) WER on Cypriot Greek, which is the realistic number; the scam-cue rules are fuzzy for that reason. On the synthetic Greek TTS voice Whisper hallucinated badly (WER 109 %) and Parakeet scored 39 %, yet every scam cue in the script was still detected.

**End-to-end transcript delay in live calls** (speech ends → text on the dashboard, including the 600 ms end-of-speech wait): median 0.85–0.93 s, p90 1.5–2.2 s for Call B in Greek, locally and through the public tunnel; median 1.2 s for Call A.

The models (~2 GB) download from Hugging Face on first start. `FYLAX_STT=0` skips them.
