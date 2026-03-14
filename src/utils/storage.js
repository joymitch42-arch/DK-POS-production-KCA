/**
 * Storage utility that works both in web (localStorage/IndexedDB) and Electron (file system)
 * Now supports user-specific data isolation with IndexedDB for large datasets
 */

import {
  STORES,
  getAllItems as getItems,
  getAllItems,
  putBatch,
  putItem,
  getItem as getIndexedDBItem,
  getItem,
  isIndexedDBAvailable,
  getStorageInfo as getIndexedDBStorageInfo
} from './indexedDBStorage'
import { isMigrationCompleted } from './migrationUtility'
import { isSupabaseConfigured, isOnline } from '../lib/supabaseClient'
import { loadSession } from './session'
import { 
  hybridReadAllSharedData, 
  hybridWriteAllSharedData,
  fetchPOItemsFromSupabase,
  fetchGRNItemsFromSupabase,
  fetchTransactionItemsFromSupabase
} from '../lib/hybridStorage'
import { isVerboseEnabled } from './debug'

// Silent log - only logs when verbose mode is enabled
// FIX: Was calling itself recursively, now correctly calls console.log/warn
const slog = (...args) => { if (isVerboseEnabled()) console.log(...args) }
const swarn = (...args) => { if (isVerboseEnabled()) console.warn(...args) }

const STORAGE_KEY_PREFIX = 'kerote-whiskey-ballet-pos-data'
const SHARED_STORAGE_KEY = 'kerote-whiskey-ballet-pos-shared-data' // New shared storage key
const USE_INDEXEDDB_KEY = 'kerote-whiskey-ballet-use-indexeddb'

// Check if running in Electron
const isElectron = () => {
  return typeof window !== 'undefined' && window.electronAPI?.isElectron
}

// Check if we should use IndexedDB
const shouldUseIndexedDB = () => {
  try {
    // Use IndexedDB as PRIMARY storage if available (not Electron)
    if (!isElectron() && isIndexedDBAvailable()) {
      const useIndexedDB = localStorage.getItem(USE_INDEXEDDB_KEY)
      // Default to TRUE (IndexedDB is primary), unless explicitly disabled
      // This ensures the system can handle 10,000+ products and 3+ years of transactions
      if (useIndexedDB === 'false') {
        return false // Only return false if explicitly disabled
      }
      return true // Use IndexedDB by default
    }
    return false
  } catch (error) {
    console.error('Error checking IndexedDB usage:', error)
    return false
  }
}

// Enable IndexedDB usage
export const enableIndexedDB = () => {
  try {
    localStorage.setItem(USE_INDEXEDDB_KEY, 'true')
    slog('✅ IndexedDB enabled')
  } catch (error) {
    console.error('Error enabling IndexedDB:', error)
  }
}

// Disable IndexedDB usage (fallback to localStorage)
export const disableIndexedDB = () => {
  try {
    localStorage.setItem(USE_INDEXEDDB_KEY, 'false')
    slog('ℹ️ IndexedDB disabled, using localStorage')
  } catch (error) {
    console.error('Error disabling IndexedDB:', error)
  }
}

// Get user-specific storage key
const getUserStorageKey = (userId) => {
  if (!userId) {
    swarn('No userId provided, using global storage key')
    return STORAGE_KEY_PREFIX // Fallback to old behavior for backwards compatibility
  }
  return `${STORAGE_KEY_PREFIX}-user-${userId}`
}

// Initialize storage with default data
const getDefaultData = () => ({
  inventory: [],
  transactions: [],
  suppliers: [],
  purchaseOrders: [],
  goodsReceivedNotes: [],
  supplierPayments: [],
  stockAdjustments: [], // New field for stock adjustments
  customers: [], // New field for customer management
  expenses: [], // New field for expense tracking
  cashierSessions: [], // Track cashier shifts (start/end times for accountability)
  settings: {
    storeName: 'DK POS',
    currency: 'KES',
    vatRate: 0.16, // Kenyan VAT rate (16%)
    vatEnabled: true, // VAT-inclusive pricing enabled
    spendingLimitPercentage: 50, // Default spending limit as percentage of income
    enableSpendingAlerts: true,
    lastBackupDate: null // For daily auto-backup tracking
  },
  lastSync: null
})

/**
 * Read all data from Supabase for a given adminId
 * Uses hybridStorage which handles all schema mapping and conversions
 */
const readFromSupabase = async (adminId) => {
  if (!adminId || !isOnline() || !isSupabaseConfigured()) {
    return null
  }

  try {
    const data = await hybridReadAllSharedData(adminId)
    return data
  } catch (error) {
    console.error('❌ Supabase read failed:', error?.message || error)
    return null
  }
}

/**
 * Write all data to Supabase for a given adminId
 * Uses hybridStorage which handles all schema mapping and conversions
 */
const writeToSupabase = async (data, adminId, currentUserId, changedIds = null) => {
  if (!adminId || !isOnline() || !isSupabaseConfigured()) {
    return false
  }

  try {
    // FIX #2: Pass skipLocalWrite=true because writeSharedData already wrote to IndexedDB
    // This eliminates the double IndexedDB clear+save that was happening
    // Pass changedIds so syncToSupabase only upserts the specific records that changed
    const success = await hybridWriteAllSharedData(data, adminId, { skipLocalWrite: true, changedIds })
    
    if (success) {
      slog('✅ All data written to Supabase successfully')
    }
    return success

  } catch (error) {
    console.error('❌ Error writing to Supabase:', error)
    return false
  }
}

