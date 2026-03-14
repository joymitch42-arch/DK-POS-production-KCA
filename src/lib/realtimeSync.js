/**
 * Supabase Real-time Sync Manager
 * 
 * Provides real-time data synchronization between Supabase and IndexedDB:
 * - Subscribe to database changes
 * - Automatically update local IndexedDB cache
 * - Notify React components of data changes
 * - Send notifications to admin/branch managers
 * 
 * Tables monitored:
 * - inventory, transactions, suppliers, purchase_orders, 
 * - goods_received_notes, supplier_payments, stock_adjustments,
 * - customers, expenses, branches, users
 */

import { supabase, isOnline, isSupabaseConfigured } from './supabaseClient'
import {
  putItem as putIndexedDBItem,
  deleteItem as deleteIndexedDBItem,
  getAllItems as getIndexedDBItems,
} from '../utils/indexedDBStorage'
import { loadSession } from '../utils/session'
import { isVerboseEnabled } from '../utils/debug'
import { hasRealtimeAccess } from '../utils/subscriptionUtils'

// Silent log - only logs when verbose mode is enabled
const slog = (...args) => { if (isVerboseEnabled()) console.log(...args) }
const swarn = (...args) => { if (isVerboseEnabled()) console.warn(...args) }

// Tables to subscribe to
const REALTIME_TABLES = [
  'inventory',
  'transactions',
  'suppliers',
  'purchase_orders',
  'goods_received_notes',
  'supplier_payments',
  'stock_adjustments',
  'customers',
  'expenses',
  'branches',
  'users',
]

// Active subscriptions
let subscriptions = {}
let isInitialized = false
let currentSubscribedAdminId = null // Track which admin we're subscribed for

// Listeners for data changes
const changeListeners = new Map()

// Notification listeners for admin/manager alerts
const notificationListeners = new Set()

/**
 * Get current admin ID from session
 */
const getAdminId = () => {
  const session = loadSession()
  if (!session?.user) return null
  return session.user.role === 'admin' ? session.user.id : session.user.createdBy
}

/**
 * Map Supabase table names to IndexedDB store names
 */
const tableToStore = {
  inventory: 'inventory',
  transactions: 'transactions',
  suppliers: 'suppliers',
  purchase_orders: 'purchaseOrders',
  goods_received_notes: 'goodsReceivedNotes',
  supplier_payments: 'supplierPayments',
  stock_adjustments: 'stockAdjustments',
  customers: 'customers',
  expenses: 'expenses',
  branches: 'branches',
  users: 'users',
}

/**
 * Convert Supabase snake_case to camelCase
 */
const snakeToCamel = (obj) => {
  if (Array.isArray(obj)) {
    return obj.map(snakeToCamel)
  }
  if (obj !== null && typeof obj === 'object') {
    return Object.keys(obj).reduce((result, key) => {
      const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())
      result[camelKey] = snakeToCamel(obj[key])
      return result
    }, {})
  }
  return obj
}

/**
 * Fetch cashier name from users table
 */
const fetchCashierName = async (userId, adminId) => {
  if (!userId) return 'Unknown'
  
  try {
    const { data, error } = await supabase
      .from('users')
      .select('name')
      .eq('id', userId)
      .single()
    
    if (error) {
      swarn(`⚠️ Failed to fetch user name for ${userId}:`, error.message)
      return 'Unknown'
    }
    
    return data?.name || 'Unknown'
  } catch (e) {
    return 'Unknown'
  }
}

/**
 * Handle INSERT events
 */
