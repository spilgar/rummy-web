import { createRoot } from 'react-dom/client'
import { App } from './App'
import './rummy45.css'

createRoot(document.getElementById('root')!).render(<App />)

// Installable and playable offline once it has been loaded over https (or localhost).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}rummy45/sw.js`, { scope: `${import.meta.env.BASE_URL}rummy45/` }).catch(() => {}))
}
