import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import './theme.css' // loaded after component styles so it overrides them
import './shell.css' // sidebar + top bar layout
import './components.css' // one look for headers, tiles, empty states

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
