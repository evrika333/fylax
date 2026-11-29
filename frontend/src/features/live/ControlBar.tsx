import { useEffect, useState } from 'react';
import { ChevronUp, Copy, Phone, PhoneOff, Play, RotateCcw, Settings2, ShieldAlert, Smartphone, HeartHandshake } from 'lucide-react';
import { SCENARIOS } from '@/data/levels';
import type { DeviceKey } from '@/core/protocol';
import { eur } from '@/core/format';
import { STEP_MS, ScenarioPlayer } from '@/core/scenarioPlayer';
import type { SessionModel } from '@/core/session';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { ScenarioCard } from '@/ui/ScenarioCard';
import { cn } from '@/ui/cn';
import { xrayFlag } from '@/core/xray';
import { useModel } from '@/stores/useModel';
import { ScanEye } from 'lucide-react';

const DEVICE: Array<[DeviceKey, string]> = [
  ['remote_app', 'remote-access app installed'], ['screen_share', 'screen sharing on'],
  ['boc_sms_link', '"BoC" SMS with a link'], ['app_opened_mid_call', 'bank app opened mid-call (auto)'],
];

/** The demo controls along the bottom: links for the other devices, call controls, scenarios, reset, more. */
export function ControlBar({ session, player }: { session: SessionModel; player: ScenarioPlayer }) {
  useModel(xrayFlag);
  const [open, setOpen] = useState(false);   // the bar is one button until it is expanded
  const [panel, setPanel] = useState<'' | 'scenarios' | 'more'>('');
  const [callerId, setCallerId] = useState('22128000');
  const [lang, setLang] = useState<'el' | 'en' | 'auto'>('el');
  const [copied, setCopied] = useState('');
  const host = location.host;
  const calling = session.call.state === 'ringing' || session.call.state === 'connected';
  const up = (r: 'caller' | 'customer') => (session.call.phones || []).includes(r);
  // follow the number the server reports, unless the presenter is editing the field right now
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (session.call.caller_id && document.activeElement?.id !== 'cid') setCallerId(session.call.caller_id); }, [session.call.caller_id]);

  const reset = () => {
    if (calling && !confirm('A call is running. Reset ends it and starts again from level 1. Go ahead?')) return;
    player.stop(); session.send({ op: 'reset' });
  };
  const play = (id: string) => {
    if (calling && !confirm('A call is running. The scenario ends it and starts from level 1. Go ahead?')) return;
    setPanel(''); player.start(id);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(location.origin + '/call'); setCopied('copied ✓'); } catch { setCopied('select + copy'); }
    setTimeout(() => setCopied(''), 1600);
  };
  const scenarioToggle = (s: 'A' | 'B') => session.setScenario(s);

  return (
    // closed: a faint gear in the corner that takes no room (the board shows the demo, not its controls)
    <section id="ctl" className={open ? 'relative flex justify-end' : 'absolute bottom-2 right-3 z-30'}>
      <Button id="ctlToggle" size="sm" variant={open ? 'outline' : 'ghost'} aria-expanded={open} onClick={() => { setOpen(!open); setPanel(''); }}
        className={cn(open ? 'absolute -top-12 right-0 z-30 shadow-card' : 'opacity-25 transition-opacity hover:opacity-100 focus-visible:opacity-100')}>
        <Settings2 className="h-4 w-4" /><span className={open ? '' : 'sr-only'}>{open ? 'hide controls' : 'demo controls'}</span><ChevronUp className={cn('h-4 w-4 transition-transform', open && 'rotate-180', !open && 'hidden')} />
      </Button>
      <div hidden={!open} className="w-full animate-[app-in_.25s_var(--ease-out)]">
      {/* both panels stay mounted (hidden) so their state survives and other screens' tests can read them */}
      <div hidden={!panel} key={panel} className="absolute bottom-[calc(100%+10px)] left-0 right-0 z-30 rounded-card border border-line bg-surface p-5 shadow-float animate-[app-in_.28s_var(--ease-out)]">
              <div id="scnPop" hidden={panel !== 'scenarios'}>
                <div className="mb-3 flex items-baseline gap-3">
                  <h3 className="text-lg font-extrabold text-ink">Play a scam scenario</h3>
                  <span className="text-sm text-muted">resets to level 1, then one behaviour every {STEP_MS / 1000} s, on every open screen, and drives the phone</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-3">
                  {SCENARIOS.map((s) => <ScenarioCard key={s.id} id={s.id} name={s.name} blurb={s.blurb} steps={s.steps.length} topLevel={ScenarioPlayer.topLevel(s)} onPlay={() => play(s.id)} />)}
                </div>
              </div>
              <div id="ctlMore" hidden={panel !== 'more'} className="grid grid-cols-4 gap-6 text-sm">
                <div className="flex flex-col gap-2">
                  <h4 className="font-bold text-ink">Call</h4>
                  <label className="flex items-center justify-between gap-2 text-muted">caller ID <input id="cid" value={callerId} onChange={(e) => setCallerId(e.target.value)} maxLength={20} spellCheck={false} className="w-32 rounded-lg border border-line bg-surface-2 px-2 py-1 text-ink tabular" /></label>
                  <label className="flex items-center justify-between gap-2 text-muted">language
                    <select id="lang" value={lang} onChange={(e) => setLang(e.target.value as 'el' | 'en' | 'auto')} className="w-32 rounded-lg border border-line bg-surface-2 px-2 py-1 text-ink"><option value="el">Greek</option><option value="en">English</option><option value="auto">auto</option></select>
                  </label>
                </div>
                <div className="flex flex-col gap-2">
                  <h4 className="flex items-center gap-2 font-bold text-ink">Phone signals <Badge tone="mock">simulated</Badge></h4>
                  <div id="dev" className="flex flex-col gap-1.5">
                    {DEVICE.map(([k, label]) => (
                      <label key={k} className="flex items-center gap-2 text-ink"><input type="checkbox" data-k={k} checked={!!session.device[k]} onChange={(e) => session.send({ op: 'device', key: k, on: e.target.checked })} className="h-4 w-4 accent-[var(--lv)]" /> {label}</label>
                    ))}
                  </div>
                  <div id="clk" className="mt-1 flex items-center gap-2 text-muted">demo clock
                    {[['', 'real'], ['23', '23:40']].map(([h, t]) => (
                      <Button key={h} size="xs" data-h={h} variant={String(session.clock ?? '') === h ? 'solid' : 'outline'} className={cn(String(session.clock ?? '') === h && 'sel')} onClick={() => session.send({ op: 'clock', hour: h === '' ? null : Number(h) })}>{t}</Button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <h4 className="font-bold text-ink">Payments <span className="font-normal text-muted">(bank side)</span></h4>
                  <div id="payments" className="flex flex-col gap-2 text-muted">
                    {Object.values(session.payments).length ? Object.values(session.payments).map((x) => (
                      <div key={x.id} className="pay rounded-xl bg-surface-2 p-2">
                        <b className="text-ink tabular">{x.tier} · {eur(x.amount)}</b> → {x.name}<br />
                        <span className={cn('font-semibold', x.status === 'held' || x.status === 'blocked' ? 'text-level-ink' : x.status === 'completed' ? 'text-ok' : '')}>{x.status}</span> · score {x.score.toFixed(2)}{x.ref ? ` · ref ${x.ref}` : ''}
                        {x.status === 'held' && <div className="mt-1 flex gap-1.5"><Button size="xs" data-r={x.id} onClick={() => session.send({ op: 'release', id: x.id })}>release (after call-back)</Button><Button size="xs" data-c={x.id} onClick={() => session.send({ op: 'cancel', id: x.id })}>cancel</Button></div>}
                      </div>
                    )) : 'none yet'}
                  </div>
                </div>
                <div className="flex flex-col gap-1 text-muted">
                  <h4 className="font-bold text-ink">System</h4>
                  <div id="sttStat">{session.stt.label.includes('parakeet') ? "speech-to-text: Parakeet (Greek) + Whisper, on this server's CPU" : 'speech-to-text: ' + session.stt.label}{session.stt.ready ? '' : ' (loading…)'}</div>
                  <div id="bocStat" className="flex items-center gap-1.5">Bank of Cyprus API {session.boc.mode === 'real' ? <Badge tone="real">real sandbox</Badge> : <Badge tone="mock">mock data</Badge>}
                    {session.boc.mode === 'real-pending' && <a href="/boc/connect" target="_blank" rel="noopener" className="font-semibold text-ink underline">connect</a>}</div>
                  <div id="llmStat">{session.llm.enabled ? `AI judge: ${session.llm.model}` : 'AI judge: off'}</div>
                </div>
              </div>
      </div>

      <div className="relative flex items-center gap-x-5 overflow-hidden rounded-card border border-line bg-surface px-4 py-2.5 shadow-card compact:gap-x-3 compact:py-2">
        <span className="flex items-center gap-1.5 whitespace-nowrap text-sm text-muted" title={`${location.origin}/call`}><Phone className="h-4 w-4" /> <span className="compact:hidden">call this phone</span> <b id="callUrl" className="text-ink">/call</b>
          <Button id="copyUrl" size="xs" variant="ghost" onClick={copy} aria-label="copy the call link"><Copy className="h-3.5 w-3.5" /><span className="compact:hidden">{copied || 'copy'}</span></Button></span>
        <span className="flex items-center gap-1.5 whitespace-nowrap text-sm text-muted" title={`open ${host}/guardian on a second phone: it plays the guardian Lemon asks at level 7`}><HeartHandshake className="h-4 w-4" /> <span className="compact:hidden">guardian</span> <a id="gdUrl" href="/guardian" target="_blank" rel="noopener" className="font-semibold text-ink underline-offset-2 hover:underline">/guardian</a>
          <span id="gdOnline" className={cn('compact:hidden', !!session.guardian?.online && 'text-ok')}>{session.guardian?.online ? `● ${session.guardian.online} open` : '○ not open'}</span></span>
        <span className="flex items-center gap-1.5 whitespace-nowrap text-sm text-muted" title={`open ${host}/snatch on your iPhone (Safari): the stolen-phone demo with the real gyro, accelerometer and typing`}><Smartphone className="h-4 w-4" /> <span className="compact:hidden">snatch demo</span> <a id="snUrl" href="/snatch" target="_blank" rel="noopener" className="font-semibold text-ink underline-offset-2 hover:underline">/snatch</a></span>
        <span id="phones" className="whitespace-nowrap text-sm text-muted compact:hidden">caller <span className={up('caller') ? 'text-ok' : ''}>{up('caller') ? '●' : '○'}</span> · phone <span className={up('customer') ? 'text-ok' : ''}>{up('customer') ? '●' : '○'}</span></span>
        <span className="ml-auto flex items-center gap-2">
          <span id="scen" className="flex rounded-full bg-surface-2 p-0.5">
            <Button size="sm" variant="ghost" data-s="A" className={cn(session.scenario === 'A' && 'sel bg-surface text-ink shadow-sm')} onClick={() => scenarioToggle('A')}><ShieldAlert className="h-4 w-4 text-ok" />real <span className="compact:hidden">bank </span>agent</Button>
            <Button size="sm" variant="ghost" data-s="B" className={cn(session.scenario === 'B' && 'sel bg-surface text-ink shadow-sm')} onClick={() => scenarioToggle('B')}><ShieldAlert className="h-4 w-4 text-lv7" />scammer</Button>
          </span>
          <Button id="arm" size="sm" variant="solid" onClick={() => { player.stop(); session.send({ op: 'arm', scenario: session.scenario, caller_id: callerId, lang }); }}><Phone className="h-4 w-4" />arm call</Button>
          <Button id="end" size="sm" onClick={() => session.send({ op: 'end' })}><PhoneOff className="h-4 w-4" />end</Button>
          <Button id="scnBtn" size="sm" variant="primary" aria-expanded={panel === 'scenarios'} onClick={() => setPanel(panel === 'scenarios' ? '' : 'scenarios')}><Play className="h-4 w-4" fill="currentColor" />scenarios</Button>
          <Button id="xrayBtn" size="sm" variant={xrayFlag.enabled ? 'outline' : 'ghost'} aria-pressed={xrayFlag.enabled} onClick={() => xrayFlag.toggle()} title="X-ray: show how Lemon adds up the behaviours (key X)"><ScanEye className="h-4 w-4" />x-ray {xrayFlag.enabled ? 'on' : 'off'}</Button>
          <Button id="reset" size="sm" onClick={reset} title="end any call and start again from level 1 (also unfreezes the demo card)"><RotateCcw className="h-4 w-4" />reset</Button>
          <Button id="more" size="sm" variant="ghost" aria-expanded={panel === 'more'} onClick={() => setPanel(panel === 'more' ? '' : 'more')}>settings<ChevronUp className={cn('h-4 w-4 transition-transform', panel === 'more' && 'rotate-180')} /></Button>
        </span>
      </div>
      </div>
    </section>
  );
}