/**
 * Read data from storage (works in both web and desktop)
 * @param {number|string} userId - The user ID to read data for
 */
export const readData = async (userId = null) => {
  try {
    if (isElectron()) {
      // Desktop mode: read from file system
      const data = await window.electronAPI.readData(userId)
      return data || getDefaultData()
    } else {
      // Web mode: read from localStorage with user-specific key
      const storageKey = getUserStorageKey(userId)
      const stored = localStorage.getItem(storageKey)
      return stored ? JSON.parse(stored) : getDefaultData()
    }
  } catch (error) {
    console.error('Error reading data:', error)
    return getDefaultData()
  }
}

/**
 * Write data to storage (works in both web and desktop)
 * @param {object} data - The data to write
 * @param {number|string} userId - The user ID to write data for
 */
export const writeData = async (data, userId = null) => {
  try {
    if (isElectron()) {
      // Desktop mode: write to file system
      const result = await window.electronAPI.writeData(data, userId)
      return result.success
    } else {
      // Web mode: write to localStorage with user-specific key
      const storageKey = getUserStorageKey(userId)
      try {
        localStorage.setItem(storageKey, JSON.stringify(data))
        return true
      } catch (error) {
        // Handle QuotaExceededError - storage is full
        if (error.name === 'QuotaExceededError' || error.code === 22) {
          swarn('⚠️ localStorage is full, attempting to free space...')
          
          // Try to free up space by removing old data
          try {
            // Use reverse loop to avoid index shifting issues during removal
            for (let i = localStorage.length - 1; i >= 0; i--) {
              const key = key(i)
              if (key && (key.includes('backup') || key.includes('temp'))) {
                localStorage.removeItem(key)
              }
            }
            
            // Try again after cleanup
            localStorage.setItem(storageKey, JSON.stringify(data))
            slog('✅ Data saved after cleanup')
            return true
          } catch (retryError) {
            console.error('❌ Still out of storage after cleanup. Data too large for localStorage.')
            swarn('💡 Consider using IndexedDB or exporting old data')
            throw new Error('Storage full: Please export and clear old data, or use desktop app for unlimited storage')
          }
        }
        throw error
      }
    }
  } catch (error) {
    console.error('Error writing data:', error)
    return false
  }
}

/**
 * Export data (desktop only - shows save dialog)
 * @param {object} data - The data to export
 * @param {number|string} userId - The user ID (for filename)
 */
export const exportData = async (data, userId = null) => {
  try {
    if (isElectron()) {
      const userSuffix = userId ? `-user-${userId}` : ''
      const filename = `kerote-whiskey-ballet-backup${userSuffix}-${new Date().toISOString().split('T')[0]}.json`
      const result = await window.electronAPI.exportData(filename, data)
      return result
    } else {
      // Web fallback: download as file
      const dataStr = JSON.stringify(data, null, 2)
      const dataBlob = new Blob([dataStr], { type: 'application/json' })
      const url = URL.createObjectURL(dataBlob)
      const link = document.createElement('a')
      link.href = url
      const userSuffix = userId ? `-user-${userId}` : ''
      link.download = `kerote-whiskey-ballet-backup${userSuffix}-${new Date().toISOString().split('T')[0]}.json`
      link.click()
      URL.revokeObjectURL(url)
      return { success: true }
    }
  } catch (error) {
    console.error('Error exporting data:', error)
    return { success: false, error: error.message }
  }
}

/**
 * Import data (desktop only - shows open dialog)
 * @param {number|string} userId - The user ID to import data for
 */
export const importData = async (userId = null) => {
  try {
    if (isElectron()) {
      const result = await window.electronAPI.importData()
      return result
    } else {
      // Web fallback: not implemented (would require file input)
      swarn('Import not available in web mode')
      return { success: false, error: 'Import not available in web mode' }
    }
  } catch (error) {
    console.error('Error importing data:', error)
    return { success: false, error: error.message }
  }
}

/**
 * Get storage mode (desktop, indexedDB, or localStorage)
 */
export const getStorageMode = () => {
  if (isElectron()) {
    return 'desktop'
  }
  if (shouldUseIndexedDB()) {
    return 'indexedDB'
  }
  return 'localStorage'
}

/**
 * Get detailed storage type information
 */
export const getStorageType = () => {
  const mode = getStorageMode()
  return {
    mode,
    isPrimary: mode === 'indexedDB' || mode === 'desktop',
    canHandleLargeDatasets: mode === 'indexedDB' || mode === 'desktop',
    maxCapacity: mode === 'desktop' ? 'unlimited' : mode === 'indexedDB' ? '50+ MB' : '~10 MB',
    recommended: mode === 'indexedDB' || mode === 'desktop'
  }
}

/**
 * Check if offline mode is available
 */
export const isOfflineCapable = () => {
  return isElectron() || (typeof localStorage !== 'undefined')
}

// Check if localStorage is available - reuses existing logic
const isLocalStorageAvailable = () => {
  return typeof localStorage !== 'undefined'
}

/**
 * Check if paymentStatus is valid
 * Includes: completed, pending, pending_cancellation (cashier requested; awaiting admin), cancelled
 */
const isValidPaymentStatus = (status) => {
  return status === 'completed' || status === 'pending' ||
    status === 'pending_cancellation' || status === 'cancelled'
}

/**
 * Normalize transaction to ensure paymentStatus is set correctly
 * For backward compatibility with transactions created before paymentStatus was added
 * Exported for unit testing
 */
