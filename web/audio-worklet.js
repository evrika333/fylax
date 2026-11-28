// AudioWorklet processors for the Lemon call pages.
// capture: mic (context rate) -> low-pass + resample -> 16 kHz mono Int16, 20 ms frames (320 samples)
// player : 16 kHz Int16 frames from the other party -> jitter buffer -> context rate
// Audio only ever lives in these small buffers and the WebSocket; nothing touches storage.

const OUT_RATE = 16000;
const FRAME = 320;

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / OUT_RATE;      // input samples per output sample
    this.pos = 0;                            // fractional read position into the stream
    this.prev = 0;                           // last low-passed input sample
    this.lp = 0;
    this.a = 1 - Math.exp(-2 * Math.PI * 6500 / sampleRate);
    this.frame = new Int16Array(FRAME);
    this.n = 0;
    this.muted = false;
    this.level = 0;
    this.port.onmessage = (e) => { if (e.data && 'mute' in e.data) this.muted = !!e.data.mute; };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let peak = 0;
    for (let i = 0; i < ch.length; i++) {
      const x = this.muted ? 0 : ch[i];
      const prev = this.lp;
      this.lp += this.a * (x - this.lp);
      // emit every output sample whose position falls between prev (i-1) and this (i)
      while (this.pos <= 1) {
        const v = prev + (this.lp - prev) * this.pos;
        const s = Math.max(-1, Math.min(1, v));
        this.frame[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        if (Math.abs(s) > peak) peak = Math.abs(s);
        if (this.n === FRAME) {
          const out = this.frame;
          this.port.postMessage(out.buffer, [out.buffer]);
          this.frame = new Int16Array(FRAME);
          this.n = 0;
        }
        this.pos += this.step;
      }
      this.pos -= 1;
    }
    this.level = Math.max(peak, this.level * 0.92);
    if ((currentFrame / 128) % 8 === 0) this.port.postMessage({ level: this.level });
    return true;
  }
}

class PlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = OUT_RATE * 2;               // 2 s ring at 16 kHz
    this.buf = new Float32Array(this.size);
    this.w = 0; this.r = 0;                 // absolute sample counters
    this.step = OUT_RATE / sampleRate;      // 16 kHz samples per output sample
    this.frac = 0;
    this.started = false;
    this.target = OUT_RATE * 0.12;          // 120 ms jitter buffer
    this.port.onmessage = (e) => {
      if (e.data === 'flush') { this.buf.fill(0); this.r = this.w; this.started = false; return; }
      const pcm = new Int16Array(e.data);
      for (let i = 0; i < pcm.length; i++) { this.buf[this.w % this.size] = pcm[i] / 32768; this.w++; }
      if (this.w - this.r > OUT_RATE * 0.5) this.r = this.w - this.target; // too far behind: drop
    };
  }
  process(_, outputs) {
    const out = outputs[0][0];
    if (!out) return true;
    const avail = this.w - this.r;
    if (!this.started) { if (avail < this.target) { out.fill(0); return true; } this.started = true; }
    for (let i = 0; i < out.length; i++) {
      if (this.w - this.r < 2) { out[i] = 0; this.started = false; continue; }
      const a = this.buf[this.r % this.size], b = this.buf[(this.r + 1) % this.size];
      out[i] = a + (b - a) * this.frac;
      this.frac += this.step;
      while (this.frac >= 1) { this.frac -= 1; this.r++; }
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}

registerProcessor('fylax-capture', CaptureProcessor);
registerProcessor('fylax-player', PlayerProcessor);
