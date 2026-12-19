import './fonts.css'
import './lib/initTheme'
import React from 'react'
import ReactDOM from 'react-dom/client'
import './global.css'
import './lib/logger'
import { PromptWindow } from './components/PromptWindow'
import { ErrorBoundary } from './components/ErrorBoundary'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="Focus Session Error">
      <PromptWindow />
    </ErrorBoundary>
  </React.StrictMode>
)
