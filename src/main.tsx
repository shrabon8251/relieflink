import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import L from 'leaflet'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import './index.css'
import App from './App.tsx'

// Leaflet's default marker URLs are plain runtime strings ("marker-icon.png"),
// so Vite never bundles them: both the full dist and the single-file build
// 404 on them and the map pin renders with no icon. Point the defaults at
// the bundled files instead (small enough to inline as data URIs), and drop
// the default _getIconUrl so it doesn't prepend a detected image path to them.
delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl
L.Icon.Default.mergeOptions({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIcon2x,
  shadowUrl: markerShadow,
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
