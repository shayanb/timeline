import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/wght.css';
import './styles/app.css';
import { App } from './App';
import type { TimelineDoc } from './model/types';
import { storageAvailable } from './store/persist';
import { useStore } from './store/store';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// When this page runs inside a host frame that reloads it on updates, hand the open timeline across the reload.
interface Hot {
  snapshot?: (get: () => unknown) => void;
  ready?: (start: (data: { doc?: TimelineDoc } | null | undefined) => void) => void;
}
const hot = (globalThis as { claude?: { hot?: Hot } }).claude?.hot;
try {
  hot?.snapshot?.(() => ({ doc: useStore.getState().doc }));
  hot?.ready?.((data) => {
    if (data?.doc && Array.isArray(data.doc.events) && !storageAvailable()) useStore.getState().addTimeline(data.doc);
  });
} catch {
  /* the host is optional */
}
