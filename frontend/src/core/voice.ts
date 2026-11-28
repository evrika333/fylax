/**
 * Browser speech for the level-6 voice check: speak a line (en-GB), and listen for a yes / no.
 * Both degrade gracefully: if speech is blocked or missing, captions and buttons still work.
 */
type SR = {
  lang: string; interimResults: boolean; maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start(): void; abort(): void;
};
type SRCtor = new () => SR;

let voices: SpeechSynthesisVoice[] = [];
try {
  voices = speechSynthesis.getVoices();
  speechSynthesis.onvoiceschanged = () => { voices = speechSynthesis.getVoices(); };
} catch { /* no speech synthesis */ }

/** Speak `text`; resolves when done (or after a reading-time fallback if speech never starts). */
export function say(text: string, stillCurrent: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const end = () => { if (!done) { done = true; resolve(); } };
    setTimeout(end, Math.max(2200, text.length * 85));   // speech may be blocked (no tap yet) or have no voice
    try {
      if (!('speechSynthesis' in window) || !stillCurrent()) return;
      const u = new SpeechSynthesisUtterance(text);
      const v = voices.find((x) => x.lang === 'en-GB' && /female|natural|google/i.test(x.name))
        || voices.find((x) => x.lang === 'en-GB') || voices.find((x) => x.lang?.startsWith('en'));
      if (v) u.voice = v;
      u.lang = 'en-GB'; u.rate = 1.02; u.pitch = 1.05;
      u.onend = end;
      u.onerror = () => setTimeout(end, Math.min(2500, text.length * 45));
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { /* captions only */ }
  });
}

/** Stop any line being spoken. */
export function stopSpeaking(): void {
  try { speechSynthesis.cancel(); } catch { /* none */ }
}

const YES = /^(yes|yeah|yep|yup|sure|correct|right|ναι|they did|i do|he did|she did)\b/i;
const NO = /^(no|nope|nah|not|never|όχι|oxi|don't|didn't|i don't)\b/i;

/** Does this browser have speech recognition (for the spoken yes / no)? */
export const canListen = (): boolean => !!((window as unknown as { SpeechRecognition?: SRCtor }).SpeechRecognition
  || (window as unknown as { webkitSpeechRecognition?: SRCtor }).webkitSpeechRecognition);

/**
 * Listen for a yes / no. `onHeard` gets the running transcript, `onAnswer` a boolean once one is
 * recognised, `onError` when listening fails (the buttons still work). Returns a stop function.
 */
export function listenYesNo(onHeard: (t: string) => void, onAnswer: (yes: boolean) => void, onError: () => void): () => void {
  const Ctor = (window as unknown as { SpeechRecognition?: SRCtor }).SpeechRecognition
    || (window as unknown as { webkitSpeechRecognition?: SRCtor }).webkitSpeechRecognition;
  if (!Ctor) return () => {};
  let rec: SR | null = null;
  try {
    rec = new Ctor();
    rec.lang = 'en-GB'; rec.interimResults = true; rec.maxAlternatives = 3;
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1], t = r[0].transcript.trim();
      onHeard(t);
      if (YES.test(t)) onAnswer(true);
      else if (NO.test(t)) onAnswer(false);
    };
    rec.onerror = onError;
    rec.start();
  } catch { onError(); }
  return () => { try { rec?.abort(); } catch { /* none */ } rec = null; };
}
