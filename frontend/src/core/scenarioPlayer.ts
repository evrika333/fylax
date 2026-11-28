/**
 * Plays one of the scenarios step by step: reset, then every STEP_MS it lights the next behaviour
 * pattern through the server (op "pattern" with a line of narration), so every open screen follows.
 * It waits while the phone is busy with the customer or the guardian (a prevention step is "wait").
 */
import { SCENARIOS } from '@/data/levels';
import type { Scenario } from '@/data/types';
import { LEVEL, PATTERN, type SessionModel } from './session';

export const STEP_MS = 2600;

export class ScenarioPlayer {
  scenario: Scenario | null = null;
  index = 0;
  paused = false;
  waiting = false;
  private timer = 0;

  constructor(private readonly session: SessionModel) {
    // resume (or pause) when the phone's prevention steps change
    session.on('change', () => this.waitCheck());
  }

  get active(): boolean { return !!this.scenario; }

  /** the highest level a scenario reaches */
  static topLevel(s: Scenario): number { return Math.max(...s.steps.map((x) => PATTERN[x.id]?.level || 1)); }

  start(id: string): void {
    const sc = SCENARIOS.find((x) => x.id === id);
    if (!sc) return;
    this.stop();
    this.session.send({ op: 'reset' });
    this.scenario = sc; this.index = 0; this.paused = false; this.waiting = false;
    this.session.playing = true;
    this.session.narration = { scenario: sc.name, step: 0, of: sc.steps.length, note: sc.blurb, lv: 1 };
    this.timer = window.setTimeout(() => this.step(), 900);   // give the reset snapshot time to arrive
    this.changed();
  }

  step(force = false): void {
    const sc = this.scenario;
    if (!sc) return;
    clearTimeout(this.timer);
    if (!force && this.session.phoneWaiting()) { this.waiting = true; this.changed(); return; }   // resumes when the phone is done
    if (this.index >= sc.steps.length) return this.finish();
    const { id, note } = sc.steps[this.index++];
    this.session.send({ op: 'pattern', id, on: true, note, scenario: sc.name, step: this.index, of: sc.steps.length });
    if (!this.paused) this.timer = window.setTimeout(() => this.step(), STEP_MS);
    this.changed();
  }

  next(): void { this.waiting = false; this.step(true); }

  togglePause(): void {
    if (!this.scenario) return;
    this.paused = !this.paused;
    clearTimeout(this.timer);
    if (!this.paused) this.timer = window.setTimeout(() => this.step(), 400);
    this.changed();
  }

  stop(): void {
    clearTimeout(this.timer);
    this.scenario = null;
    this.session.playing = false;
    this.changed();
  }

  private finish(): void {
    const sc = this.scenario!;
    this.scenario = null;
    this.session.playing = false;
    const lv = this.session.level;
    this.session.narration = {
      scenario: sc.name, step: sc.steps.length, of: sc.steps.length, lv, done: true,
      note: `Finished at level ${lv} · ${LEVEL[lv].name}. "Do this now" shows how Lemon would protect the customer.`,
    };
    this.changed();
  }

  private waitCheck(): void {
    if (!this.scenario || this.paused) return;
    if (this.session.phoneWaiting()) {
      if (!this.waiting) { this.waiting = true; clearTimeout(this.timer); }
    } else if (this.waiting) {
      this.waiting = false;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.step(), 1400);
    }
  }

  private changed(): void { this.session.emit('change', undefined); }
}
