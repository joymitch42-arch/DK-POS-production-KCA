/**
 * Sync Status Bar Component
 * 
 * Displays current sync status with visual indicators:
 * - 🟢 Online & Synced
 * - 🟡 Syncing...
 * - 🔴 Offline
 * - ⚠️ Conflicts detected
 */

import { useState, useEffect } from 'react'
import { isOnline } from '../lib/supabaseClient'
import {
  getSyncStatus,
  addSyncListener,
  getPendingSyncCount,
  forceSync,
  SyncStatus,
} from '../utils/syncManager'
import { loadSession } from '../utils/session'
import { Wifi, WifiOff, RefreshCw, AlertCircle, CheckCircle, Clock } from 'lucide-react'

export default function SyncStatusBar() {
  const [online, setOnline] = useState(isOnline())
  const [syncStatus, setSyncStatus] = useState(getSyncStatus())
  const [pendingCount, setPendingCount] = useState(0)
  const [showDetails, setShowDetails] = useState(false)
  const [isLoggedIn, setIsLoggedIn] = useState(false)

  // Check if user is logged in
  useEffect(() => {
    const session = loadSession()
    setIsLoggedIn(!!session?.user)
  }, [])

  // Update online status
  useEffect(() => {
    const handleOnline = () => setOnline(true)
    const handleOffline = () => setOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // Listen to sync status changes
  useEffect(() => {
    // Only run sync logic when logged in
    if (!isLoggedIn) return
    
    const unsubscribe = addSyncListener((status) => {
      setSyncStatus(status)
    })

    // Update pending count every 5 seconds
    const interval = setInterval(async () => {
      try {
        const count = await getPendingSyncCount()
        setPendingCount(count)
      } catch (error) {
        // Ignore errors when not logged in
        console.debug('SyncStatusBar: Could not get pending count', error.message)
      }
    }, 5000)

    return () => {
      unsubscribe()
      clearInterval(interval)
    }
  }, [isLoggedIn])

  // Get status display
  const getStatusDisplay = () => {
    if (!online) {
      return {
        icon: <WifiOff className="w-4 h-4" />,
        text: `Offline${pendingCount > 0 ? ` (${pendingCount} pending)` : ''}`,
        color: 'bg-red-500',
        textColor: 'text-red-100',
      }
    }

    if (syncStatus.status === SyncStatus.SYNCING) {
      return {
        icon: <RefreshCw className="w-4 h-4 animate-spin" />,
        text: `Syncing... (${pendingCount} remaining)`,
        color: 'bg-yellow-500',
        textColor: 'text-yellow-100',
      }
    }

    if (syncStatus.status === SyncStatus.CONFLICT) {
      return {
        icon: <AlertCircle className="w-4 h-4" />,
        text: 'Conflicts detected',
        color: 'bg-orange-500',
        textColor: 'text-orange-100',
      }
    }

    if (syncStatus.status === SyncStatus.ERROR) {
      return {
        icon: <AlertCircle className="w-4 h-4" />,
        text: `Errors (${pendingCount} failed)`,
        color: 'bg-red-500',
        textColor: 'text-red-100',
      }
    }

    // Success / Idle
    const lastSyncText = syncStatus.lastSync
      ? new Date(syncStatus.lastSync).toLocaleTimeString()
      : 'Never'

    return {
      icon: <CheckCircle className="w-4 h-4" />,
      text: `Online • Last sync: ${lastSyncText}`,
      color: 'bg-green-500',
      textColor: 'text-green-100',
    }
  }

  const status = getStatusDisplay()

  const handleSync = async () => {
    if (online) {
      await forceSync()
    }
  }

  // Don't show sync bar when not logged in
  if (!isLoggedIn) {
    return null
  }

  // Only show when offline or has pending items - otherwise stay hidden
  // Users don't need to see "Online" all the time
  if (online && pendingCount === 0 && syncStatus.status !== SyncStatus.SYNCING) {
    return null
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50">
      <div
        className={`${status.color} ${status.textColor} px-4 py-2 flex items-center justify-center shadow-md`}
      >
        <div className="flex items-center gap-2">
          {status.icon}
          <span className="text-sm font-medium">{status.text}</span>
        </div>
      </div>
    </div>
  )
}
