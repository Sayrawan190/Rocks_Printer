import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import App from './App.jsx';
import { registerServiceWorker } from './push.js';

registerServiceWorker();

// Android / desktop Chrome: keep the install prompt so the app can offer an Install button.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  window.__installPrompt = event;
  window.dispatchEvent(new Event('rocks-installable'));
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
