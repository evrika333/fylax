/**
 * Call audio for the customer phone: microphone → 16 kHz PCM frames to the server, the caller's
 * voice ← server frames into a player worklet (same worklet as /call). Speech-to-text runs on the
 * server; nothing is stored in the browser.
 */
import { routeThroughEchoCanceller, type EchoRoute } from './echoCancel';

export interface CallAudioHooks {
  /** a 16 kHz PCM frame from the microphone, ready to send */
  onFrame: (frame: ArrayBuffer) => void;
  /** microphone level 0…1 (for the meter) */
  onLevel: (level: number) => void;
  /** a one-line status for the call screen */
  onStatus: (text: string) => void;
}

export class CallAudio {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private capture: AudioWorkletNode | null = null;
  private player: AudioWorkletNode | null = null;
  private echo: Promise<EchoRoute> | null = null;
  private muted = false;

  constructor(private readonly hooks: CallAudioHooks) {}

  get running(): boolean { return !!this.ctx; }

  async start(): Promise<void> {
    if (this.ctx) { await this.ctx.resume(); return; }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule('/audio-worklet.js');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      this.hooks.onStatus(`no microphone (${(e as Error).name || (e as Error).message}): you can listen, not talk`);
    }
    const player = new AudioWorkletNode(ctx, 'fylax-player', { numberOfInputs: 0, outputChannelCount: [2] });
    player.connect(ctx.destination);
    if (this.stream) {
      const cap = new AudioWorkletNode(ctx, 'fylax-capture', { numberOfOutputs: 0 });
      ctx.createMediaStreamSource(this.stream).connect(cap);
      cap.port.onmessage = (e) => {
        if (e.data instanceof ArrayBuffer) return this.hooks.onFrame(e.data);
        if (e.data?.level !== undefined) this.hooks.onLevel(Math.min(1, e.data.level * 2.2));
      };
      this.capture = cap;
    }
    // laptop loudspeakers: route the caller's voice through Chrome's echo canceller once that path is up
    this.echo = routeThroughEchoCanceller(ctx, player);
    const hasMic = !!this.stream;
    this.echo.then((r) => { if (this.ctx && hasMic) this.hooks.onStatus(r.mode === 'aec' ? 'speaker on · echo cancelling on' : 'speaker on · headphones avoid echo'); });
    await ctx.resume();
    this.ctx = ctx; this.player = player;
    if (this.muted) this.capture?.port.postMessage({ mute: true });
  }

  /** the caller's voice: a PCM frame from the server */
  play(frame: ArrayBuffer): void { this.player?.port.postMessage(frame, [frame]); }

  setMuted(on: boolean): void {
    this.muted = on;
    this.capture?.port.postMessage({ mute: on });
  }

  stop(): void {
    if (!this.ctx) return;
    this.echo?.then((r) => r.close());
    this.player?.port.postMessage('flush');
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx.close();
    this.ctx = null; this.stream = null; this.capture = null; this.player = null; this.echo = null;
    this.hooks.onLevel(0);
  }
}
