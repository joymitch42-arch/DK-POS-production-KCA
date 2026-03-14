/**
 * Cashier shift tracking for accountability
 * Cashiers manually start/end their shifts via dashboard buttons
 * Stored in localStorage per adminId (similar to adminNotifications) to avoid IndexedDB schema changes
 */

import { getAdminIdForStorage } from './auth'
import { getDateRangeEnd } from './businessDay'

const STORAGE_KEY_PREFIX = 'kerote-cashier-sessions'
const MAX_SESSIONS = 1000 // Keep last 1000 sessions per admin

// Verbose logging helper
function isVerboseEnabled() {
  if (typeof window === 'undefined') return false
  return localStorage.getItem('kerote-verbose-logs') === 'true'
}
const slog = (...args) => { if (isVerboseEnabled()) console.log(...args) }

function getKey(adminId) {
  return `${STORAGE_KEY_PREFIX}-${adminId}`
}

async function getCashierSessionsFromStorage(adminId) {
  if (!adminId) return []
  try {
    const key = getKey(adminId)
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    const list = raw ? JSON.parse(raw) : []
    const result = Array.isArray(list) ? list : []
    slog(`📋 CashierSessions: Loaded ${result.length} sessions for adminId ${adminId}`)
    return result
  } catch (e) {
    console.warn('cashierSessions get:', e)
    return []
  }
}

async function saveCashierSessionsToStorage(adminId, sessions) {
  if (!adminId) return
  try {
    const key = getKey(adminId)
    const trimmed = sessions.slice(0, MAX_SESSIONS) // Keep only recent sessions
    localStorage.setItem(key, JSON.stringify(trimmed))
    slog(`💾 CashierSessions: Saved ${trimmed.length} sessions for adminId ${adminId}`)
  } catch (e) {
    console.warn('cashierSessions save:', e)
  }
}

/**
 * Start a cashier shift (called when cashier clicks "Start Shift")
 * @param {object} user - The cashier user object
 * @returns {Promise<{success: boolean, sessionId?: string}>}
 */
export async function startCashierShift(user) {
  if (!user || user.role !== 'cashier') {
    return { success: false, error: 'Only cashiers can start shifts' }
  }
  
  const adminId = getAdminIdForStorage(user)
  if (!adminId) {
    return { success: false, error: 'Invalid admin configuration' }
  }
  
  try {
    const sessions = await getCashierSessionsFromStorage(adminId)
    
    // Check if there's an active shift (no endTime) for this cashier
    const activeShift = sessions.find(
      s => s.userId === user.id && !s.sessionEndTime
    )
    
    if (activeShift) {
      return { success: false, error: 'You already have an active shift. Please end it first.' }
    }
    
    // Create new shift
    const sessionId = `shift-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    const newShift = {
      id: sessionId,
      userId: user.id,
      cashierName: user.name,
      sessionStartTime: new Date().toISOString(),
      sessionEndTime: null, // null = active shift
      transactionIds: []
    }
    
    sessions.push(newShift)
    await saveCashierSessionsToStorage(adminId, sessions)
    
    // Dispatch event to notify UI of shift change
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cashier-shift-changed'))
    }
    
    return { success: true, sessionId, shift: newShift }
  } catch (error) {
    console.error('Error starting cashier shift:', error)
    return { success: false, error: error.message }
  }
}

/**
 * End a cashier shift (called when cashier clicks "End Shift")
 * @param {object} user - The cashier user object
 * @returns {Promise<{success: boolean}>}
 */
export async function endCashierShift(user) {
  if (!user || user.role !== 'cashier') {
    return { success: false, error: 'Only cashiers can end shifts' }
  }
  
  const adminId = getAdminIdForStorage(user)
  if (!adminId) {
    return { success: false, error: 'Invalid admin configuration' }
  }
  
  try {
    const sessions = await getCashierSessionsFromStorage(adminId)
    
    // Find active shift for this cashier
    const activeShiftIndex = sessions.findIndex(
      s => s.userId === user.id && !s.sessionEndTime
    )
    
    if (activeShiftIndex === -1) {
      return { success: false, error: 'No active shift found' }
    }
    
    // End the shift
    sessions[activeShiftIndex].sessionEndTime = new Date().toISOString()
    await saveCashierSessionsToStorage(adminId, sessions)
    
    // Dispatch event to notify UI of shift change
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cashier-shift-changed'))
    }
    
    return { success: true }
  } catch (error) {
    console.error('Error ending cashier shift:', error)
    return { success: false, error: error.message }
  }
}

/**
 * Link a transaction to the current active cashier shift
 * @param {object} user - The cashier user object
 * @param {string} transactionId - The transaction ID to link
 * @returns {Promise<{success: boolean}>}
 */
export async function linkTransactionToShift(user, transactionId) {
  if (!user || user.role !== 'cashier') {
    return { success: false }
  }
  
  const adminId = getAdminIdForStorage(user)
  if (!adminId) return { success: false }
  
  try {
    const sessions = await getCashierSessionsFromStorage(adminId)
    
    // Find active shift for this cashier
    const activeShift = sessions.find(
      s => s.userId === user.id && !s.sessionEndTime
    )
    
    if (!activeShift) {
      // No active shift - transaction still saved, just not linked to shift
      return { success: false, error: 'No active shift' }
    }
    
    // Add transaction ID if not already present
    if (!activeShift.transactionIds.includes(transactionId)) {
      activeShift.transactionIds.push(transactionId)
      await saveCashierSessionsToStorage(adminId, sessions)
    }
    
    return { success: true }
  } catch (error) {
    console.error('Error linking transaction to shift:', error)
    return { success: false }
  }
}

/**
 * Get active shift for a cashier
 * @param {object} user - The cashier user object
 * @returns {Promise<{success: boolean, shift?: object}>}
 */
export async function getActiveCashierShift(user) {
  if (!user || user.role !== 'cashier') {
    return { success: false, shift: null }
  }
  
  const adminId = getAdminIdForStorage(user)
  if (!adminId) return { success: false, shift: null }
  
  try {
    const sessions = await getCashierSessionsFromStorage(adminId)
    
    const activeShift = sessions.find(
      s => s.userId === user.id && !s.sessionEndTime
    )
    
    return { success: true, shift: activeShift || null }
  } catch (error) {
    console.error('Error getting active cashier shift:', error)
    return { success: false, shift: null }
  }
}

/**
 * Get all cashier shifts (for admin reports)
 * @param {number|string} adminId - Admin ID
 * @param {object} filters - { cashierId?, startDate?, endDate? }
 * @returns {Promise<Array>}
 */
export async function getCashierShifts(adminId, filters = {}) {
  if (!adminId) return []
  
  try {
    const sessions = await getCashierSessionsFromStorage(adminId)
    
    let filtered = [...sessions]
    
    if (filters.cashierId) {
      filtered = filtered.filter(s => s.userId === filters.cashierId)
    }
    
    if (filters.startDate) {
      const start = new Date(filters.startDate)
      filtered = filtered.filter(s => {
        const sessionStart = new Date(s.sessionStartTime)
        return sessionStart >= start
      })
    }
    
    if (filters.endDate) {
      const end = getDateRangeEnd(filters.endDate)
      filtered = filtered.filter(s => {
        const sessionStart = new Date(s.sessionStartTime)
        return sessionStart <= end
      })
    }
    
    return filtered.sort((a, b) => 
      new Date(b.sessionStartTime) - new Date(a.sessionStartTime)
    )
  } catch (error) {
    console.error('Error getting cashier shifts:', error)
    return []
  }
}