const handleInsert = async (table, payload) => {
  const adminId = getAdminId()
  if (!adminId) return

  const storeName = tableToStore[table]
  if (!storeName) return

  try {
    // Validate payload has new data
    if (!payload || !payload.new) {
      swarn(`⚠️ Real-time INSERT for ${table} has no payload.new - skipping`)
      return
    }
    
    // Validate payload.new has an id BEFORE conversion
    if (!payload.new.id) {
      swarn(`⚠️ Real-time INSERT for ${table} missing id in raw payload - skipping:`, 
        Object.keys(payload.new || {}))
      return
    }
    
    const record = snakeToCamel(payload.new)
    
    // Ensure ID is preserved (in case conversion missed it)
    if (!record.id && payload.new.id) {
      record.id = payload.new.id
    }
    
    // Final validation after conversion
    if (!record || !record.id) {
      swarn(`⚠️ Real-time INSERT for ${table} lost ID during conversion - skipping`)
      return
    }
    
    // Only process records for this admin
    if (record.adminId && record.adminId !== adminId) return

    // Prepare data for IndexedDB with explicit ID preservation
    let dataToStore = {
      ...record,
      id: record.id, // Explicitly preserve ID
      adminId: adminId // Ensure adminId is set
    }
    
    // CRITICAL: For purchase_orders, goods_received_notes, and transactions, items are stored in separate tables
    // and not included in real-time events. We need to either preserve local items or fetch from Supabase.
    if (table === 'purchase_orders' || table === 'goods_received_notes' || table === 'transactions') {
      let hasItems = false
      
      // First: try to preserve existing local items
      try {
        const existingRecords = await getIndexedDBItems(storeName, adminId)
        const existingRecord = existingRecords?.find(r => r.id === record.id)
        if (existingRecord?.items && existingRecord.items.length > 0) {
          slog(`🛡️ Real-time INSERT: Preserving ${existingRecord.items.length} items for ${table}/${record.id}`)
          dataToStore.items = existingRecord.items
          hasItems = true
        }
      } catch (e) {
        // Ignore errors reading existing record
      }
      
      // Second: If no local items, fetch from Supabase (for records from other users)
      // Uses retry with delay since items might be inserted slightly after the parent record
      if (!hasItems) {
        const itemsConfig = {
          transactions: { table: 'transaction_items', fk: 'transaction_id' },
          purchase_orders: { table: 'purchase_order_items', fk: 'purchase_order_id' },
          goods_received_notes: { table: 'goods_received_items', fk: 'grn_id' },
        }
        
        const config = itemsConfig[table]
        if (config) {
          const fetchItemsWithRetry = async (retries = 3, delayMs = 500) => {
            for (let attempt = 1; attempt <= retries; attempt++) {
              try {
                slog(`📥 Real-time INSERT: Fetching items for ${table} ${record.id} (attempt ${attempt}/${retries})...`)
                
                // Define fields to fetch based on item table type
                const itemFieldsMap = {
                  'transaction_items': 'transaction_id,product_id,product_name,quantity,unit_price,cost_price,vat_amount',
                  'purchase_order_items': 'purchase_order_id,product_id,product_name,quantity,cost_price,total',
                  'goods_received_items': 'grn_id,product_id,product_name,quantity_ordered,quantity_received,unit_price'
                }
                const fields = itemFieldsMap[config.table] || '*'
                
                const { data: items, error } = await supabase
                  .from(config.table)
                  .select(fields)
                  .eq(config.fk, record.id)
                
                if (!error && items && items.length > 0) {
                  if (table === 'transactions') {
                    dataToStore.items = items.map(item => ({
                      id: item.product_id || item.id,
                      productId: item.product_id,
                      name: item.product_name,
                      productName: item.product_name,
                      sku: item.sku || '',
                      quantity: item.quantity,
                      price: item.unit_price,
                      unitPrice: item.unit_price,
                      costPrice: item.cost_price || 0,
                      total: item.quantity * item.unit_price
                    }))
                  } else if (table === 'purchase_orders') {
                    dataToStore.items = items.map(item => ({
                      productId: item.product_id,
                      productName: item.product_name,
                      sku: item.sku || '',
                      quantity: item.quantity,
                      unitPrice: item.cost_price || item.unit_price,
                      costPrice: item.cost_price,
                      total: item.total
                    }))
                  } else if (table === 'goods_received_notes') {
                    dataToStore.items = items.map(item => ({
                      productId: item.product_id,
                      productName: item.product_name,
                      sku: item.sku || '',
                      orderedQuantity: item.quantity_ordered || 0,
                      receivedQuantity: item.quantity_received || 0,
                      unitPrice: item.unit_price || 0,
                    }))
                  }
                  slog(`✅ Real-time INSERT: Fetched ${items.length} items for ${table} ${record.id}`)
                  return true
                }
                
                // If no items found and not last attempt, wait and retry
                if (attempt < retries) {
                  slog(`⏳ No items found yet, waiting ${delayMs}ms before retry...`)
                  await new Promise(resolve => setTimeout(resolve, delayMs))
                }
              } catch (e) {
                swarn(`⚠️ Attempt ${attempt} failed to fetch items: ${e?.message}`)
                if (attempt < retries) {
                  await new Promise(resolve => setTimeout(resolve, delayMs))
                }
              }
            }
            return false
          }
          
          await fetchItemsWithRetry()
        }
      }
      
      // Map Supabase fields to app format for transactions
      if (table === 'transactions') {
        const cashierName = await fetchCashierName(dataToStore.createdBy || dataToStore.userId, adminId)
        dataToStore = {
          ...dataToStore,
          total: dataToStore.totalAmount || dataToStore.total || 0,
          userId: dataToStore.createdBy || dataToStore.userId,
          cashierId: dataToStore.createdBy || dataToStore.cashierId,
          cashReceived: dataToStore.amountPaid || dataToStore.cashReceived,
          timestamp: dataToStore.createdAt || dataToStore.timestamp,
          cashier: cashierName,
          cashierName: cashierName,
        }
      }
    }

    await putIndexedDBItem(storeName, adminId, dataToStore)
    slog(`✅ Real-time INSERT: ${table}/${record.id}`)
    
    // Notify listeners - pass data with items preserved
    notifyListeners(table, 'INSERT', dataToStore)
  } catch (error) {
    // Don't crash on individual event errors - just log and continue
    swarn(`⚠️ Error handling INSERT for ${table} (non-fatal):`, error?.message || error)
  }
}

