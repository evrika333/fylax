import { wsUrl } from './format';

export interface SocketHandlers<In> {
  onMessage: (msg: In) => void;
  onBinary?: (data: ArrayBuffer) => void;
  onOpen?: () => void;
  /** return false to stop reconnecting (e.g. the server said another screen holds the slot) */
  onClose?: (ev: CloseEvent) => boolean | void;
}

/**
 * A WebSocket that reconnects by itself and parses JSON. Messages sent while it is down are dropped
 * unless `queue` is true (then they go out as soon as it reconnects).
 */
export class LiveSocket<In, Out extends object> {
  private ws: WebSocket | null = null;
  private outbox: string[] = [];
  private stopped = false;
  online = false;

  constructor(
    private readonly path: () => string,
    private readonly handlers: SocketHandlers<In>,
    private readonly retryMs = 1200,
  ) {}

  connect(): void {
    this.stopped = false;
    const ws = new WebSocket(wsUrl(this.path()));
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.online = true;
      while (this.outbox.length) ws.send(this.outbox.shift()!);
      this.handlers.onOpen?.();
    };
    ws.onclose = (ev) => {
      this.online = false;
      const again = this.handlers.onClose?.(ev);
      if (again !== false && !this.stopped) setTimeout(() => this.connect(), this.retryMs);
    };
    ws.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) return this.handlers.onBinary?.(ev.data);
      try { this.handlers.onMessage(JSON.parse(ev.data as string) as In); } catch { /* not JSON: ignore */ }
    };
  }

  send(msg: Out, queue = false): void {
    const s = JSON.stringify(msg);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(s);
    else if (queue) this.outbox.push(s);
  }

  sendBinary(data: ArrayBuffer): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(data);
  }

  /** close and stop reconnecting */
  close(): void {
    this.stopped = true;
    try { this.ws?.close(); } catch { /* already closed */ }
  }
}
