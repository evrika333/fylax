import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/app.css';
import { SnatchModel } from '@/core/snatch/snatchModel';
import { SnatchMirror, SnatchPage } from './SnatchPage';

const mirror = new URLSearchParams(location.search).has('mirror');
document.documentElement.style.background = '#000';
const root = createRoot(document.getElementById('root')!);
if (mirror) root.render(<StrictMode><SnatchMirror /></StrictMode>);
else {
  const model = new SnatchModel();
  model.connect();
  root.render(<StrictMode><SnatchPage model={model} /></StrictMode>);
}
