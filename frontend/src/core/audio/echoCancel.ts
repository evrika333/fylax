/**
 * Loudspeaker echo cancelling for call audio.
 * Chrome's echo canceller (getUserMedia echoCancellation) only removes far-end audio that is played
 * out of a WebRTC peer connection, not audio played through Web Audio. So the far-end voice is routed
 * through a local RTCPeerConnection loopback into an <audio> element; then the mic no longer picks
 * the other side up from the speakers. Call with `node` already connected to ctx.destination (audible
 * at once). On success the node moves onto the loopback; on any failure it is left as it is.
 */
export interface EchoRoute { mode: 'aec' | 'direct'; reason?: string; close(): void }

const isChromium = () => /Chrome\/\d/.test(navigator.userAgent) && !/iPhone|iPad|iPod|EdgiOS|CriOS|FxiOS/.test(navigator.userAgent);

export async function routeThroughEchoCanceller(ctx: AudioContext, node: AudioNode, timeoutMs = 3000): Promise<EchoRoute> {
  let dest: MediaStreamAudioDestinationNode | null = null;
  let a: RTCPeerConnection | null = null;
  let b: RTCPeerConnection | null = null;
  let el: HTMLAudioElement | null = null;
  const cleanup = () => {
    try { if (dest) node.disconnect(dest); } catch { /* not connected */ }
    try { a?.close(); b?.close(); } catch { /* closed */ }
    if (el) { el.pause(); el.srcObject = null; }
  };
  try {
    if (!isChromium() || !window.RTCPeerConnection || !ctx.createMediaStreamDestination) throw new Error('not chromium');
    dest = ctx.createMediaStreamDestination();
    node.connect(dest);
    const pa = new RTCPeerConnection(), pb = new RTCPeerConnection();
    a = pa; b = pb;
    pa.onicecandidate = (e) => { if (e.candidate) pb.addIceCandidate(e.candidate).catch(() => {}); };
    pb.onicecandidate = (e) => { if (e.candidate) pa.addIceCandidate(e.candidate).catch(() => {}); };
    const track = new Promise<MediaStream>((res, rej) => {
      pb.ontrack = (e) => res(e.streams[0] || new MediaStream([e.track]));
      setTimeout(() => rej(new Error('no track')), timeoutMs);
    });
    const connected = new Promise<void>((res, rej) => {
      const chk = () => {
        if (['connected', 'completed'].includes(pa.iceConnectionState)) res();
        else if (pa.iceConnectionState === 'failed') rej(new Error('ice failed'));
      };
      pa.oniceconnectionstatechange = chk; chk();
      setTimeout(() => rej(new Error('ice timeout')), timeoutMs);
    });
    track.catch(() => {}); connected.catch(() => {});   // handled below; no unhandled-rejection noise
    dest.stream.getTracks().forEach((t) => pa.addTrack(t, dest!.stream));
    const offer = await pa.createOffer();
    await pa.setLocalDescription(offer); await pb.setRemoteDescription(offer);
    const answer = await pb.createAnswer();
    await pb.setLocalDescription(answer); await pa.setRemoteDescription(answer);
    const stream = await track;
    await connected;
    el = new Audio(); el.autoplay = true; el.srcObject = stream;
    await el.play();
    try { node.disconnect(ctx.destination); } catch { /* wasn't connected */ }
    return { mode: 'aec', close: cleanup };
  } catch (e) {
    cleanup();
    return { mode: 'direct', reason: String((e as Error).message || e), close() {} };
  }
}
