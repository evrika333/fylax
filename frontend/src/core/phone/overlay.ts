/** The full-screen Lemon overlay on the phone (levels 5-7): data only, drawn by <LemonOverlay>. */
import type { Pattern } from '@/data/types';

/** text with optional bold runs: ['Money actions are locked until ', { b: 'Eleni' }, ' answers.'] */
export type Rich = Array<string | { b: string }>;

export interface OverlayButton {
  label: string;
  tone: 'red' | 'pri' | 'ghost' | '';
  onClick: () => void;
  /** stable id for the yes / no answers of the voice check */
  id?: 'vcYes' | 'vcNo';
  disabled?: boolean;
}

export interface VoiceState {
  caption: string;
  /** bumps on every new caption (restarts its fade-in) */
  captionKey: number;
  mic: string;
  heard: string;
  log: Array<{ who: 'ai' | 'me'; text: string }>;
  speaking: boolean;
}

export interface Overlay {
  kind: 'hold' | 'voice' | 'guardian' | 'gdone';
  level: number;
  icon: 'pause' | 'voice' | 'heart' | 'check' | 'block' | 'phone';
  title: string;
  el?: string;
  body?: Rich;
  reasons: Pattern[];
  buttons: OverlayButton[];
  /** the voice check concluded "scam" */
  scam?: boolean;
  /** the guardian's answer */
  result?: 'approve' | 'block' | 'call';
  /** waiting for the guardian */
  wait?: { name: string; nobody: boolean };
  voice?: VoiceState;
}
