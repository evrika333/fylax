/**
 * The live demo's models, wired together:
 *   session  what Lemon knows (fed by /ws/dashboard)      player  the scenario player
 *   phone    the simulated customer phone (/ws/call/customer)
 *   ladder   the phone's prevention ladder, driven by the session's level
 */
import { PreventionLadder } from '@/core/phone/guard';
import { PhoneModel } from '@/core/phone/phoneModel';
import type { DashboardCommand, DashboardEvent } from '@/core/protocol';
import { ScenarioPlayer } from '@/core/scenarioPlayer';
import { SessionModel } from '@/core/session';
import { LiveSocket } from '@/core/socket';

const dashboard = new LiveSocket<DashboardEvent, DashboardCommand>(() => '/ws/dashboard', {
  onMessage: (ev) => session.handle(ev),
  onOpen: () => { session.online = true; session.emit('change', undefined); },
  onClose: () => { session.online = false; session.emit('change', undefined); },
}, 1500);

export const session = new SessionModel((cmd) => dashboard.send(cmd));
export const player = new ScenarioPlayer(session);
export const phone = new PhoneModel();
export const ladder = new PreventionLadder(phone, session);

phone.on('dash', (cmd) => dashboard.send(cmd));
session.on('device', (d) => phone.setDevice(d));
session.on('risk', (r) => phone.setRisk(r.tier));

export function connectLive(): void {
  dashboard.connect();
  setInterval(() => session.tick(), 1000);   // suspicion fades with time: the session's clock
}