export const normalizeTransaction = (transaction) => {
  // If paymentStatus is already set to a valid value, keep it
  if (isValidPaymentStatus(transaction.paymentStatus)) {
    return transaction
  }
  
  // Validate paymentMethod exists, default to cash if missing
  const method = transaction.paymentMethod || 'cash'
  
  // For transactions without paymentStatus, infer it from paymentMethod
  // Credit sales should be pending, everything else (cash, mpesa, or unknown) should be completed
  const paymentStatus = method === 'credit' ? 'pending' : 'completed'
  
  return {
    ...transaction,
    paymentMethod: method, // Ensure paymentMethod is set
    paymentStatus
  }
}

/**
 * Read shared data (inventory, transactions - now per-admin isolated)
 * @param {number|string} adminId - The admin ID to read data for (null for legacy shared data)
 * @param {boolean} includeDeleted - Whether to include soft-deleted items (default: false)
 * This ensures data isolation: each admin has their own inventory, transactions, etc.
 */
// Cache version check to avoid repeated localStorage access
let cachedNormalizationVersion = null
let hasCheckedVersion = false

// Short-lived cache to prevent redundant Supabase calls within 5 seconds
let dataCache = null
let dataCacheAdminId = null
let dataCacheTimestamp = 0
const CACHE_TTL = 5000 // 5 seconds

// Invalidate cache - forces next readSharedData() to read from IndexedDB
export const invalidateCache = () => {
  slog('🗑️ Cache invalidated - next read will be fresh')
  dataCache = null
  dataCacheAdminId = null
  dataCacheTimestamp = 0
}

// Throttle IndexedDB cache writes
let lastIndexedDBCacheTime = 0
const INDEXEDDB_CACHE_THROTTLE = 10000 // Only cache to IndexedDB every 10 seconds

// Background refresh callbacks - allows components to get updates
const refreshCallbacks = new Set()
export const onDataRefresh = (callback) => {
  refreshCallbacks.add(callback)
  return () => refreshCallbacks.delete(callback)
}
const notifyRefresh = (data, adminId, source = 'background-cache') => {
  refreshCallbacks.forEach(cb => {
    try { cb(data, adminId) } catch (e) { swarn('Refresh callback error:', e) }
  })
  
  // Dispatch custom event for components to listen to storage refresh
  // CRITICAL: Mark with source so components can ignore background updates and break infinite loop
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('storageRefresh', { 
      detail: { data, adminId, storeName: 'transactions', source } 
    }))
  }
}

/**
 * Read shared data with FAST FIRST strategy:
 * 1. Return IndexedDB data immediately (< 50ms)
 * 2. Fetch Supabase in background
 * 3. Notify listeners when fresh data arrives
 */
