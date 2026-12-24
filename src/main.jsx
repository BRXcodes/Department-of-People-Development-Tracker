import React from 'react'
import './componentStyles'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import PinGate from './components/PinGate.jsx'
import { registerSW } from './registerSW'
import './fonts.css' // self-hosted fonts (no Google request)
import './index.css'
import './theme.css' // loaded after component styles so it overrides them
import './shell.css' // sidebar + top bar layout
import './components.css' // one look for headers, tiles, empty states
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <PinGate>
      <App />
    </PinGate>
  </React.StrictMode>
)
registerSW()
