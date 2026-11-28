/**
 * The Lemon server protocol, typed. Two WebSockets:
 *   /ws/dashboard      every screen that watches the session (live demo, bank view, snatch phone)
 *   /ws/call/customer  the customer phone (the simulated phone on the live demo)
 * Field names match the Python server (app/main.py, app/session.py).
 */

// ------------------------------------------------------------------ shared shapes
export type CallPhase = 'idle' | 'armed' | 'ringing' | 'connected' | 'ended';
export type Tier = 'T0' | 'T1' | 'T2' | 'T3' | 'T4';
export interface Bilingual { el: string; en: string }

export interface CallState {
  state: CallPhase;
  caller_id?: string;
  contact?: string | null;
  scenario?: 'A' | 'B';
  phones?: Array<'caller' | 'customer'>;
  banner?: Banner | null;
}

export interface Banner { kind: 'verified' | 'not_calling' | string; el: string; en: string; agent?: string }

export interface RiskContribution { code: string; w?: number; label?: string }
export interface Risk { score: number; tier: Tier; why: string; contributions?: RiskContribution[]; hard_rules?: string[] }

export interface Payment {
  id: string;
  amount: number;
  name: string;
  iban?: string;
  tier: Tier;
  status: 'pending' | 'held' | 'blocked' | 'completed' | 'cancelled' | string;
  score: number;
  ref?: string;
}

export type DeviceKey = 'remote_app' | 'screen_share' | 'boc_sms_link' | 'app_opened_mid_call';
export type Device = Partial<Record<DeviceKey, boolean>>;

export interface Guardian { name: string; relation: string; phone?: string }
export interface GuardianRequest {
  id: string;
  status: 'pending' | 'approve' | 'block';
  calling?: boolean;
  level: number;
  why: string;
  reasons: string[];
  amount: number | null;
}
export interface GuardianInfo { guardian: Guardian; req: GuardianRequest | null; online: number; customer?: string }

export interface BocStatus { mode: 'real' | 'mock' | 'real-pending' | string; reason?: string }

export type PreventStatus = 'on' | 'wait' | 'done' | 'skip';
export type PreventStepId = 'badge' | 'warn' | 'hold' | 'voice' | 'guardian' | 'owner';

/** live sensor numbers from a real phone on /snatch (relayed, never stored) */
export interface Motion { a?: number; r?: number; b?: number; g?: number; steps?: number; phase: string }

// ------------------------------------------------------------------ /ws/dashboard: server → page
interface Stamped { t?: number; rel?: number }
export type DashboardEvent = Stamped & (
  | { type: 'snapshot'; state: CallState; nodes?: Record<string, NodeEvent>; history?: DashboardEvent[]; risk?: Risk | null;
      boc: BocStatus; stt: { ready: boolean; label: string; error?: string }; llm: { enabled: boolean; model: string };
      device?: Device; clock?: number | null; payments?: Payment[]; guardian?: GuardianInfo; reset?: boolean }
  | NodeEvent
  | ({ type: 'risk' } & Risk)
  | { type: 'transcript'; role: 'caller' | 'customer'; final: boolean; text: string }
  | { type: 'cue'; code: string; evidence?: string }
  | { type: 'pattern'; id: string; on: boolean; note?: string; scenario?: string; step?: string; of?: string }
  | { type: 'prevent'; step: PreventStepId; status: PreventStatus; note?: string }
  | ({ type: 'guardian'; status: string } & GuardianInfo)
  | { type: 'hold'; on: boolean }
  | { type: 'state'; state: CallState }
  | { type: 'wipe'; ring_bytes: number; segments: number; transcript_bytes: number; cue_evidence_bytes: number; llm_bytes: number }
  | { type: 'payment'; payment: Payment }
  | { type: 'device'; device: Device }
  | { type: 'clock'; hour: number | null }
  | ({ type: 'boc' } & BocStatus)
  | ({ type: 'motion' } & Motion)
  | { type: 'mirror'; state: unknown }
  | { type: 'mirror_tap'; x: number; y: number }
  | { type: 'api' | 'log' | 'timeline' | 'sme' }
);
export interface NodeEvent { type: 'node'; id: string; status: string }

// ------------------------------------------------------------------ /ws/dashboard: page → server
export type DashboardCommand =
  | { op: 'arm'; scenario: 'A' | 'B'; caller_id: string; lang: 'el' | 'en' | 'auto' }
  | { op: 'device'; key: DeviceKey; on: boolean }
  | { op: 'clock'; hour: number | null }
  | { op: 'pattern'; id: string; on: boolean; note?: string; scenario?: string; step?: number; of?: number }
  | { op: 'prevent'; step: PreventStepId; status: PreventStatus; note?: string }
  | { op: 'hold'; on: boolean }
  | { op: 'guardian_request'; level: number; why: string; reasons: string[]; amount?: number }
  | { op: 'guardian_answer'; id: string; verdict: 'approve' | 'block' | 'call' }
  | { op: 'guardian_set'; name: string; relation: string; phone: string }
  | { op: 'reset' } | { op: 'end' } | { op: 'boc_probe' }
  | { op: 'release' | 'cancel'; id: string }
  | ({ op: 'motion' } & Motion)
  | { op: 'mirror'; state: unknown }
  | { op: 'mirror_tap'; x: number; y: number };

// ------------------------------------------------------------------ /ws/call/customer
export type CustomerEvent =
  | { type: 'state'; state: CallState }
  | { type: 'banner'; banner: Banner }
  | { type: 'consent'; text: Bilingual }
  | ({ type: 'nudge' } & Bilingual)
  | { type: 'interstitial'; title: Bilingual; nudge: Bilingual; reasons: Bilingual[]; tier: Tier }
  | { type: 'payment'; update: 'released' | 'completed' | 'cancelled' | string; payment: PaymentCheck['payment']; url?: string }
  | { type: 'registry'; registry: { boc_calling: boolean; agent?: string }; text: Bilingual };

export type CustomerCommand =
  | { op: 'answer' } | { op: 'hangup' } | { op: 'consent_ack' } | { op: 'opened_app' } | { op: 'callback' } | { op: 'registry_check' };

// ------------------------------------------------------------------ REST (the demo bank app)
export interface Account {
  name: string;
  iban: string;
  balance: number | null;
  balance_source: string;
  card_frozen: boolean;
  transactions: Array<{ ts: string; label: string; amount: number; source: string }>;
}
export interface Payee { id: string; label: string; name: string; iban: string }
export interface PayeesResponse {
  payees: Payee[];
  demo: { safe_account: { name: string; iban: string }; mule: { name: string; iban: string } };
  customer: { name: string; trusted?: { name: string; relation: string } };
}
export interface PaymentCheck {
  tier: Tier;
  action: 'proceed' | 'nudge' | 'questions' | 'hold' | 'block' | 'sca' | string;
  payment: { id: string; amount: number; name: string; iban: string; ref?: string; vop?: { result: string; description: string } };
  msg?: Bilingual;
  reasons?: Bilingual[];
  not_calling?: boolean;
  questions?: Array<{ id: string } & Bilingual>;
  cooling?: Bilingual;
  cooling_off_s?: number;
  url?: string;
  error?: string;
  left?: number;
  el?: string;
  en?: string;
}
