import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { STORAGE_KEYS } from './constants/storage'
import { useWorkoutStore } from './store'
import { initializeAutoBackup } from './utils/autoBackup'
import { requestStoragePersistence } from './utils/storagePersistence'

// Synchronous theme init - prevents flash of wrong theme
try {
  const stored = localStorage.getItem(STORAGE_KEYS.themeStore);
  if (stored) {
    const { state } = JSON.parse(stored);
    if (state?.theme) {
      if (state.theme === 'light') {
        document.documentElement.removeAttribute('data-theme');
      } else {
        document.documentElement.setAttribute('data-theme', state.theme);
      }
    }
  } else {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
} catch {
  document.documentElement.setAttribute('data-theme', 'dark');
}

initializeAutoBackup();

// Ask the browser to keep our data (e.g. Safari evicts site data after 7 days
// without a visit). Only once there is something worth protecting.
if (useWorkoutStore.getState().completedSessions.length > 0) {
  void requestStoragePersistence();
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
