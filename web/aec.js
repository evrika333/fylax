// lemon: loudspeaker echo cancelling for the call audio (classic script: window.FylaxAEC).
// Chrome's echo canceller (getUserMedia echoCancellation) only removes far-end audio that is played
// out of a WebRTC peer connection, not audio played through Web Audio. So the far-end voice is routed
// through a local RTCPeerConnection loopback into an <audio> element. Then the mic no longer picks
// the other side up from the speakers. Call route() with `node` already connected to ctx.destination
// (audible at once). On success it moves the node onto the loopback; on any failure it leaves it as is.
(() => {
  const chromium = () => /Chrome\/\d/.test(navigator.userAgent) && !/iPhone|iPad|iPod|EdgiOS|CriOS|FxiOS/.test(navigator.userAgent);

  async function route(ctx, node, { timeoutMs = 3000 } = {}) {
    let dest = null, a = null, b = null, el = null;
    const cleanup = () => {
      try { if (dest) node.disconnect(dest); } catch { /* not connected */ }
      try { a?.close(); b?.close(); } catch { /* closed */ }
      if (el) { el.pause(); el.srcObject = null; }
    };
    try {
      if (!chromium() || !window.RTCPeerConnection || !ctx.createMediaStreamDestination) throw new Error('not chromium');
      dest = ctx.createMediaStreamDestination();
      node.connect(dest);
      a = new RTCPeerConnection(); b = new RTCPeerConnection();
      a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate).catch(() => {});
      b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate).catch(() => {});
      const track = new Promise((res, rej) => {
        b.ontrack = (e) => res(e.streams[0] || new MediaStream([e.track]));
        setTimeout(() => rej(new Error('no track')), timeoutMs);
      });
      const connected = new Promise((res, rej) => {
        const chk = () => {
          if (['connected', 'completed'].includes(a.iceConnectionState)) res();
          else if (a.iceConnectionState === 'failed') rej(new Error('ice failed'));
        };
        a.oniceconnectionstatechange = chk; chk();
        setTimeout(() => rej(new Error('ice timeout')), timeoutMs);
      });
      track.catch(() => {}); connected.catch(() => {});   // handled below; no unhandled-rejection noise
      dest.stream.getTracks().forEach((t) => a.addTrack(t, dest.stream));
      const offer = await a.createOffer();
      await a.setLocalDescription(offer); await b.setRemoteDescription(offer);
      const answer = await b.createAnswer();
      await b.setLocalDescription(answer); await a.setRemoteDescription(answer);
      const stream = await track;
      await connected;
      el = new Audio(); el.autoplay = true; el.srcObject = stream;
      await el.play();
      try { node.disconnect(ctx.destination); } catch { /* wasn't connected */ }
      return { mode: 'aec', close: cleanup };
    } catch (e) {
      cleanup();
      return { mode: 'direct', reason: String(e.message || e), close() {} };
    }
  }
  window.FylaxAEC = { route };
})();
