import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/app.css';
import { connectLive } from '@/stores/live';
import { unlockTones } from '@/core/audio/tones';
import { LivePage } from './LivePage';

document.addEventListener('pointerdown', unlockTones, { capture: true });   // ringtone needs a first tap (autoplay rules)
connectLive();
createRoot(document.getElementById('root')!).render(<StrictMode><LivePage /></StrictMode>);
