import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/app.css';
import { connectLive } from '@/stores/live';
import { unlockTones } from '@/core/audio/tones';
import { LivePage } from './LivePage';

document.addEventListener('pointerdown', unlockTones, { capture: true });   // ringtone needs a first tap (autoplay rules)
// which build is on screen (inspect <html data-build>): handy to check a deploy reached the board
document.documentElement.dataset.build = 'logic-2026-11-29b';
connectLive();
createRoot(document.getElementById('root')!).render(<StrictMode><LivePage /></StrictMode>);
