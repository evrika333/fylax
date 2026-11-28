import { useSyncExternalStore } from 'react';
import type { Emitter } from '@/core/emitter';

/**
 * Re-render when a model emits `change`. Changes are batched to one render per animation frame,
 * so a burst of server events (a snapshot replay) costs a single render.
 */
export function useModel<M extends Emitter<{ change: void } & Record<string, unknown>>>(model: M): M {
  useSyncExternalStore(
    (notify) => subscribe(model, notify),
    () => versions.get(model) ?? 0,
  );
  return model;
}

const versions = new WeakMap<object, number>();
const subs = new WeakMap<object, { listeners: Set<() => void>; frame: number }>();

function subscribe(model: Emitter<{ change: void } & Record<string, unknown>>, notify: () => void): () => void {
  let s = subs.get(model);
  if (!s) {
    const entry = { listeners: new Set<() => void>(), frame: 0 };
    s = entry;
    subs.set(model, entry);
    model.on('change', () => {
      if (entry.frame) return;
      entry.frame = requestAnimationFrame(() => {
        entry.frame = 0;
        versions.set(model, (versions.get(model) ?? 0) + 1);
        entry.listeners.forEach((fn) => fn());
      });
    });
  }
  s.listeners.add(notify);
  return () => s!.listeners.delete(notify);
}
