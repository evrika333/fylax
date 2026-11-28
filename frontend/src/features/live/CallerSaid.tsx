import type { SessionModel } from '@/core/session';
import { TranscriptLine } from '@/ui/Transcript';

/** The caller's latest words, with the phrases that triggered a scam cue highlighted. */
export function CallerSaid({ session }: { session: SessionModel }) {
  return (
    <div id="said" hidden={!session.lastSaid} className="mx-4 mb-3 rounded-2xl bg-surface-2 px-4 py-2.5">
      {session.lastSaid && <TranscriptLine who="caller" text={session.lastSaid} phrases={Object.values(session.quotes)} />}
    </div>
  );
}
