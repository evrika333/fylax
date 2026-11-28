/** A tiny typed event emitter (models notify the UI and each other through it). */
export class Emitter<Events extends Record<string, unknown>> {
  private handlers: { [K in keyof Events]?: Set<(e: Events[K]) => void> } = {};

  on<K extends keyof Events>(type: K, fn: (e: Events[K]) => void): () => void {
    (this.handlers[type] ??= new Set()).add(fn);
    return () => this.handlers[type]?.delete(fn);
  }

  emit<K extends keyof Events>(type: K, e: Events[K]): void {
    this.handlers[type]?.forEach((fn) => fn(e));
  }
}