/**
 * Handle UPDATE events
 */
const handleUpdate = async (table, payload) => {
  console.log(`🔥 Real-time UPDATE received for ${table}:`, payload?.new?.id)
  const adminId = getAdminId()
  if (!adminId) return

  const storeName = tableToStore[table]
  if (!storeName) return

  try {
    // Validate payload has new data
    if (!payload || !payload.new) {
      swarn(`⚠️ Real-time UPDATE for ${table} has no payload.new - skipping`)
      return
    }
    
    // Validate payload.new has an id BEFORE conversion
    if (!payload.new.id) {
      swarn(`⚠️ Real-time UPDATE for ${table} missing id in raw payload - skipping`)
      return
    }
    
    const record = snakeToCamel(payload.new)
    
    // Ensure ID is preserved (in case conversion missed it)
    if (!record.id && payload.new.id) {
      record.id = payload.new.id
    }
    
    // Final validation after conversion
    if (!record || !record.id) {
      swarn(`⚠️ Real-time UPDATE for ${table} lost ID - skipping`)
      return
    }
    
    // Only process records for this admin
    if (record.adminId && record.adminId !== adminId) return

    // Prepare data for IndexedDB with explicit ID preservation
    let dataToStore = {
      ...record,
      id: record.id, // Explicitly preserve ID
      adminId: adminId // Ensure adminId is set
    }
    
    // ✅ FIX: Fetch items from normalized tables for purchase_orders, goods_received_notes, and transactions
    if (table === 'purchase_orders' || table === 'goods_received_notes' || table === 'transactions') {
      try {
        // Fetch items from the normalized items table
        const itemsTableMap = {
          purchase_orders: { table: 'purchase_order_items', fk: 'purchase_order_id' },
          transactions: { table: 'transaction_items', fk: 'transaction_id' },
          goods_received_notes: { table: 'goods_received_items', fk: 'grn_id' },
        }
        const config = itemsTableMap[table]
        
        slog(`🔄 Fetching items for ${table}/${record.id} from ${config.table}`)
        
        // Define fields to fetch based on item table type
        const itemFieldsMap = {
          'transaction_items': 'transaction_id,product_id,product_name,quantity,unit_price,cost_price,vat_amount',
          'purchase_order_items': 'purchase_order_id,product_id,product_name,quantity,cost_price,total',
          'goods_received_items': 'grn_id,product_id,product_name,quantity_ordered,quantity_received,unit_price'
        }
        const fields = itemFieldsMap[config.table] || '*'
        
        const { data: items, error } = await supabase
          .from(config.table)
          .select(fields)
          .eq(config.fk, record.id)
        
        if (!error && items && items.length > 0) {
          // Convert items to camelCase and attach to record
          dataToStore.items = items.map(snakeToCamel).map(item => {
            if (table === 'purchase_orders') {
              return {
                productId: item.productId,
                productName: item.productName,
                sku: item.sku || '',
                quantity: item.quantity,
                unitPrice: item.costPrice || item.unitPrice,
                costPrice: item.costPrice,
                total: item.total
              }
            } else if (table === 'goods_received_notes') {
              return {
                productId: item.productId,
                productName: item.productName,
                sku: item.sku || '',
                orderedQuantity: item.quantityOrdered || 0,
                receivedQuantity: item.quantityReceived || 0,
                unitPrice: item.unitPrice || 0,
              }
            } else {
              return {
                productId: item.productId,
                productName: item.productName,
                quantity: item.quantity,
                price: item.unitPrice || item.price,
                costPrice: item.costPrice,
                total: item.total
              }
            }
          })
          slog(`✅ Fetched ${items.length} items for ${table}/${record.id}`)
        } else {
          // No items in Supabase, try to preserve local items
          const existingRecords = await getIndexedDBItems(storeName, adminId)
          const existingRecord = existingRecords?.find(r => r.id === record.id)
          if (existingRecord?.items && existingRecord.items.length > 0) {
            slog(`🛡️ No items in Supabase, preserving ${existingRecord.items.length} local items for ${table}/${record.id}`)
            dataToStore.items = existingRecord.items
          } else {
            dataToStore.items = []
          }
        }
      } catch (e) {
        swarn(`⚠️ Error fetching items for ${table}/${record.id}:`, e?.message)
        // Fallback to preserving local items
        try {
          const existingRecords = await getIndexedDBItems(storeName, adminId)
          const existingRecord = existingRecords?.find(r => r.id === record.id)
          if (existingRecord?.items) {
            dataToStore.items = existingRecord.items
          }
        } catch (fallbackError) {
          // Ignore fallback errors
        }
      }
      
      // Map Supabase fields to app format for transactions
      if (table === 'transactions') {
        const cashierName = await fetchCashierName(dataToStore.createdBy || dataToStore.userId, adminId)
        dataToStore = {
          ...dataToStore,
          total: dataToStore.totalAmount || dataToStore.total || 0,
          userId: dataToStore.createdBy || dataToStore.userId,
          cashierId: dataToStore.createdBy || dataToStore.cashierId,
          cashReceived: dataToStore.amountPaid || dataToStore.cashReceived,
          timestamp: dataToStore.createdAt || dataToStore.timestamp,
          cashier: cashierName,
          cashierName: cashierName,
        }
      }
    }
    
    // Final safety check before storing
    if (!dataToStore.id) {
      console.error(`❌ Data to store has no ID for ${table}:`, dataToStore)
      return
    }

    await putIndexedDBItem(storeName, adminId, dataToStore)
    console.log(`✅ Real-time UPDATE saved to IndexedDB: ${table}/${record.id}`)
    
    // Notify listeners - pass data with items fetched
    notifyListeners(table, 'UPDATE', dataToStore)
  } catch (error) {
    // Don't crash on individual event errors - just log and continue
    swarn(`⚠️ Error handling UPDATE for ${table} (non-fatal):`, error?.message || error)
  }
}

