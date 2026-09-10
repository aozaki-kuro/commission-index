import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { preloadAdminRoute } from './app/routePreload'
import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import '@fontsource/ibm-plex-sans/latin-600.css'
import 'react-easy-crop/react-easy-crop.css'
import './styles/globals.css'

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Missing #root element')
}

// Start fetching the active route's lazy chunk and bootstrap API data immediately alongside React boot.
preloadAdminRoute(window.location.pathname)

createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
