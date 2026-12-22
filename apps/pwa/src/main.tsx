import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { prepareOffline } from './device.js';
import { startSession } from './runtime/session.js';
import './tokens.css';
import './base.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
startSession();
void prepareOffline();