/**
 * Handle DELETE events
 */
const handleDelete = async (table, payload) => {
  const adminId = getAdminId()
  if (!adminId) return

  const storeName = tableToStore[table]
  if (!storeName) return

  try {
    const record = payload.old
    // Only process records for this admin
    if (record.admin_id && record.admin_id !== adminId) return

    await deleteIndexedDBItem(storeName, record.id, adminId)
    slog(`✅ Real-time DELETE: ${table}/${record.id}`)
    
    // Notify listeners
    notifyListeners(table, 'DELETE', { id: record.id })
  } catch (error) {
    console.error(`Error handling DELETE for ${table}:`, error)
  }
}

/**
 * Generate notification message for admin/managers based on event
 */
const generateNotificationMessage = (table, eventType, data) => {
  const session = loadSession()
  const currentUserId = session?.user?.id
  
  // Don't notify for own actions (same user)
  if (data?.createdBy === currentUserId || data?.userId === currentUserId) {
    return null
  }
  
  switch (table) {
    case 'transactions':
      if (eventType === 'INSERT') {
        const amount = data?.total || data?.totalAmount || 0
        const cashier = data?.cashier || data?.cashierName || 'A cashier'
        return {
          type: 'transaction',
          title: '💰 New Transaction',
          message: `${cashier} completed a sale of KES ${amount.toLocaleString()}`,
          data,
          priority: 'normal'
        }
      }
      break
    case 'purchase_orders':
      if (eventType === 'INSERT') {
        return {
          type: 'purchase_order',
          title: '📦 New Purchase Order',
          message: `PO #${data?.poNumber || data?.id?.substring(0, 8)} created`,
          data,
          priority: 'normal'
        }
      } else if (eventType === 'UPDATE' && data?.status === 'cancelled') {
        return {
          type: 'purchase_order_cancelled',
          title: '❌ PO Cancelled',
          message: `PO #${data?.poNumber || data?.id?.substring(0, 8)} was cancelled`,
          data,
          priority: 'high'
        }
      } else if (eventType === 'UPDATE' && data?.status === 'received') {
        return {
          type: 'purchase_order_received',
          title: '✅ PO Received',
          message: `PO #${data?.poNumber || data?.id?.substring(0, 8)} marked as received`,
          data,
          priority: 'normal'
        }
      }
      break
    case 'inventory':
      if (eventType === 'UPDATE') {
        // Only notify for significant changes (quantity updates)
        return {
          type: 'inventory_update',
          title: '📊 Inventory Updated',
          message: `${data?.name || 'Item'} stock updated`,
          data,
          priority: 'low'
        }
      }
      break
    case 'stock_adjustments':
      if (eventType === 'INSERT') {
        return {
          type: 'stock_adjustment',
          title: '⚖️ Stock Adjustment',
          message: `Stock adjusted: ${data?.reason || 'Manual adjustment'}`,
          data,
          priority: 'normal'
        }
      }
      break
    default:
      return null
  }
  return null
}

