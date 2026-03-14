"use client"

import { useState, useEffect } from "react"
import { getAdminNotifications, markAdminNotificationRead } from "../utils/adminNotifications"
import { formatRelativeTime } from "../utils/timeFormat"

/**
 * Shows recent admin notifications (e.g. cancellation requested).
 * Used on Admin Dashboard; admin can click to go to Transaction History.
 */
export default function AdminNotificationsPanel({ adminId, onNavigateToTransactions, onRefresh }) {
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)

  const load = async () => {
    if (!adminId) {
      setNotifications([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const list = await getAdminNotifications(adminId)
      setNotifications(list)
    } catch (e) {
      console.warn('AdminNotificationsPanel load:', e)
      setNotifications([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [adminId])

  const handleMarkAllRead = async () => {
    if (!adminId) return
    await markAdminNotificationRead(adminId)
    await load()
    onRefresh?.()
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('admin-notifications-updated'))
  }

  const handleClick = async (n) => {
    if (!n.read) {
      await markAdminNotificationRead(adminId, n.id)
      await load()
      onRefresh?.()
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('admin-notifications-updated'))
    }
    if (n.transactionId && onNavigateToTransactions) {
      onNavigateToTransactions(n.transactionId)
    }
  }

  const getIcon = (type) => {
    switch (type) {
      case 'cancellation_requested':
        return '⏳'
      default:
        return '📋'
    }
  }

  const unreadCount = notifications.filter(n => !n.read).length

  if (loading) {
    return (
      <div className="bg-card border border-border rounded-lg shadow-sm p-6">
        <h3 className="text-lg font-bold text-foreground mb-4">Recent notifications</h3>
        <div className="space-y-2">
          {[1, 2, 3].map(i => (
            <div key={i} className="animate-pulse h-14 bg-muted/50 rounded-lg" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="bg-card border border-border rounded-lg shadow-[0_4px_20px_-4px_rgba(0,0,0,0.1)] flex flex-col max-h-[400px]">
      <div className="p-4 border-b border-border shrink-0 flex items-center justify-between">
        <div>
          <h3 className="text-lg font-bold text-foreground">Recent notifications</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Activities that need your attention</p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="text-xs font-semibold text-primary hover:text-primary/80"
          >
            Mark all read
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-4 scrollbar-thin">
        {notifications.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">No recent notifications</p>
        ) : (
          <ul className="space-y-2">
            {notifications.slice(0, 20).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => handleClick(n)}
                  className={`w-full text-left flex gap-3 p-3 rounded-lg border transition-all hover:bg-muted/50 ${
                    n.read ? 'bg-muted/20 border-border/50' : 'bg-amber-500/10 border-amber-500/30'
                  }`}
                >
                  <span className="text-xl shrink-0">{getIcon(n.type)}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground">{n.description || 'Notification'}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {formatRelativeTime(n.timestamp)}
                      {n.transactionId && (
                        <span className="ml-1 font-mono">
                          · {typeof n.transactionId === 'string' ? n.transactionId.slice(-8) : n.transactionId}
                        </span>
                      )}
                    </p>
                  </div>
                  {!n.read && (
                    <span className="shrink-0 w-2 h-2 rounded-full bg-amber-500 mt-2" aria-hidden />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