export const readSharedData = async (adminId = null, includeDeleted = false) => {
  const NORMALIZATION_VERSION_KEY = 'kerote-whiskey-ballet-normalization-version'
  const CURRENT_VERSION = '1' // Increment this when normalization logic changes
  
  // Check if we have a fresh in-memory cache
  const now = Date.now()
  if (!includeDeleted && dataCache && dataCacheAdminId === adminId && (now - dataCacheTimestamp) < CACHE_TTL) {
    slog('📦 Storage: Returning cached data (fresh)')
    return dataCache
  }
  
  slog(`📖 Storage: Reading shared data for adminId: ${adminId}${includeDeleted ? ' (including deleted)' : ''}`)
  
  try {
    let data
    let gotIndexedDBData = false
    
    // STRATEGY: Load IndexedDB FIRST for instant UI, then background-fetch Supabase
    if (!includeDeleted && adminId && shouldUseIndexedDB() && isIndexedDBAvailable()) {
      try {
        slog('⚡ Fast loading from IndexedDB...')
        const [inventory, transactions, suppliers, purchaseOrders, goodsReceivedNotes,
               supplierPayments, stockAdjustments, customers, expenses, settings] = await Promise.all([
          getItems(STORES.INVENTORY, adminId),
          getItems(STORES.TRANSACTIONS, adminId),
          getItems(STORES.SUPPLIERS, adminId),
          getItems(STORES.PURCHASE_ORDERS, adminId),
          getItems(STORES.GOODS_RECEIVED_NOTES, adminId),
          getItems(STORES.SUPPLIER_PAYMENTS, adminId),
          getItems(STORES.STOCK_ADJUSTMENTS, adminId),
          getItems(STORES.CUSTOMERS, adminId),
          getItems(STORES.EXPENSES, adminId),
          getItem(STORES.SETTINGS, adminId)
        ])
        
        data = {
          inventory: inventory || [],
          transactions: transactions || [],
          suppliers: suppliers || [],
          purchaseOrders: purchaseOrders || [],
          goodsReceivedNotes: goodsReceivedNotes || [],
          supplierPayments: supplierPayments || [],
          stockAdjustments: stockAdjustments || [],
          customers: customers || [],
          expenses: expenses || [],
          settings: settings || getDefaultData().settings
        }
        
        // Check if we got meaningful data
        const hasData = data.inventory.length > 0 || data.suppliers.length > 0 || 
                       data.transactions.length > 0 || data.customers.length > 0
        
        if (hasData) {
          gotIndexedDBData = true
          slog('⚡ IndexedDB data loaded instantly:', {
            inventory: data.inventory.length,
            suppliers: data.suppliers.length,
            transactions: data.transactions.length
          })
          
          // FIX: Enrich POs/GRNs/transactions with items from Supabase
          // IndexedDB stores parent records but items live in normalized Supabase tables
          // Without this, POs show "0 items, KES 0" after refresh
          if (isOnline() && isSupabaseConfigured()) {
            try {
              const [enrichedPOs, enrichedGRNs, enrichedTxns] = await Promise.all([
                data.purchaseOrders.length > 0 
                  ? fetchPOItemsFromSupabase(data.purchaseOrders, adminId) 
                  : data.purchaseOrders,
                data.goodsReceivedNotes.length > 0 
                  ? fetchGRNItemsFromSupabase(data.goodsReceivedNotes, adminId) 
                  : data.goodsReceivedNotes,
                data.transactions.length > 0 
                  ? fetchTransactionItemsFromSupabase(data.transactions, adminId) 
                  : data.transactions,
              ])
              data.purchaseOrders = enrichedPOs
              data.goodsReceivedNotes = enrichedGRNs
              data.transactions = enrichedTxns
            } catch (e) {
              swarn('⚠️ Failed to enrich items from Supabase, using IndexedDB data:', e?.message)
            }
          }
          
          // Update in-memory cache with IndexedDB data
          dataCache = data
          dataCacheAdminId = adminId
          dataCacheTimestamp = now
        }
      } catch (indexedDBError) {
        swarn('⚠️ IndexedDB fast-load failed:', indexedDBError)
      }
    }
    
    //CRITICAL: Check subscription tier before Supabase fetch
    // Standard tier users should NEVER fetch from Supabase (local-only mode)
    let hasRealtimeAccess = false
    try {
      const session = loadSession?.() || JSON.parse(localStorage.getItem('pos-user-session') || '{}')
      hasRealtimeAccess = session?.user?.has_realtime_access === true
    } catch (e) {
      hasRealtimeAccess = false
    }
    
    // Background fetch from Supabase (don't block if we have IndexedDB data)
    // ONLY for Premium tier users with realtime access
    if (!includeDeleted && adminId && isOnline() && isSupabaseConfigured() && hasRealtimeAccess) {
      const fetchSupabase = async () => {
        slog('🌐 Background fetching from Supabase (Premium tier)...')
        const supabaseData = await readFromSupabase(adminId)
        
        if (supabaseData) {
          // CRITICAL FIX: ONLY update cache with Supabase data if it has MEANINGFUL data
          // If Supabase returns 0 items (e.g., RLS blocking), preserve local IndexedDB data
          const hasSupabaseData = (supabaseData.inventory?.length > 0) || 
                                   (supabaseData.transactions?.length > 0) ||
                                   (supabaseData.suppliers?.length > 0) ||
                                   (supabaseData.customers?.length > 0)
          
          if (hasSupabaseData) {
            // Supabase has real data - use it as source of truth
            dataCache = supabaseData
            dataCacheAdminId = adminId
            dataCacheTimestamp = Date.now()
            slog('✅ Cache updated with Supabase data:', {
              inventory: supabaseData.inventory?.length,
              transactions: supabaseData.transactions?.length
            })
          } else {
            // Supabase returned empty - preserve local cache if we have it
            swarn('⚠️ Supabase returned empty data - keeping local cache to prevent data loss')
            // Update timestamp to prevent immediate re-fetch, but keep local data
            if (dataCache && dataCacheAdminId === adminId) {
              dataCacheTimestamp = Date.now()
            }
          }
          
          // DISABLED: Background caching from Supabase reads
          // This was causing race conditions where Supabase data (without new local transactions)
          // would overwrite IndexedDB data (with new transactions), losing data.
          // 
          // Data flow is now:
          // - READS: IndexedDB first (fast), Supabase background (for in-memory cache only)
          // - WRITES: IndexedDB first, then sync to Supabase in background
          // - IndexedDB is only written to when USER creates/updates data (not background fetches)
          //
          // This ensures local transactions are never lost by background overwrites.
          slog('📊 Supabase data fetched (in-memory cache only, no IndexedDB write)')
          
          // CRITICAL FIX: Only notify listeners if Supabase has meaningful data
          // Otherwise, UI components will receive empty arrays and show 0 items!
          if (hasSupabaseData) {
            notifyRefresh(supabaseData, adminId)
          } else {
            slog('⏭️ Skipping notifyRefresh - Supabase data empty, preserving local state')
          }
          return supabaseData
        }
        return null
      }
      
      // If we already have IndexedDB data, fetch Supabase in background (non-blocking)
      if (gotIndexedDBData) {
        fetchSupabase().then(freshData => {
          if (freshData) {
            slog('🔄 Fresh Supabase data available - UI will update via real-time listeners')
          }
        }).catch(e => swarn('Background Supabase fetch failed:', e))
        
        // Return IndexedDB data immediately
        return data
      } else {
        // No IndexedDB data - must wait for Supabase
        slog('🌐 No local data, waiting for Supabase...')
        const supabaseData = await fetchSupabase()
        if (supabaseData) {
          return supabaseData
        }
        slog('⚠️ Supabase read failed or returned null, falling back to IndexedDB/localStorage')
      }
    }
    
    if (isElectron()) {
      // Desktop mode: read from admin-specific or shared file
      const fileKey = adminId ? `admin-${adminId}` : 'shared'
      data = await window.electronAPI.readData(fileKey)
      data = data || getDefaultData()
      
      // Filter deleted items if needed (Electron stores all items)
      if (!includeDeleted && data) {
        const storesToFilter = ['inventory', 'transactions', 'suppliers', 'purchaseOrders', 
                               'goodsReceivedNotes', 'supplierPayments', 'stockAdjustments', 
                               'customers', 'expenses']
        storesToFilter.forEach(store => {
          if (Array.isArray(data[store])) {
            data[store] = data[store].filter(item => !item.deletedAt)
          }
        })
      }
    } else if (shouldUseIndexedDB()) {
      // Web mode with IndexedDB (PRIMARY STORAGE - supports 10,000+ items and 3+ years data)
      try {
        data = {
          inventory: await getAllItems(STORES.INVENTORY, adminId, includeDeleted),
          transactions: await getAllItems(STORES.TRANSACTIONS, adminId, includeDeleted),
          suppliers: await getAllItems(STORES.SUPPLIERS, adminId, includeDeleted),
          purchaseOrders: await getAllItems(STORES.PURCHASE_ORDERS, adminId, includeDeleted),
          goodsReceivedNotes: await getAllItems(STORES.GOODS_RECEIVED_NOTES, adminId, includeDeleted),
          supplierPayments: await getAllItems(STORES.SUPPLIER_PAYMENTS, adminId, includeDeleted),
          stockAdjustments: await getAllItems(STORES.STOCK_ADJUSTMENTS, adminId, includeDeleted),
          customers: await getAllItems(STORES.CUSTOMERS, adminId, includeDeleted),
          expenses: await getAllItems(STORES.EXPENSES, adminId, includeDeleted),
          settings: await getIndexedDBItem(STORES.SETTINGS, adminId, adminId) || getDefaultData().settings,
          lastSync: null
        }
        
        // Auto-migrate from localStorage if IndexedDB is empty but localStorage has data
        const hasIndexedDBData = data.inventory.length > 0 || data.transactions.length > 0
        if (!hasIndexedDBData) {
          const storageKey = adminId ? `${STORAGE_KEY_PREFIX}-admin-${adminId}` : SHARED_STORAGE_KEY
          const stored = localStorage.getItem(storageKey)
          if (stored) {
            const localData = JSON.parse(stored)
            const hasLocalData = (localData.inventory && localData.inventory.length > 0) || 
                                (localData.transactions && localData.transactions.length > 0)
            
            if (hasLocalData) {
              slog('🔄 Auto-migrating data from localStorage to IndexedDB...')
              // Write localStorage data to IndexedDB
              await writeSharedData(localData, adminId)
              data = localData
              slog('✅ Auto-migration completed')
            }
          }
        }
      } catch (indexedDBError) {
        swarn('IndexedDB read failed, falling back to localStorage:', indexedDBError)
        // Fallback to localStorage
        const storageKey = adminId ? `${STORAGE_KEY_PREFIX}-admin-${adminId}` : SHARED_STORAGE_KEY
        const stored = localStorage.getItem(storageKey)
        data = stored ? JSON.parse(stored) : getDefaultData()
        
        // Filter deleted items if needed (localStorage stores all items)
        if (!includeDeleted && data) {
          const storesToFilter = ['inventory', 'transactions', 'suppliers', 'purchaseOrders', 
                                 'goodsReceivedNotes', 'supplierPayments', 'stockAdjustments', 
                                 'customers', 'expenses']
          storesToFilter.forEach(store => {
            if (Array.isArray(data[store])) {
              data[store] = data[store].filter(item => !item.deletedAt)
            }
          })
        }
      }
    } else {
      // Web mode with localStorage: read from admin-specific or shared localStorage key
      const storageKey = adminId ? `${STORAGE_KEY_PREFIX}-admin-${adminId}` : SHARED_STORAGE_KEY
      const stored = localStorage.getItem(storageKey)
      data = stored ? JSON.parse(stored) : getDefaultData()
      
      // Filter deleted items if needed (localStorage stores all items)
      if (!includeDeleted && data) {
        const storesToFilter = ['inventory', 'transactions', 'suppliers', 'purchaseOrders', 
                               'goodsReceivedNotes', 'supplierPayments', 'stockAdjustments', 
                               'customers', 'expenses']
        storesToFilter.forEach(store => {
          if (Array.isArray(data[store])) {
            data[store] = data[store].filter(item => !item.deletedAt)
          }
        })
      }
    }
    
    // Check if transactions need normalization (cached for session)
    if (!hasCheckedVersion) {
      cachedNormalizationVersion = isLocalStorageAvailable() ? localStorage.getItem(NORMALIZATION_VERSION_KEY) : null
      hasCheckedVersion = true
    }
    
    const needsNormalization = cachedNormalizationVersion !== CURRENT_VERSION
    
    // Normalize transactions only if version doesn't match
    if (needsNormalization && data.transactions && Array.isArray(data.transactions)) {
      data.transactions = data.transactions.map(normalizeTransaction)
      
      // Update version flag and cache
      if (isLocalStorageAvailable()) {
        localStorage.setItem(NORMALIZATION_VERSION_KEY, CURRENT_VERSION)
        cachedNormalizationVersion = CURRENT_VERSION
      }
    }
    
    return data
  } catch (error) {
    console.error('Error reading shared data:', error)
    return getDefaultData()
  }
}