/**
 * Notify all listeners of a data change
 */
const notifyListeners = (table, eventType, data) => {
  // Always log real-time events for debugging (not silent)
  console.log(`📡 Real-time ${eventType} on ${table}:`, data?.id?.substring(0, 8) || 'unknown')
  
  const tableListeners = changeListeners.get(table) || []
  tableListeners.forEach(listener => {
    try {
      listener({ table, eventType, data, timestamp: Date.now() })
    } catch (error) {
      console.error('Error in change listener:', error)
    }
  })
  
  // Also notify wildcard listeners
  const wildcardListeners = changeListeners.get('*') || []
  wildcardListeners.forEach(listener => {
    try {
      listener({ table, eventType, data, timestamp: Date.now() })
    } catch (error) {
      console.error('Error in wildcard listener:', error)
    }
  })
  
  // Send notification to admin/managers for important events
  const notification = generateNotificationMessage(table, eventType, data)
  if (notification) {
    notificationListeners.forEach(listener => {
      try {
        listener(notification)
      } catch (error) {
        console.error('Error in notification listener:', error)
      }
    })
    
    // Dispatch notification event for global handling
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('realtimeNotification', {
        detail: notification
      }))
    }
  }
  
  // Dispatch custom event for components to listen to real-time changes
  // Mark source as 'realtime' so components can distinguish from background cache updates
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('storageRefresh', { 
      detail: { storeName: table, eventType, data, timestamp: Date.now(), source: 'realtime' } 
    }))
  }
}

/**
 * Subscribe to a table for real-time updates
 */
