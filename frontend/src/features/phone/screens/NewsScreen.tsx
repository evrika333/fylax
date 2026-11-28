import type { PhoneModel } from '@/core/phone/phoneModel';
import { NewsArticle } from '@/features/news/NewsArticle';
import { AppScreen, NavBar } from './AppScreen';

/** The News app on the simulated phone: the investment article. */
export function NewsScreen({ phone }: { phone: PhoneModel }) {
  return (
    <AppScreen id="news" active={phone.app === 'news'} className="bg-white text-[#111]">
      <NavBar title="Cyprus Money Daily" onBack={() => phone.open('home')} />
      <div className="min-h-0 flex-1 overflow-y-auto"><NewsArticle onCopy={() => phone.copyIban()} /></div>
    </AppScreen>
  );
}