/**
 * Write shared data (inventory, transactions - now per-admin isolated)
 * @param {object} data - The data to write
 * @param {number|string} adminId - The admin ID to write data for (null for legacy shared data)
 * @param {number|string} currentUserId - The current user ID making the changes
 * This ensures data isolation: each admin has their own inventory, transactions, etc.
 */
export const writeSharedData = async (data, adminId = null, currentUserId = null, { changedStores = null, changedIds = null } = {}) => {
  // Invalidate cache so next read fetches fresh data
  // CRITICAL FIX: Always invalidate cache for this adminId to prevent stale reads
  if (adminId === dataCacheAdminId || !dataCacheAdminId) {
    dataCache = null
    dataCacheAdminId = null
    dataCacheTimestamp = 0
  }
  
  // FIX #1: Only sync changed stores to Supabase if specified
  // This eliminates re-syncing 9 unchanged stores (transactions, suppliers, etc.)
  const supabaseData = changedStores ? 
    Object.fromEntries(Object.entries(data).filter(([key]) => changedStores.includes(key))) :
    data
  
  slog(`💾 Storage: Writing shared data for adminId: ${adminId}`, changedStores ? `(Supabase sync limited to: ${changedStores.join(', ')})` : '(full sync)')
  
  try {
    // FAST: Write to IndexedDB first (instant, for offline access)
    let localWriteSuccess = false
    
    if (isElectron()) {
      const fileKey = adminId ? `admin-${adminId}` : 'shared'
      const result = await window.electronAPI.writeData(data, fileKey)
      localWriteSuccess = result.success
    } else if (shouldUseIndexedDB()) {
      slog('⚡ Writing to IndexedDB (fast)...')
      try {
        const writePromises = []
        
        if (data.inventory && Array.isArray(data.inventory)) {
          writePromises.push(putBatch(STORES.INVENTORY, adminId, data.inventory))
        }
        if (data.transactions && Array.isArray(data.transactions)) {
          writePromises.push(putBatch(STORES.TRANSACTIONS, adminId, data.transactions))
        }
        if (data.suppliers && Array.isArray(data.suppliers)) {
          writePromises.push(putBatch(STORES.SUPPLIERS, adminId, data.suppliers))
        }
        if (data.purchaseOrders && Array.isArray(data.purchaseOrders)) {
          writePromises.push(putBatch(STORES.PURCHASE_ORDERS, adminId, data.purchaseOrders))
        }
        if (data.goodsReceivedNotes && Array.isArray(data.goodsReceivedNotes)) {
          writePromises.push(putBatch(STORES.GOODS_RECEIVED_NOTES, adminId, data.goodsReceivedNotes))
        }
        if (data.supplierPayments && Array.isArray(data.supplierPayments)) {
          writePromises.push(putBatch(STORES.SUPPLIER_PAYMENTS, adminId, data.supplierPayments))
        }
        if (data.stockAdjustments && Array.isArray(data.stockAdjustments)) {
          writePromises.push(putBatch(STORES.STOCK_ADJUSTMENTS, adminId, data.stockAdjustments))
        }
        if (data.customers && Array.isArray(data.customers)) {
          writePromises.push(putBatch(STORES.CUSTOMERS, adminId, data.customers))
        }
        if (data.expenses && Array.isArray(data.expenses)) {
          writePromises.push(putBatch(STORES.EXPENSES, adminId, data.expenses))
        }
        if (data.settings) {
          writePromises.push(putItem(STORES.SETTINGS, adminId, data.settings))
        }
        
        await Promise.all(writePromises)
        slog(`✅ IndexedDB write complete (instant)`)
        localWriteSuccess = true
      } catch (indexedDBError) {
        swarn('⚠️ IndexedDB write failed:', indexedDBError)
        // Fallback to localStorage
        const storageKey = adminId ? `${STORAGE_KEY_PREFIX}-admin-${adminId}` : SHARED_STORAGE_KEY
        localStorage.setItem(storageKey, JSON.stringify(data))
        localWriteSuccess = true
      }
    } else {
      // Fallback to localStorage
      const storageKey = adminId ? `${STORAGE_KEY_PREFIX}-admin-${adminId}` : SHARED_STORAGE_KEY
      localStorage.setItem(storageKey, JSON.stringify(data))
      localWriteSuccess = true
    }
    
    // CRITICAL: Check subscription tier before Supabase sync
    // Standard tier users should NEVER sync to Supabase (local-only mode)
    let hasRealtimeAccess = false
    try {
      const session = loadSession?.() || JSON.parse(localStorage.getItem('pos-user-session') || '{}')
      hasRealtimeAccess = session?.user?.has_realtime_access === true
      
      // DEBUG: Log subscription check
      console.log('🔍 writeSharedData Subscription Check:', {
        hasSession: !!session,
        hasUser: !!session?.user,
        userId: session?.user?.id?.substring(0, 8),
        has_realtime_access: session?.user?.has_realtime_access,
        subscription_tier: session?.user?.subscription_tier,
        hasRealtimeAccess,
        isOnline: isOnline(),
        isSupabaseConfigured: isSupabaseConfigured(),
        willSync: adminId && isOnline() && isSupabaseConfigured() && hasRealtimeAccess
      })
    } catch (e) {
      console.error('❌ Error checking subscription:', e)
      hasRealtimeAccess = false
    }
    
    // BACKGROUND: Sync to Supabase asynchronously (non-blocking)
    // ONLY for Premium tier users with realtime access
    if (adminId && isOnline() && isSupabaseConfigured() && hasRealtimeAccess) {
      // FIX #1: Only sync changed stores to Supabase (not ALL 9 stores every time)
      const dataForSupabase = changedStores ? supabaseData : data
      slog('🌐 Starting background Supabase sync (Premium tier)...', changedStores ? `(only: ${changedStores.join(', ')})` : '(all stores)')
      // Don't await - let it run in background
      writeToSupabase(dataForSupabase, adminId, currentUserId || adminId, changedIds)
        .then(success => {
          if (success) {
            slog('✅ Background Supabase sync complete')
          } else {
            swarn('⚠️ Background Supabase sync failed (data saved locally)')
          }
        })
        .catch(err => swarn('⚠️ Background Supabase sync error:', err))
    } else if (adminId && !hasRealtimeAccess) {
      // Standard tier - confirm local-only save
      slog('💾 Data saved locally (Standard tier - no cloud sync)')
    }
    
    return localWriteSuccess
  } catch (error) {
    console.error('❌ Error writing shared data:', error)
    // Fallback to localStorage on any error
    try {
      const storageKey = adminId ? `${STORAGE_KEY_PREFIX}-admin-${adminId}` : SHARED_STORAGE_KEY
      localStorage.setItem(storageKey, JSON.stringify(data))
      slog('✅ Data saved to localStorage fallback')
      return true
    } catch (localStorageError) {
      console.error('❌ All storage methods failed:', localStorageError)
      return false
    }
  }
}

