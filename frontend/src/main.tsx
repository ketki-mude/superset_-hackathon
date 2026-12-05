import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LiveProvider } from './state/live';
import { App } from './App';
import './styles.css';
import './simple.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LiveProvider>
      <App />
    </LiveProvider>
  </StrictMode>
);
