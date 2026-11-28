// Lemon · live mirror of a real phone running /snatch.
// On the split view it covers the simulated phone's screen; on /dashboard it is a floating phone.
// It shows /snatch?mirror=1 in an iframe (same origin, display only, it gets the phone's screen state
// itself over /ws/dashboard). This script only decides when to show it: while mirror updates
// arrive, and for 8 s after the last one (the phone sends a heartbeat every 2 s).
(() => {
  let ws = null, box = null, last = 0, hideT = 0;
  function host() {
    const scr = document.querySelector('#phone .ph-screen');
    if (scr) return { el: scr, cls: 'mir-in' };
    const f = document.createElement('div');
    f.className = 'mir-float';
    document.body.appendChild(f);
    return { el: f, cls: 'mir-in' };
  }
  function show() {
    last = Date.now();
    if (!box) {
      const h = host();
      box = document.createElement('div');
      box.className = h.cls;
      box.innerHTML = '<iframe src="/snatch?mirror=1" title="live mirror of the real phone" tabindex="-1"></iframe><div class="mir-tag">● LIVE · your real phone</div>';
      h.el.appendChild(box);
      box.host = h.el;
    }
    box.hidden = false; box.host.classList.add('mirroring');
    clearTimeout(hideT);
    hideT = setTimeout(() => { if (Date.now() - last > 7500 && box) { box.hidden = true; box.host.classList.remove('mirroring'); } }, 8000);
  }
  function connect() {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/dashboard');
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'mirror') show();
      if (m.type === 'snapshot' && m.reset && box) { box.hidden = true; box.host.classList.remove('mirroring'); }
    };
    ws.onclose = () => setTimeout(connect, 1500);
  }
  const style = document.createElement('style');
  style.textContent = `
    .mir-in { position: absolute; inset: 0; z-index: 60; background: #0b0d12; border-radius: inherit; overflow: hidden; }
    .mir-in[hidden] { display: none; }
    .mir-in iframe { width: 390px; height: 844px; border: 0; display: block; pointer-events: none; }
    .mir-tag { position: absolute; left: 50%; top: 6px; transform: translateX(-50%); background: #b71c1c; color: #fff; font: 700 11px/1 system-ui, sans-serif;
      padding: 5px 9px; border-radius: 99px; letter-spacing: .02em; z-index: 2; box-shadow: 0 2px 8px rgba(0,0,0,.3); animation: mirBlink 1.6s infinite; }
    @keyframes mirBlink { 50% { opacity: .65; } }
    .ph-screen .mir-in iframe { width: 100%; height: 100%; }
    .mir-float { position: fixed; right: 16px; bottom: 16px; width: 211px; height: 438px; z-index: 900; border-radius: 30px; border: 8px solid #15171c;
      box-shadow: 0 18px 50px rgba(0,0,0,.45); overflow: hidden; background: #0b0d12; display: none; }
    .mir-float.mirroring { display: block; }
    .mir-float .mir-tag { font-size: 9px; padding: 3px 7px; top: 4px; white-space: nowrap; }
    .mir-float .mir-in iframe { width: 390px; height: 844px; transform: scale(.5); transform-origin: 0 0; }
  `;
  document.head.appendChild(style);
  connect();
})();