/**
 * Get available storage space (web only)
 * @returns {object} Storage info with used and available space
 */
export const getStorageInfo = async () => {
  try {
    if (isElectron()) {
      return { mode: 'desktop', unlimited: true }
    }
    
    if (shouldUseIndexedDB()) {
      // Get IndexedDB storage info
      const info = await getIndexedDBStorageInfo()
      return {
        mode: 'indexedDB',
        ...info
      }
    }
    
    if ('storage' in navigator && 'estimate' in navigator.storage) {
      const estimate = await navigator.storage.estimate()
      const used = estimate.usage || 0
      const quota = estimate.quota || 0
      const available = quota - used
      const percentUsed = quota > 0 ? (used / quota * 100).toFixed(2) : 0
      
      return {
        mode: 'web',
        used: Math.round(used / 1024 / 1024 * 100) / 100, // MB
        quota: Math.round(quota / 1024 / 1024 * 100) / 100, // MB
        available: Math.round(available / 1024 / 1024 * 100) / 100, // MB
        percentUsed: parseFloat(percentUsed)
      }
    }
    
    // Fallback - estimate localStorage usage
    let totalSize = 0
    for (let i = 0; i < localStorage.length; i++) {
      const key = key(i)
      if (key) {
        const item = localStorage.getItem(key)
        totalSize += key.length + (item ? item.length : 0)
      }
    }
    
    return {
      mode: 'web',
      used: Math.round(totalSize / 1024 / 1024 * 100) / 100, // MB
      estimatedQuota: 10, // MB (typical localStorage limit)
      warning: 'Using localStorage estimate'
    }
  } catch (error) {
    console.error('Error getting storage info:', error)
    return { mode: 'web', error: error.message }
  }
}

