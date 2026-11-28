import { Phone, Smartphone } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Logo } from '@/ui/Logo';

/** Phones opening the live demo: it's made for a laptop, so offer the phone roles instead. */
export function MobileLanding({ onAnyway }: { onAnyway: () => void }) {
  return (
    <div id="mobile" className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-canvas p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <Logo size="lg" />
        <p className="text-lg text-muted">The live demo is made for a laptop screen. On a phone, play one of the phones:</p>
        <a href="/call" className="mb-call flex w-full items-center justify-center gap-2 rounded-2xl bg-ink px-5 py-4 text-lg font-bold text-canvas"><Phone className="h-5 w-5" /> Call the demo phone</a>
        <p className="-mt-2 text-sm text-muted">You play the caller: a real Bank of Cyprus agent, or a scammer who fakes the bank's number.</p>
        <a href="/snatch" className="mb-call mb-snatch flex w-full items-center justify-center gap-2 rounded-2xl bg-lemon px-5 py-4 text-lg font-bold text-lemon-ink"><Smartphone className="h-5 w-5" /> Stolen-phone demo</a>
        <p className="-mt-2 text-sm text-muted">Your phone gets "snatched": Lemon reads the real gyro, accelerometer and typing.</p>
        <Button id="mbAnyway" variant="ghost" onClick={onAnyway}>show the demo screen anyway</Button>
      </div>
    </div>
  );
}
