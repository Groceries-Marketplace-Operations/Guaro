import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Keep old bookmarks and OAuth returns on the canonical SPA path.
if (/^\/guaro(?:\/|$)/.test(window.location.pathname)) {
  const { pathname, search, hash } = window.location;
  window.history.replaceState(window.history.state, '', pathname.replace(/^\/guaro/, '/tequila') + search + hash);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