const subscribeToTable = (table) => {
  if (!isSupabaseConfigured()) return null
  
  const adminId = getAdminId()
  if (!adminId) return null

  try {
    // Create channel for this table
    const channel = supabase
      .channel(`realtime-${table}-${adminId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: table,
          filter: `admin_id=eq.${adminId}`,
        },
        (payload) => handleInsert(table, payload)
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: table,
          filter: `admin_id=eq.${adminId}`,
        },
        (payload) => handleUpdate(table, payload)
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: table,
          filter: `admin_id=eq.${adminId}`,
        },
        (payload) => handleDelete(table, payload)
      )
      .subscribe((status) => {
        console.log(`📡 Real-time ${table}: ${status}`)
        if (status === 'SUBSCRIBED') {
          console.log(`✅ Successfully subscribed to ${table} changes`)
        }
      })

    return channel
  } catch (error) {
    console.error(`Error subscribing to ${table}:`, error)
    return null
  }
}

/**
 * Initialize real-time subscriptions for all tables
 * Will automatically reinitialize if admin ID changes (different user logs in)
 * Only initializes if user has realtime access subscription
 */
export const initializeRealtimeSync = (forceReinit = false) => {
  const adminId = getAdminId()
  
  // Check subscription access
  const session = loadSession()
  const user = session?.user
  
  if (!hasRealtimeAccess(user)) {
    console.log('📴 Real-time sync disabled: User does not have realtime access subscription')
    console.log('� User subscription check:', {
      hasUser: !!user,
      userId: user?.id,
      email: user?.email,
      has_realtime_access: user?.has_realtime_access,
      subscription_tier: user?.subscription_tier,
    })
    console.log('💡 Using IndexedDB-only mode (offline-first)')
    return
  }
  
  console.log('✅ Premium user detected - initializing real-time sync', {
    email: user?.email,
    tier: user?.subscription_tier,
  })
  
  // Check if we need to reinitialize due to admin change
  if (isInitialized && currentSubscribedAdminId && currentSubscribedAdminId !== adminId) {
    console.log('🔄 Admin changed, reinitializing real-time subscriptions...')
    stopRealtimeSync()
  }
  
  if (isInitialized && !forceReinit) {
    slog('⚠️ Real-time sync already initialized')
    return
  }

  if (!isOnline() || !isSupabaseConfigured()) {
    slog('📴 Cannot initialize real-time: offline or not configured')
    return
  }

  if (!adminId) {
    console.warn('⚠️ Cannot initialize real-time: no admin ID')
    return
  }

  console.log('🚀 Initializing Supabase real-time sync for admin:', adminId.substring(0, 8))
  console.log('✅ Subscription status: Realtime access enabled')

  // Subscribe to all tables
  REALTIME_TABLES.forEach(table => {
    const channel = subscribeToTable(table)
    if (channel) {
      subscriptions[table] = channel
    }
  })

  currentSubscribedAdminId = adminId
  isInitialized = true
  console.log('✅ Real-time sync initialized')
}

/**
 * Stop all real-time subscriptions
 */
export const stopRealtimeSync = () => {
  console.log('🛑 Stopping real-time sync...')

  Object.entries(subscriptions).forEach(([table, channel]) => {
    try {
      supabase.removeChannel(channel)
      slog(`Unsubscribed from ${table}`)
    } catch (error) {
      console.error(`Error unsubscribing from ${table}:`, error)
    }
  })

  subscriptions = {}
  isInitialized = false
  currentSubscribedAdminId = null
  console.log('✅ Real-time sync stopped')
}

/**
 * Add a listener for data changes
 * @param {string} table - Table name to listen to, or '*' for all tables
 * @param {function} callback - Function called with change data
 * @returns {function} Unsubscribe function
 */
export const addChangeListener = (table, callback) => {
  if (!changeListeners.has(table)) {
    changeListeners.set(table, [])
  }
  changeListeners.get(table).push(callback)

  // Return unsubscribe function
  return () => {
    const listeners = changeListeners.get(table)
    if (listeners) {
      const index = listeners.indexOf(callback)
      if (index > -1) {
        listeners.splice(index, 1)
      }
    }
  }
}

/**
 * Add a listener for admin/manager notifications
 * @param {function} callback - Function called with notification data
 * @returns {function} Unsubscribe function
 */
export const addNotificationListener = (callback) => {
  notificationListeners.add(callback)
  return () => notificationListeners.delete(callback)
}

/**
 * Check if real-time sync is active
 */
export const isRealtimeSyncActive = () => isInitialized

/**
 * Get subscription status
 */
export const getRealtimeStatus = () => ({
  isInitialized,
  subscribedTables: Object.keys(subscriptions),
  currentAdminId: currentSubscribedAdminId,
  isOnline: isOnline(),
  isConfigured: isSupabaseConfigured(),
})

/**
 * Ensure real-time is synced for current user (call on user change)
 */
export const ensureRealtimeForUser = () => {
  const adminId = getAdminId()
  if (!adminId) return
  
  if (currentSubscribedAdminId !== adminId) {
    console.log('🔄 User changed, reinitializing real-time...')
    initializeRealtimeSync(true)
  }
}

// Auto-reinitialize on connection restore
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    console.log('🌐 Connection restored - reinitializing real-time sync')
    // Small delay to ensure connection is stable
    setTimeout(() => {
      if (!isInitialized) {
        initializeRealtimeSync()
      }
    }, 1000)
  })

  window.addEventListener('offline', () => {
    console.log('📴 Connection lost - real-time sync paused')
  })
}

export default {
  initializeRealtimeSync,
  stopRealtimeSync,
  addChangeListener,
  addNotificationListener,
  isRealtimeSyncActive,
  getRealtimeStatus,
  ensureRealtimeForUser,
}
