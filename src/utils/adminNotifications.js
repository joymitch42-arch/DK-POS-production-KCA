/**
 * Admin notifications – recent activities that need admin attention.
 * Stored in localStorage per adminId so admins see e.g. "Cashier requested cancellation".
 */

const STORAGE_KEY_PREFIX = 'kerote-admin-notifications'
const MAX_NOTIFICATIONS = 200

function getKey(adminId) {
  return `${STORAGE_KEY_PREFIX}-${adminId}`
}

/**
 * Get all notifications for an admin (newest first).
 * @param {string|number} adminId
 * @returns {Promise<Array<{ id, type, read, timestamp, ... }>>}
 */
export async function getAdminNotifications(adminId) {
  if (!adminId) return []
  try {
    const key = getKey(adminId)
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch (e) {
    console.warn('adminNotifications get:', e)
    return []
  }
}

/**
 * Add one notification. Keeps list capped and newest-first.
 * @param {string|number} adminId
 * @param {{ type: string, transactionId?: string, requestedBy?: string, reason?: string, notes?: string, description?: string, [k: string]: any }} notification
 */
export async function addAdminNotification(adminId, notification) {
  if (!adminId) return
  const list = await getAdminNotifications(adminId)
  const item = {
    id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    read: false,
    timestamp: new Date().toISOString(),
    ...notification
  }
  list.unshift(item)
  const trimmed = list.slice(0, MAX_NOTIFICATIONS)
  try {
    localStorage.setItem(getKey(adminId), JSON.stringify(trimmed))
  } catch (e) {
    console.warn('adminNotifications add:', e)
  }
}

/**
 * Mark a notification as read (or mark all as read).
 * @param {string|number} adminId
 * @param {string} [notificationId] – if omitted, mark all as read
 */
export async function markAdminNotificationRead(adminId, notificationId) {
  if (!adminId) return
  const list = await getAdminNotifications(adminId)
  if (notificationId) {
    const idx = list.findIndex(n => n.id === notificationId)
    if (idx !== -1) list[idx].read = true
  } else {
    list.forEach(n => { n.read = true })
  }
  try {
    localStorage.setItem(getKey(adminId), JSON.stringify(list))
  } catch (e) {
    console.warn('adminNotifications markRead:', e)
  }
}

/**
 * Count of unread notifications for badge.
 * @param {string|number} adminId
 * @returns {Promise<number>}
 */
export async function getAdminUnreadCount(adminId) {
  const list = await getAdminNotifications(adminId)
  return list.filter(n => !n.read).length
}

/**
 * Delete a notification (e.g., after admin has acted on it).
 * @param {string|number} adminId
 * @param {string} notificationId
 */
export async function deleteAdminNotification(adminId, notificationId) {
  if (!adminId || !notificationId) return
  const list = await getAdminNotifications(adminId)
  const filtered = list.filter(n => n.id !== notificationId)
  try {
    localStorage.setItem(getKey(adminId), JSON.stringify(filtered))
  } catch (e) {
    console.warn('adminNotifications delete:', e)
  }
}

/**
 * Delete all notifications for a specific transaction.
 * @param {string|number} adminId
 * @param {string} transactionId
 */
export async function deleteNotificationsByTransaction(adminId, transactionId) {
  if (!adminId || !transactionId) return
  const list = await getAdminNotifications(adminId)
  const filtered = list.filter(n => n.transactionId !== transactionId)
  try {
    localStorage.setItem(getKey(adminId), JSON.stringify(filtered))
  } catch (e) {
    console.warn('adminNotifications deleteByTransaction:', e)
  }
}
