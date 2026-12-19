import './fonts.css'
import './lib/initTheme'
import React from 'react'
import ReactDOM from 'react-dom/client'
import './global.css'
import './lib/logger'
import { TaskbarWidget } from './components/TaskbarWidget'
import { ErrorBoundary } from './components/ErrorBoundary'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="Widget Error">
      <TaskbarWidget />
    </ErrorBoundary>
  </React.StrictMode>
)