/**
 * Migrate existing transactions to ensure paymentStatus is set
 * This is a one-time migration for transactions created before paymentStatus was added
 * @returns {Promise<{success: boolean, migrated: number}>}
 */
export const migrateTransactionsPaymentStatus = async (adminId) => {
  const MIGRATION_FLAG_KEY = 'kerote-whiskey-ballet-payment-status-migration-done'
  
  try {
    // Validate adminId
    if (!adminId) {
      swarn('⚠️ Migration skipped: No adminId provided')
      return { success: false, migrated: 0, error: 'No adminId' }
    }
    
    // Check if migration has already been completed
    if (isLocalStorageAvailable() && localStorage.getItem(MIGRATION_FLAG_KEY) === 'true') {
      return { success: true, migrated: 0, alreadyMigrated: true }
    }
    
    const data = await readSharedData(adminId)
    
    if (!data.transactions || !Array.isArray(data.transactions)) {
      // Mark as migrated even if no transactions exist
      if (isLocalStorageAvailable()) {
        localStorage.setItem(MIGRATION_FLAG_KEY, 'true')
      }
      return { success: true, migrated: 0 }
    }
    
    let migratedCount = 0
    const updatedTransactions = data.transactions.map(transaction => {
      // Check if paymentStatus needs to be set using helper
      if (!isValidPaymentStatus(transaction.paymentStatus)) {
        migratedCount++
        return normalizeTransaction(transaction)
      }
      return transaction
    })
    
    if (migratedCount > 0) {
      // Save the migrated data back
      // CRITICAL FIX: writeSharedData signature is (data, adminId) not (adminId, data)!
      const success = await writeSharedData({
        ...data,
        transactions: updatedTransactions
      }, adminId)
      
      if (success) {
        // Mark migration as completed
        if (isLocalStorageAvailable()) {
          localStorage.setItem(MIGRATION_FLAG_KEY, 'true')
        }
        slog(`✅ Migrated ${migratedCount} transactions to include paymentStatus`)
      }
      
      return { success, migrated: migratedCount }
    }
    
    // No transactions needed migration, mark as completed
    if (isLocalStorageAvailable()) {
      localStorage.setItem(MIGRATION_FLAG_KEY, 'true')
    }
    
    return { success: true, migrated: 0 }
  } catch (error) {
    console.error('Error migrating transactions:', error)
    return { success: false, migrated: 0, error: error.message }
  }
}

// Cache for IndexedDB functions to avoid repeated dynamic imports
let indexedDBFunctionsCache = null

/**
 * Get IndexedDB functions (cached to avoid repeated imports)
 */
const getIndexedDBFunctions = async () => {
  if (!indexedDBFunctionsCache) {
    indexedDBFunctionsCache = await import('./indexedDBStorage')
  }
  return indexedDBFunctionsCache
}

/**
 * Get deleted items from a specific store (works with all storage modes)
 * @param {string} storeName - Name of the data store ('inventory', 'transactions', etc.)
 * @param {string|number} adminId - Admin ID for isolation
 * @returns {Promise<Array>} Array of deleted items
 */
export const getDeletedItems = async (storeName, adminId) => {
  try {
    if (shouldUseIndexedDB()) {
      // Use IndexedDB-specific function (cached)
      const { getDeletedItems: getDeletedItemsIDB } = await getIndexedDBFunctions()
      return await getDeletedItemsIDB(storeName, adminId)
    } else {
      // For localStorage/desktop: read shared data and filter deleted items
      const sharedData = await readSharedData(adminId)
      const dataArray = sharedData[storeName] || []
      
      // Filter to only include items with deletedAt field
      const deletedItems = dataArray.filter(item => item.deletedAt != null)
      
      slog(`🗑️ Storage: Retrieved ${deletedItems.length} deleted items from ${storeName} for adminId: ${adminId}`)
      return deletedItems
    }
  } catch (error) {
    console.error(`Error getting deleted items from ${storeName}:`, error)
    return []
  }
}

/**
 * Restore a single deleted item (works with all storage modes)
 * @param {string} storeName - Name of the data store
 * @param {string|number} adminId - Admin ID for isolation
 * @param {string|number} itemId - Item ID to restore
 * @returns {Promise<boolean>} Success status
 */
export const restoreItem = async (storeName, adminId, itemId) => {
  try {
    if (shouldUseIndexedDB()) {
      // Use IndexedDB-specific function (cached)
      const { restoreItem: restoreItemIDB } = await getIndexedDBFunctions()
      return await restoreItemIDB(storeName, adminId, itemId)
    } else {
      // For localStorage/desktop: read, modify, and write back
      const sharedData = await readSharedData(adminId)
      const dataArray = sharedData[storeName] || []
      
      // Find the item and remove deletedAt/deletedBy fields
      let restored = false
      const updatedArray = dataArray.map(item => {
        if (item.id === itemId && item.deletedAt) {
          restored = true
          const restoredItem = { ...item }
          delete restoredItem.deletedAt
          delete restoredItem.deletedBy
          return restoredItem
        }
        return item
      })
      
      if (!restored) {
        swarn(`⚠️ Item ${itemId} not found or not deleted in ${storeName}`)
        return false
      }
      
      // Write back the updated data
      const success = await writeSharedData({
        ...sharedData,
        [storeName]: updatedArray
      }, adminId)
      
      if (success) {
        slog(`♻️ Storage: Restored item ${itemId} in ${storeName}`)
      }
      
      return success
    }
  } catch (error) {
    console.error(`Error restoring item ${itemId} from ${storeName}:`, error)
    return false
  }
}

/**
 * Restore all items deleted within a time range (works with all storage modes)
 * @param {string|number} adminId - Admin ID for isolation
 * @param {string} startTimestamp - ISO timestamp start of range
 * @param {string} endTimestamp - ISO timestamp end of range
 * @returns {Promise<{results: Object, totalRestored: number, totalFailed: number}>}
 */
export const restoreAllDataByTimeRange = async (adminId, startTimestamp, endTimestamp) => {
  try {
    if (shouldUseIndexedDB()) {
      // Use IndexedDB-specific function (cached)
      const { restoreAllDataByTimeRange: restoreAllIDB } = await getIndexedDBFunctions()
      return await restoreAllIDB(adminId, startTimestamp, endTimestamp)
    } else {
      // For localStorage/desktop: restore items from all stores
      slog(`♻️ Storage: Starting batch restore for adminId: ${adminId}`)
      
      const sharedData = await readSharedData(adminId)
      const results = {}
      let totalRestored = 0
      let totalFailed = 0
      
      // List of stores to check
      const storesToRestore = [
        'inventory',
        'transactions',
        'suppliers',
        'purchaseOrders',
        'goodsReceivedNotes',
        'supplierPayments',
        'stockAdjustments',
        'customers',
        'expenses'
      ]
      
      const updatedData = { ...sharedData }
      
      for (const storeName of storesToRestore) {
        const dataArray = sharedData[storeName] || []
        let restoredCount = 0
        let failedCount = 0
        
        // Restore items within the time range
        const updatedArray = dataArray.map(item => {
          if (item.deletedAt && 
              item.deletedAt >= startTimestamp && 
              item.deletedAt <= endTimestamp) {
            restoredCount++
            const restoredItem = { ...item }
            delete restoredItem.deletedAt
            delete restoredItem.deletedBy
            return restoredItem
          }
          return item
        })
        
        updatedData[storeName] = updatedArray
        results[storeName] = { restored: restoredCount, failed: failedCount }
        totalRestored += restoredCount
        totalFailed += failedCount
      }
      
      // Write back all updated data
      const success = await writeSharedData(updatedData, adminId)
      
      if (!success) {
        console.error('❌ Failed to write restored data')
        // If write fails, all items that were counted as restored should be counted as failed
        return { results: {}, totalRestored: 0, totalFailed: totalRestored }
      }
      
      slog(`✅ Batch restore complete: ${totalRestored} total restored, ${totalFailed} total failed`)
      return { results, totalRestored, totalFailed }
    }
  } catch (error) {
    console.error('Error in batch restore:', error)
    throw error
  }
}
