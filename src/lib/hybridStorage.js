/**
 * Hybrid Storage Manager
 * 
 * Intelligently routes data operations between:
 * - Supabase (online, cloud database)
 * - IndexedDB (offline, local cache)
 * 
 * Features:
 * - Automatic online/offline detection
 * - Transparent failover
 * - Conflict resolution
 * - Background sync queue
 */

import { supabase, isSupabaseConfigured, isOnline } from './supabaseClient'
import {
  getAllItems as getIndexedDBItems,
  putItem as putIndexedDBItem,
  putBatch as putIndexedDBBatch,
  isIndexedDBAvailable,
} from '../utils/indexedDBStorage'
import { loadSession } from '../utils/session'
import { isVerboseEnabled } from '../utils/debug'
import { invalidateCache as invalidateStorageCache } from '../utils/storage'

// Silent log - only logs when verbose mode is enabled
// FIX: Was calling itself recursively, now correctly calls console.log/warn
const slog = (...args) => { if (isVerboseEnabled()) console.log(...args) }
const swarn = (...args) => { if (isVerboseEnabled()) console.warn(...args) }

// Helper to get current user from session
const getCurrentUser = () => {
  const session = loadSession()
  return session?.user || null
}

// Storage mode enum
export const StorageMode = {
  HYBRID: 'hybrid', // Try Supabase first, fallback to IndexedDB
  SUPABASE_ONLY: 'supabase',  //// Online only
  INDEXEDDB_ONLY: 'indexeddb', // Offline only
}

// Current storage mode (can be changed at runtime)
let currentMode = StorageMode.HYBRID

/**
 * Set storage mode
 */
export const setStorageMode = (mode) => {
  if (Object.values(StorageMode).includes(mode)) {
    currentMode = mode
    slog(`🔀 Storage mode set to: ${mode}`)
  }
}

/**
 * Get storage mode
 */
export const getStorageMode = () => currentMode

/**
 * Determine which storage to use based on current conditions
 */
const determineStorage = () => {
  // If mode is forced, respect it
  if (currentMode === StorageMode.SUPABASE_ONLY) {
    return isOnline() && isSupabaseConfigured() ? 'supabase' : null
  }
  
  if (currentMode === StorageMode.INDEXEDDB_ONLY) {
    return isIndexedDBAvailable() ? 'indexeddb' : null
  }
  
  // CRITICAL: Check if user has realtime access (Premium tier)
  // Standard tier users should NEVER sync to Supabase
  let hasRealtimeAccess = false
  try {
    const session = loadSession?.() || JSON.parse(localStorage.getItem('pos-user-session') || '{}')
    hasRealtimeAccess = session?.user?.has_realtime_access === true
    
    // DEBUG: Log session details (verbose mode only)
    if (!hasRealtimeAccess) {
      slog('🔍 determineStorage: No realtime access', {
        hasSession: !!session,
        hasUser: !!session?.user,
        user_has_realtime_access: session?.user?.has_realtime_access,
        user_subscription_tier: session?.user?.subscription_tier,
        userEmail: session?.user?.email,
        userId: session?.user?.id,
        fullUser: session?.user
      })
    } else {
      slog('✅ determineStorage: Premium user with realtime access', {
        tier: session?.user?.subscription_tier,
        email: session?.user?.email
      })
    }
  } catch (e) {
    // If session can't be loaded, assume no realtime access
    console.error('❌ determineStorage: Error loading session:', e)
    hasRealtimeAccess = false
  }
  
  // Hybrid mode: decide based on conditions
  const online = isOnline()
  const configured = isSupabaseConfigured()
  const canUseSupabase = online && configured && hasRealtimeAccess // ✅ Added subscription check
  const canUseIndexedDB = isIndexedDBAvailable()
  
  // DEBUG: Log storage decision
  slog('🔍 Storage Decision:', {
    mode: currentMode,
    online,
    configured,
    hasRealtimeAccess, // ✅ Added to debug output
    canUseSupabase,
    canUseIndexedDB,
    willUse: canUseSupabase ? 'supabase' : (canUseIndexedDB ? 'indexeddb' : 'none')
  })
  
  if (canUseSupabase) {
    return 'supabase' // Prefer cloud when available AND subscribed
  } else if (canUseIndexedDB) {
    return 'indexeddb' // Fallback to local (or if no subscription)
  }
  
  return null // No storage available
}

/**
 * Get admin ID from current user
 */
const getAdminId = () => {
  try {
    const currentUser = getCurrentUser()
    if (!currentUser) return null
    
    // If user is admin, return their own ID
    // If user is cashier/manager, return their createdBy (admin's ID)
    return currentUser.role === 'admin' ? currentUser.id : currentUser.createdBy
  } catch (error) {
    console.error('Error getting admin ID:', error)
    return null
  }
}

/**
 * Map IndexedDB store names to Supabase table names
 */
const STORE_TO_TABLE_MAP = {
  inventory: 'inventory',
  transactions: 'transactions',
  purchaseOrders: 'purchase_orders',
  suppliers: 'suppliers',
  customers: 'customers',
  expenses: 'expenses',
  goodsReceivedNotes: 'goods_received_notes',
  supplierPayments: 'supplier_payments',
  stockAdjustments: 'stock_adjustments',
  settings: 'settings',
}

/**
 * Define core fields for each table (safe fields that exist in Supabase)
 */
// TABLE_CORE_FIELDS: Maps to EXACT Supabase column names (snake_case)
// These are the ONLY fields that will be sent to Supabase (plus id, admin_id, created_at, updated_at)
// NOTE: Verify against actual Supabase schema - some fields are NOT NULL!
const TABLE_CORE_FIELDS = {
  suppliers: ['name', 'contact_person', 'phone', 'email', 'address', 'payment_terms', 'credit_limit', 'current_balance', 'branch_id'],
  customers: ['name', 'phone', 'email', 'address', 'credit_limit', 'current_balance', 'branch_id', 'loan_amount', 'loan_date', 'loan_due_date', 'balance', 'created_by'],
  purchase_orders: ['po_number', 'supplier_id', 'order_date', 'expected_delivery_date', 'received_date', 'status', 'total_amount', 'tax_amount', 'notes', 'branch_id'],
  inventory: ['name', 'sku', 'category', 'quantity', 'reorder_level', 'cost_price', 'selling_price', 'vat_rate', 'unit', 'barcode', 'description', 'image_url', 'branch_id'],
  expenses: ['category', 'amount', 'description', 'expense_date', 'receipt_url', 'receipt_number', 'vendor_name', 'branch_id', 'payment_category', 'recorded_by', 'payment_reference', 'payment_method'],
  goods_received_notes: ['grn_number', 'purchase_order_id', 'supplier_id', 'received_date', 'notes', 'invoice_number', 'branch_id'],
  supplier_payments: ['supplier_id', 'amount', 'payment_date', 'payment_method', 'reference_number', 'notes', 'branch_id', 'recorded_by'],
  stock_adjustments: ['product_id', 'product_name', 'product_sku', 'adjustment_type', 'quantity', 'previous_stock', 'new_stock', 'notes', 'adjusted_by', 'timestamp', 'branch_id'],
  transactions: ['transaction_type', 'total_amount', 'payment_method', 'customer_id', 'reference_number', 'notes', 'discount_amount', 'tax_amount', 'amount_paid', 'change_given', 'business_day_date', 'cashier_session_id', 'branch_id', 'split_payment', 'payment_status', 'paid_amount', 'created_by'],
  users: ['email', 'password_hash', 'role', 'name', 'phone', 'branch_id', 'is_active', 'created_by'],
  branches: ['name', 'code', 'address', 'phone', 'email', 'is_active'],
  cashier_sessions: ['user_id', 'branch_id', 'start_time', 'end_time', 'opening_cash', 'closing_cash', 'expected_cash', 'cash_difference', 'notes', 'is_active'],
}

// Core fields for item tables (join tables that link to parent records)
const ITEM_FIELDS = {
  purchase_order_items: ['purchase_order_id', 'product_id', 'product_name', 'sku', 'quantity', 'cost_price', 'total'],
  goods_received_items: ['grn_id', 'product_id', 'product_name', 'quantity_ordered', 'quantity_received', 'unit_price'],
  transaction_items: ['transaction_id', 'product_id', 'product_name', 'sku', 'quantity', 'unit_price', 'cost_price', 'vat_amount'],
}

/**
 * Fetch PO items from purchase_order_items table and merge into POs
 * This is needed because PO items are normalized into a separate table in Supabase
 * Falls back to local IndexedDB items if Supabase items table is empty
 */
const fetchPOItemsFromSupabase = async (purchaseOrders, adminId) => {
  if (!purchaseOrders || purchaseOrders.length === 0) return purchaseOrders
  
  try {
    // ✅ FIX: Filter out invalid IDs to prevent 400 errors from Supabase
    const poIds = purchaseOrders
      .map(po => po.id)
      .filter(id => isValidUUID(id))
    
    if (poIds.length === 0) {
      slog('⚠️ No valid PO IDs to fetch items for')
      return purchaseOrders
    }
    
    const { data: itemsData, error } = await supabase
      .from('purchase_order_items')
      .select(ITEM_FIELDS.purchase_order_items.join(','))
      .in('purchase_order_id', poIds)
    
    if (error) {
      swarn('⚠️ Failed to fetch PO items:', error.message)
      return purchaseOrders // Return POs without items rather than failing
    }
    
    // Convert items to camelCase and group by PO
    const itemsByPO = {}
    if (itemsData && itemsData.length > 0) {
      itemsData.forEach(item => {
        const camelItem = snakeToCamel(item)
        const poId = camelItem.purchaseOrderId
        if (!itemsByPO[poId]) itemsByPO[poId] = []
        itemsByPO[poId].push({
          productId: camelItem.productId,
          productName: camelItem.productName,
          sku: camelItem.sku || '',
          quantity: camelItem.quantity,
          unitPrice: camelItem.costPrice || camelItem.unitPrice,
          costPrice: camelItem.costPrice,
          total: camelItem.total
        })
      })
      
      // FIX: Deduplicate items by productId within each PO
      // Race conditions in delete-then-insert can cause duplicate items
      for (const poId of Object.keys(itemsByPO)) {
        const items = itemsByPO[poId]
        const seen = new Map()
        itemsByPO[poId] = items.filter(item => {
          const key = item.productId || item.productName
          if (seen.has(key)) return false
          seen.set(key, true)
          return true
        })
        if (items.length !== itemsByPO[poId].length) {
          swarn(`⚠️ Deduplicated PO ${poId}: ${items.length} → ${itemsByPO[poId].length} items`)
        }
      }
    }
    
    // If Supabase items table is empty, try to get items from local IndexedDB
    // This handles the case where POs existed before the items table was created
    let localItemsByPO = {}
    if (Object.keys(itemsByPO).length === 0 && isIndexedDBAvailable()) {
      slog('📦 No PO items in Supabase, checking local IndexedDB...')
      const localPOs = await getIndexedDBItems('purchaseOrders', adminId)
      if (localPOs && localPOs.length > 0) {
        localPOs.forEach(po => {
          if (po.items && po.items.length > 0) {
            localItemsByPO[po.id] = po.items
          }
        })
        slog(`📦 Found local items for ${Object.keys(localItemsByPO).length} POs`)
      }
    }
    
    // Merge items into POs - prefer Supabase items, fallback to local
    return purchaseOrders.map(po => ({
      ...po,
      items: itemsByPO[po.id] || localItemsByPO[po.id] || po.items || []
    }))
  } catch (err) {
    console.error('Error fetching PO items:', err)
    return purchaseOrders
  }
}

/**
 * Fetch GRN items from goods_received_items table and merge into GRNs
 * This is needed because GRN items are normalized into a separate table in Supabase
 * Falls back to local IndexedDB items if Supabase items table is empty
 */
const fetchGRNItemsFromSupabase = async (grns, adminId) => {
  if (!grns || grns.length === 0) return grns
  
  try {
    // ✅ FIX: Filter out invalid IDs to prevent 400 errors from Supabase
    const grnIds = grns
      .map(grn => grn.id)
      .filter(id => isValidUUID(id))
    
    if (grnIds.length === 0) {
      slog('⚠️ No valid GRN IDs to fetch items for')
      return grns
    }
    
    const { data: itemsData, error } = await supabase
      .from('goods_received_items')
      .select(ITEM_FIELDS.goods_received_items.join(','))
      .in('grn_id', grnIds)
    
    if (error) {
      swarn('⚠️ Failed to fetch GRN items:', error.message)
      return grns // Return GRNs without items rather than failing
    }
    
    // Convert items to camelCase and group by GRN
    const itemsByGRN = {}
    if (itemsData && itemsData.length > 0) {
      itemsData.forEach(item => {
        const camelItem = snakeToCamel(item)
        const grnId = camelItem.grnId
        if (!itemsByGRN[grnId]) itemsByGRN[grnId] = []
        itemsByGRN[grnId].push({
          productId: camelItem.productId,
          productName: camelItem.productName,
          sku: camelItem.sku || '',
          orderedQuantity: camelItem.quantityOrdered || 0,
          receivedQuantity: camelItem.quantityReceived || 0,
          unitPrice: camelItem.unitPrice || 0,
        })
      })
      
      // FIX: Deduplicate items by productId within each GRN
      for (const grnId of Object.keys(itemsByGRN)) {
        const items = itemsByGRN[grnId]
        const seen = new Map()
        itemsByGRN[grnId] = items.filter(item => {
          const key = item.productId || item.productName
          if (seen.has(key)) return false
          seen.set(key, true)
          return true
        })
        if (items.length !== itemsByGRN[grnId].length) {
          swarn(`⚠️ Deduplicated GRN ${grnId}: ${items.length} → ${itemsByGRN[grnId].length} items`)
        }
      }
    }
    
    // If Supabase items table is empty, try to get items from local IndexedDB
    let localItemsByGRN = {}
    if (Object.keys(itemsByGRN).length === 0 && isIndexedDBAvailable()) {
      slog('📦 No GRN items in Supabase, checking local IndexedDB...')
      const localGRNs = await getIndexedDBItems('goodsReceivedNotes', adminId)
      if (localGRNs && localGRNs.length > 0) {
        localGRNs.forEach(grn => {
          if (grn.items && grn.items.length > 0) {
            localItemsByGRN[grn.id] = grn.items
          }
        })
        slog(`📦 Found local items for ${Object.keys(localItemsByGRN).length} GRNs`)
      }
    }
    
    // Merge items into GRNs - prefer Supabase items, fallback to local
    return grns.map(grn => ({
      ...grn,
      items: itemsByGRN[grn.id] || localItemsByGRN[grn.id] || grn.items || []
    }))
  } catch (err) {
    console.error('Error fetching GRN items:', err)
    return grns
  }
}

/**
 * Enrich transactions with cashier names from users table
 */
const enrichTransactionsWithCashierNames = async (transactions, adminId) => {
  if (!transactions || transactions.length === 0) {
    slog('👤 Skipping cashier name enrichment - no transactions')
    return transactions
  }
  
  try {
    slog(`👤 Fetching user names for ${transactions.length} transactions (adminId: ${adminId?.substring(0,8)}...)`)
    
    // Get all users: the admin themselves + users they created
    const { data: users, error: usersError } = await supabase
      .from('users')
      .select('id, name')
      .or(`id.eq.${adminId},created_by.eq.${adminId}`)
    
    if (usersError) {
      swarn('⚠️ Failed to fetch user names:', usersError.message, usersError)
      return transactions
    }
    
    if (!users || users.length === 0) {
      swarn('⚠️ No users found for admin:', adminId)
      return transactions
    }
    
    const userMap = {}
    users.forEach(u => { userMap[u.id] = u.name })
    slog(`👤 Found ${users.length} users:`, Object.values(userMap).join(', '))
    
    const enriched = transactions.map(txn => {
      const userId = txn.createdBy || txn.userId || txn.cashierId
      const cashierName = userMap[userId] || 'Unknown'
      return {
        ...txn,
        cashier: cashierName,
        cashierName: cashierName
      }
    })
    
    slog(`✅ Enriched ${enriched.length} transactions with cashier names`)
    return enriched
  } catch (e) {
    console.error('❌ Error enriching transactions with cashier names:', e)
    return transactions
  }
}

/**
 * Fetch transaction items from transaction_items table and merge into transactions
 * Falls back to local IndexedDB items if Supabase items table is empty
 */
const fetchTransactionItemsFromSupabase = async (transactions, adminId) => {
  if (!transactions || transactions.length === 0) return transactions
  
  try {
    // ✅ FIX: Filter out invalid timestamp-based IDs to prevent 400 errors from Supabase
    const txnIds = transactions
      .map(txn => txn.id)
      .filter(id => isValidUUID(id)) // Only fetch items for valid UUID transactions
    
    if (txnIds.length === 0) {
      slog('⚠️ No valid transaction IDs to fetch items for')
      return transactions
    }
    
    slog(`📦 Fetching items for ${txnIds.length} transactions from Supabase...`)
    
    // EGRESS OPTIMIZATION: Batch large queries to avoid hitting PostgREST URL limits
    // Split into chunks of 100 IDs to stay under URL length constraints
    const BATCH_SIZE = 100
    let itemsData = []
    
    for (let i = 0; i < txnIds.length; i += BATCH_SIZE) {
      const batch = txnIds.slice(i, i + BATCH_SIZE)
      const { data: batchData, error: batchError } = await supabase
        .from('transaction_items')
        .select(ITEM_FIELDS.transaction_items.join(','))
        .in('transaction_id', batch)
      
      if (batchError) {
        swarn(`⚠️ Failed to fetch transaction items batch ${i / BATCH_SIZE + 1}:`, batchError.message)
        continue // Skip failed batch, continue with others
      }
      
      if (batchData && batchData.length > 0) {
        itemsData.push(...batchData)
      }
    }
    
    slog(`📦 Supabase returned ${itemsData?.length || 0} transaction items`)
    
    // Convert items to camelCase and group by transaction
    const itemsByTxn = {}
    if (itemsData && itemsData.length > 0) {
      itemsData.forEach(item => {
        const camelItem = snakeToCamel(item)
        const txnId = camelItem.transactionId
        if (!itemsByTxn[txnId]) itemsByTxn[txnId] = []
        // Include BOTH 'name' and 'productName' for compatibility
        // ReportsPage uses 'name', other views use 'productName'
        // Fallback to product ID or SKU if name is missing from DB
        const productName = camelItem.productName || 
                            (camelItem.sku ? `SKU: ${camelItem.sku}` : null) ||
                            (camelItem.productId ? `Product ${camelItem.productId.substring(0, 8)}` : 'Unknown Product')
        itemsByTxn[txnId].push({
          id: camelItem.productId,
          productId: camelItem.productId,
          name: productName,
          productName: productName,
          sku: camelItem.sku,
          quantity: camelItem.quantity,
          price: camelItem.unitPrice || camelItem.price,
          unitPrice: camelItem.unitPrice || camelItem.price,
          costPrice: camelItem.costPrice,
          total: camelItem.total,
          itemTotal: camelItem.total
        })
      })
      slog(`📦 Grouped items for ${Object.keys(itemsByTxn).length} transactions`)
    }
    
    // If Supabase items table is empty, try to get items from local IndexedDB
    let localItemsByTxn = {}
    if (Object.keys(itemsByTxn).length === 0 && isIndexedDBAvailable()) {
      slog('📦 No transaction items in Supabase, checking local IndexedDB...')
      const localTxns = await getIndexedDBItems('transactions', adminId)
      if (localTxns && localTxns.length > 0) {
        localTxns.forEach(txn => {
          if (txn.items && txn.items.length > 0) {
            localItemsByTxn[txn.id] = txn.items
          }
        })
        slog(`📦 Found local items for ${Object.keys(localItemsByTxn).length} transactions`)
      }
    }
    
    // Merge items into transactions - prefer Supabase items, fallback to local
    // CRITICAL: Preserve original local timestamp - don't let Supabase createdAt override it
    const result = transactions.map(txn => ({
      ...txn,
      // Map Supabase fields to app format
      total: txn.totalAmount || txn.total || 0,
      userId: txn.createdBy || txn.userId,
      cashierId: txn.createdBy || txn.cashierId,
      cashReceived: txn.amountPaid || txn.cashReceived,
      changeGiven: txn.changeGiven || 0,
      // PRIORITY: Use local timestamp first, then createdAt from Supabase
      // This ensures locally-created transactions show correct "time ago"
      timestamp: txn.timestamp || txn.createdAt,
      branchId: txn.branchId,
      customerId: txn.customerId,
      customerName: txn.customerName,
      paymentMethod: txn.paymentMethod,
      items: itemsByTxn[txn.id] || localItemsByTxn[txn.id] || txn.items || []
    }))
    
    slog(`✅ Transaction items populated:`, result.map(txn => `${txn.id}: ${txn.items?.length || 0} items`))
    return result
  } catch (err) {
    console.error('Error fetching transaction items:', err)
    return transactions
  }
}

/**
 * READ: Get all items from a store/table
 */
export const hybridReadAll = async (storeName) => {
  const storage = determineStorage()
  const adminId = getAdminId()
  
  // If no adminId, return empty array (user not logged in)
  if (!adminId) {
    swarn(`hybridReadAll: No adminId available for ${storeName}`)
    return []
  }
  
  try {
    // FAST PATH: Always try IndexedDB first for instant response
    if (isIndexedDBAvailable() && adminId) {
      let cachedData = await getIndexedDBItems(storeName, adminId)
      if (cachedData && cachedData.length > 0) {
        // Filter out soft-deleted items from IndexedDB cache
        const beforeFilter = cachedData.length
        cachedData = cachedData.filter(item => !item.deletedAt && !item.deleted_at)
        if (cachedData.length < beforeFilter) {
          slog(`🗑️ ${storeName}: Filtered out ${beforeFilter - cachedData.length} soft-deleted items from IndexedDB`)
        }
        slog(`⚡ ${storeName}: Instant load from IndexedDB (${cachedData.length} items)`)
        
        // Enrich transactions with cashier names from users table
        if (storeName === 'transactions') {
          cachedData = await enrichTransactionsWithCashierNames(cachedData, adminId)
        }
        
        // FIX: Always fetch authoritative items from Supabase when online
        // IndexedDB stores PO/GRN metadata well, but items live in normalized tables
        // and can diverge between users. Supabase is the source of truth for items.
        if (storage === 'supabase') {
          const needsItemEnrichment = (storeName === 'purchaseOrders' || storeName === 'goodsReceivedNotes' || storeName === 'transactions')
          if (needsItemEnrichment) {
            slog(`📦 ${storeName}: Fetching authoritative items from Supabase for ${cachedData.length} records...`)
            try {
              if (storeName === 'purchaseOrders') {
                cachedData = await fetchPOItemsFromSupabase(cachedData, adminId)
              } else if (storeName === 'goodsReceivedNotes') {
                cachedData = await fetchGRNItemsFromSupabase(cachedData, adminId)
              } else if (storeName === 'transactions') {
                cachedData = await fetchTransactionItemsFromSupabase(cachedData, adminId)
              }
            } catch (e) {
              swarn(`⚠️ Failed to enrich ${storeName} items, using cached:`, e?.message)
            }
          }
        }
        
        // EGRESS OPTIMIZATION: Only trigger background refresh for high-priority stores
        // Low-change stores (suppliers, customers, branches) rely on real-time updates only
        const needsBackgroundRefresh = ['transactions', 'inventory', 'purchaseOrders', 'goodsReceivedNotes']
        if (storage === 'supabase' && needsBackgroundRefresh.includes(storeName)) {
          refreshFromSupabase(storeName, adminId).catch(err => 
            swarn(`Background refresh failed for ${storeName}:`, err?.message)
          )
        } else if (storage === 'supabase') {
          slog(`⏭️ ${storeName}: Skipping background refresh (low-change store, real-time updates only)`)
        }
        
        return cachedData
      }
    }
    
    // No cached data - must fetch from Supabase
    if (storage === 'supabase') {
      slog(`🌐 ${storeName}: No cache, fetching from Supabase...`)
      const tableName = STORE_TO_TABLE_MAP[storeName] || storeName
      
      // Query Supabase with RLS filtering + admin_id filter for extra safety
      const fields = TABLE_CORE_FIELDS[tableName] ? TABLE_CORE_FIELDS[tableName].join(',') + ',id,admin_id,created_at,updated_at' : '*'
      const { data, error } = await supabase
        .from(tableName)
        .select(fields)
        .eq('admin_id', adminId) // Explicit admin_id filter
        .is('deleted_at', null) // Exclude soft-deleted
        .order('created_at', { ascending: false })
      
      if (error) {
        // Network errors (Failed to fetch) are transient - don't crash, return empty gracefully
        const isNetworkError = error.message?.includes('Failed to fetch') || 
                               error.message?.includes('NetworkError') ||
                               error.message?.includes('network')
        if (isNetworkError) {
          swarn(`⚠️ Network error for ${storeName}: ${error.message} - returning empty`)
          return []
        }
        console.error(`❌ Supabase query error for ${storeName}:`, error.message)
        throw error
      }
      
      // Log item counts - use slog for verbose mode only to reduce console noise
      if (data?.length > 0) {
        slog(`📊 Supabase ${storeName}: Got ${data.length} items for admin ${adminId}`)
      } else {
        slog(`⚠️ Supabase ${storeName}: Returned 0 items for admin ${adminId?.substring(0, 8)}... (check RLS policies or if data exists)`)
      }
      
      // Convert snake_case to camelCase for UI consumption
      let camelCaseData = data ? data.map(item => snakeToCamel(item)) : []
      
      // SPECIAL CASE: Purchase Orders need their items fetched from purchase_order_items table
      if (storeName === 'purchaseOrders' && camelCaseData.length > 0) {
        camelCaseData = await fetchPOItemsFromSupabase(camelCaseData, adminId)
      }
      
      // SPECIAL CASE: Goods Received Notes need their items fetched from goods_received_items table
      if (storeName === 'goodsReceivedNotes' && camelCaseData.length > 0) {
        camelCaseData = await fetchGRNItemsFromSupabase(camelCaseData, adminId)
      }
      
      // SPECIAL CASE: Transactions need their items fetched from transaction_items table
      // AND need cashier names looked up from users table
      if (storeName === 'transactions' && camelCaseData.length > 0) {
        camelCaseData = await fetchTransactionItemsFromSupabase(camelCaseData, adminId)
        camelCaseData = await enrichTransactionsWithCashierNames(camelCaseData, adminId)
      }
      
      // Cache in IndexedDB for offline access - BUT don't overwrite local with empty
      // This prevents data loss if Supabase sync failed for some items
      if (isIndexedDBAvailable() && adminId && camelCaseData.length > 0) {
        // CRITICAL: For POs and Transactions, preserve local items and local-only fields
        // This prevents data loss when Supabase hasn't synced items yet
        if (storeName === 'purchaseOrders' || storeName === 'transactions' || storeName === 'customers') {
          const localData = await getIndexedDBItems(storeName, adminId)
          if (localData && localData.length > 0) {
            const localItemsMap = {}
            const localExtrasMap = {} // For local-only fields like splitPayment, loan data
            
            localData.forEach(item => {
              if (item.items && item.items.length > 0) {
                localItemsMap[item.id] = item.items
              }
              // Preserve local-only transaction fields
              if (storeName === 'transactions') {
                localExtrasMap[item.id] = {
                  splitPayment: item.splitPayment,
                  discount: item.discount,
                  discountAmount: item.discountAmount,
                  itemCount: item.itemCount,
                  paymentMethod: item.paymentMethod, // Original payment method (e.g., 'split')
                  timestamp: item.timestamp, // CRITICAL: Preserve local timestamp
                }
              }
              // Preserve customer loan fields that may not be in Supabase yet
              if (storeName === 'customers') {
                localExtrasMap[item.id] = {
                  loanAmount: item.loanAmount,
                  loanDate: item.loanDate,
                  loanDueDate: item.loanDueDate,
                  balance: item.balance,
                }
              }
            })
            
            // Merge: Preserve local items and local-only fields
            camelCaseData = camelCaseData.map(item => {
              let merged = { ...item }
              
              // Preserve items if Supabase has none
              if ((!item.items || item.items.length === 0) && localItemsMap[item.id]) {
                slog(`📦 Preserving local items for ${storeName} ${item.id}`)
                merged.items = localItemsMap[item.id]
              }
              
              // Preserve local-only transaction fields
              if (storeName === 'transactions' && localExtrasMap[item.id]) {
                const extras = localExtrasMap[item.id]
                if (extras.splitPayment) {
                  merged.splitPayment = extras.splitPayment
                  merged.paymentMethod = extras.paymentMethod || 'split'
                  slog(`📦 Preserving splitPayment for transaction ${item.id}`)
                }
                if (extras.discount !== undefined) merged.discount = extras.discount
                if (extras.discountAmount !== undefined) merged.discountAmount = extras.discountAmount
                if (extras.itemCount !== undefined) merged.itemCount = extras.itemCount
                // CRITICAL: Preserve original timestamp for accurate "time ago"
                if (extras.timestamp) merged.timestamp = extras.timestamp
              }
              
              // Preserve customer loan fields from IndexedDB
              if (storeName === 'customers' && localExtrasMap[item.id]) {
                const extras = localExtrasMap[item.id]
                if (extras.loanAmount !== undefined && !merged.loanAmount) merged.loanAmount = extras.loanAmount
                if (extras.loanDate && !merged.loanDate) merged.loanDate = extras.loanDate
                if (extras.loanDueDate && !merged.loanDueDate) merged.loanDueDate = extras.loanDueDate
                if (extras.balance !== undefined && !merged.balance) merged.balance = extras.balance
              }
              
              return merged
            })
          }
        }
        
        // DISABLED: Don't overwrite IndexedDB from background Supabase reads
        // This was causing race conditions where Supabase data (without new local transactions)
        // would overwrite IndexedDB data (with new transactions), losing data.
        // IndexedDB is only written via user-initiated actions (hybridWriteAllSharedData)
        slog(`📊 ${storeName}: Supabase returned ${camelCaseData.length} items (in-memory only, no IndexedDB write)`)
      } else if (camelCaseData.length === 0) {
        swarn(`⚠️ ${storeName}: Supabase returned empty - NOT overwriting local cache`)
        // Return local data instead if Supabase is empty
        const localData = await getIndexedDBItems(storeName, adminId)
        if (localData && localData.length > 0) {
          slog(`📦 Using ${localData.length} local ${storeName} items instead`)
          return localData
        }
      }
      
      return camelCaseData
    } else if (storage === 'indexeddb') {
      // Offline mode - read from IndexedDB only
      return await getIndexedDBItems(storeName, adminId)
    }
    
    return []
  } catch (error) {
    swarn(`Error reading from ${storeName}:`, error?.message || error)
    
    // Fallback to IndexedDB if Supabase fails
    if (storage === 'supabase' && isIndexedDBAvailable() && adminId) {
      swarn(`Falling back to IndexedDB for ${storeName}`)
      try {
        return await getIndexedDBItems(storeName, adminId)
      } catch (fallbackError) {
        swarn(`IndexedDB fallback also failed for ${storeName}:`, fallbackError?.message)
        return [] // Return empty instead of crashing
      }
    }
    
    // Return empty array instead of crashing the app
    return []
  }
}

// EGRESS OPTIMIZATION: Cache timestamps to prevent excessive refreshes
const lastRefreshTimestamp = {}
const REFRESH_COOLDOWN = 5 * 60 * 1000 // 5 minutes between refreshes

/**
 * Background refresh from Supabase (updates IndexedDB cache)
 * IMPORTANT: Does NOT overwrite local data if Supabase returns empty
 * IMPORTANT: Preserves local items when Supabase items sync fails
 * EGRESS OPTIMIZED: Limits queries, filters by date, debounces refreshes
 */
const refreshFromSupabase = async (storeName, adminId) => {
  const tableName = STORE_TO_TABLE_MAP[storeName] || storeName
  
  // EGRESS OPTIMIZATION: Debounce - skip if refreshed recently
  const cacheKey = `${storeName}_${adminId}`
  const lastRefresh = lastRefreshTimestamp[cacheKey] || 0
  const timeSinceRefresh = Date.now() - lastRefresh
  
  if (timeSinceRefresh < REFRESH_COOLDOWN) {
    slog(`⏭️ ${storeName}: Skipping refresh (last refreshed ${Math.floor(timeSinceRefresh / 1000)}s ago, cooldown: ${REFRESH_COOLDOWN / 1000}s)`)
    return []
  }
  
  // Update timestamp immediately to prevent concurrent requests
  lastRefreshTimestamp[cacheKey] = Date.now()
  
  const fields = TABLE_CORE_FIELDS[tableName] ? TABLE_CORE_FIELDS[tableName].join(',') + ',id,admin_id,created_at,updated_at' : '*'
  let query = supabase
    .from(tableName)
    .select(fields)
    .eq('admin_id', adminId) // Explicit admin_id filter
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
  
  // EGRESS OPTIMIZATION: Apply limits and date filters based on store type
  // This reduces data transfer by 90-95% for mature businesses
  if (storeName === 'transactions') {
    // Transactions: Only last 30 days (recent business activity)
    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
    query = query.gte('created_at', thirtyDaysAgo.toISOString()).limit(500)
    slog(`🔍 ${storeName}: Fetching last 30 days (max 500 records) to reduce egress`)
  } else if (storeName === 'expenses' || storeName === 'stockAdjustments') {
    // Expenses/Adjustments: Last 30 days only
    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
    query = query.gte('created_at', thirtyDaysAgo.toISOString()).limit(300)
    slog(`🔍 ${storeName}: Fetching last 30 days (max 300 records) to reduce egress`)
  } else if (storeName === 'purchaseOrders' || storeName === 'goodsReceivedNotes') {
    // POs/GRNs: Recent 100 records (most businesses process <100/month)
    query = query.limit(100)
    slog(`🔍 ${storeName}: Fetching recent 100 records to reduce egress`)
  } else if (storeName === 'cashierSessions') {
    // Sessions: Only last 7 days
    const sevenDaysAgo = new Date()
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)
    query = query.gte('start_time', sevenDaysAgo.toISOString()).limit(100)
  }
  // Inventory, customers, suppliers: fetch all (low volume, need complete data)
  
  const { data, error } = await query
  
  if (error) throw error
  
  let camelCaseData = data ? data.map(item => snakeToCamel(item)) : []
  
  // Get local data BEFORE processing to preserve items and local-only fields
  let localDataWithItems = {}
  let localDataExtras = {} // Preserve local-only fields like splitPayment, loan data
  if ((storeName === 'purchaseOrders' || storeName === 'goodsReceivedNotes' || storeName === 'transactions' || storeName === 'customers') && isIndexedDBAvailable()) {
    try {
      const localData = await getIndexedDBItems(storeName, adminId)
      if (localData && localData.length > 0) {
        localData.forEach(item => {
          if (item.items && item.items.length > 0) {
            localDataWithItems[item.id] = item.items
          }
          // Preserve local-only fields that don't exist in Supabase
          if (storeName === 'transactions') {
            localDataExtras[item.id] = {
              splitPayment: item.splitPayment,
              discount: item.discount,
              discountAmount: item.discountAmount,
              itemCount: item.itemCount,
              paymentMethod: item.paymentMethod, // Preserve original (e.g., 'split')
              timestamp: item.timestamp, // CRITICAL: Preserve local timestamp for accurate "time ago"
            }
          }
          // Preserve customer loan fields that may not be in Supabase yet
          if (storeName === 'customers') {
            localDataExtras[item.id] = {
              loanAmount: item.loanAmount,
              loanDate: item.loanDate,
              loanDueDate: item.loanDueDate,
              balance: item.balance,
            }
          }
        })
      }
    } catch (e) {
      // Ignore errors reading local data
    }
  }
  
  // SPECIAL CASE: Fetch items for POs and Transactions
  if (storeName === 'purchaseOrders' && camelCaseData.length > 0) {
    camelCaseData = await fetchPOItemsFromSupabase(camelCaseData, adminId)
    // EXTRA PROTECTION: Restore local items if Supabase items sync failed
    camelCaseData = camelCaseData.map(po => {
      if ((!po.items || po.items.length === 0) && localDataWithItems[po.id]) {
        slog(`🛡️ Preserving local items for PO ${po.poNumber || po.id}`)
        return { ...po, items: localDataWithItems[po.id] }
      }
      return po
    })
  }
  if (storeName === 'goodsReceivedNotes' && camelCaseData.length > 0) {
    camelCaseData = await fetchGRNItemsFromSupabase(camelCaseData, adminId)
    // EXTRA PROTECTION: Restore local items if Supabase items sync failed
    camelCaseData = camelCaseData.map(grn => {
      if ((!grn.items || grn.items.length === 0) && localDataWithItems[grn.id]) {
        slog(`🛡️ Preserving local items for GRN ${grn.grnNumber || grn.id}`)
        return { ...grn, items: localDataWithItems[grn.id] }
      }
      return grn
    })
  }
  if (storeName === 'transactions' && camelCaseData.length > 0) {
    camelCaseData = await fetchTransactionItemsFromSupabase(camelCaseData, adminId)
    camelCaseData = await enrichTransactionsWithCashierNames(camelCaseData, adminId)
    // EXTRA PROTECTION: Restore local items AND local-only fields from IndexedDB
    camelCaseData = camelCaseData.map(txn => {
      const extras = localDataExtras[txn.id] || {}
      const localItems = localDataWithItems[txn.id]
      
      // Start with Supabase data
      let merged = { ...txn }
      
      // Restore items if Supabase items sync failed
      if ((!txn.items || txn.items.length === 0) && localItems) {
        slog(`🛡️ Preserving local items for transaction ${txn.id}`)
        merged.items = localItems
      }
      
      // Restore local-only fields that Supabase doesn't store
      if (extras.splitPayment) {
        merged.splitPayment = extras.splitPayment
        merged.paymentMethod = extras.paymentMethod || 'split' // Restore original payment method
        slog(`🛡️ Preserving splitPayment for transaction ${txn.id}`)
      }
      if (extras.discount !== undefined) merged.discount = extras.discount
      if (extras.discountAmount !== undefined) merged.discountAmount = extras.discountAmount
      if (extras.itemCount !== undefined) merged.itemCount = extras.itemCount
      // CRITICAL: Preserve original timestamp for accurate "time ago" display
      if (extras.timestamp) merged.timestamp = extras.timestamp
      
      return merged
    })
  }
  
  // SPECIAL CASE: Preserve customer loan fields from IndexedDB
  // Supabase may not have loan_amount/loan_date/loan_due_date columns yet
  if (storeName === 'customers' && camelCaseData.length > 0 && Object.keys(localDataExtras).length > 0) {
    camelCaseData = camelCaseData.map(customer => {
      const extras = localDataExtras[customer.id] || {}
      let merged = { ...customer }
      
      // Restore loan fields if Supabase data doesn't have them
      if (extras.loanAmount !== undefined && !merged.loanAmount) merged.loanAmount = extras.loanAmount
      if (extras.loanDate && !merged.loanDate) merged.loanDate = extras.loanDate
      if (extras.loanDueDate && !merged.loanDueDate) merged.loanDueDate = extras.loanDueDate
      if (extras.balance !== undefined && !merged.balance) merged.balance = extras.balance
      
      return merged
    })
  }
  
  // Write fresh Supabase data to IndexedDB for stores that are safe to overwrite.
  // POs and GRNs are read-heavy on other machines (manager/admin viewing cashier's POs)
  // and stale IndexedDB is the #1 reason cross-user data doesn't appear.
  // Transactions excluded to prevent race conditions with local-only fields.
  if (isIndexedDBAvailable() && adminId) {
    if (camelCaseData.length > 0) {
      // Safe to update IndexedDB for POs, GRNs, suppliers, inventory (read-mostly on other devices)
      const safeToWriteStores = ['purchaseOrders', 'goodsReceivedNotes', 'suppliers', 'inventory', 'customers', 'expenses', 'stockAdjustments', 'supplierPayments']
      if (safeToWriteStores.includes(storeName)) {
        try {
          await putIndexedDBBatch(storeName, adminId, camelCaseData)
          slog(`📊 ${storeName}: Background refresh → IndexedDB updated (${camelCaseData.length} items)`)
        } catch (e) {
          swarn(`⚠️ ${storeName}: Failed to update IndexedDB from background refresh:`, e?.message)
        }
      } else {
        slog(`📊 ${storeName}: Background refresh complete (${camelCaseData.length} items in-memory only, IndexedDB write skipped for safety)`)
      }
      
      // CRITICAL FIX: Merge with local IndexedDB data to prevent race condition data loss
      // Background Supabase query may run BEFORE local writes sync to Supabase
      // This ensures locally-created records aren't lost when Supabase query returns stale data
      if (isIndexedDBAvailable() && adminId) {
        try {
          const localData = await getIndexedDBItems(storeName, adminId)
          if (localData && localData.length > 0) {
            const supabaseIds = new Set(camelCaseData.map(item => item.id))
            const localOnlyItems = localData.filter(item => !supabaseIds.has(item.id))
            
            // Preserve locally soft-deleted items that haven't synced yet
            // These items exist in Supabase (not filtered by deleted_at=null yet)
            // but are marked deleted locally - don't let the refresh overwrite the deletion
            const locallyDeletedItems = localData.filter(item => 
              supabaseIds.has(item.id) && (item.deletedAt || item._isPendingSync)
            )
            if (locallyDeletedItems.length > 0) {
              slog(`🗑️ ${storeName}: Preserving ${locallyDeletedItems.length} locally deleted/pending items during refresh`)
              // Remove these from the Supabase data and use the local version instead
              const locallyDeletedIds = new Set(locallyDeletedItems.map(item => item.id))
              camelCaseData = camelCaseData.filter(item => !locallyDeletedIds.has(item.id))
              camelCaseData = [...locallyDeletedItems, ...camelCaseData]
            }
            
            if (localOnlyItems.length > 0) {
              slog(`🔄 ${storeName}: Merging ${localOnlyItems.length} local-only records with ${camelCaseData.length} from Supabase`)
              // Add local-only items to the result (newest first)
              camelCaseData = [...localOnlyItems, ...camelCaseData]
            }
          }
        } catch (e) {
          swarn(`⚠️ ${storeName}: Failed to merge with local data:`, e?.message)
        }
      }
      
      // CRITICAL: Dispatch data-refresh event so UI components can update their state
      // with fresh Supabase data (without causing reload loops)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('dataRefresh', { 
          detail: { storeName, data: camelCaseData, adminId, source: 'supabase-background' }
        }))
      }
    } else {
      // Supabase returned empty - DO NOT overwrite local data
      swarn(`⚠️ ${storeName}: Supabase returned empty - preserving local cache`)
    }
  }
  
  return camelCaseData
}

/**
 * CREATE: Add a new item
 */
export const hybridCreate = async (storeName, item) => {
  const storage = determineStorage()
  const adminId = getAdminId()
  const currentUser = getCurrentUser()
  
  try {
    if (storage === 'supabase') {
      const tableName = STORE_TO_TABLE_MAP[storeName] || storeName
      
      // Add metadata
      const dataToInsert = {
        ...item,
        admin_id: adminId,
        created_by: currentUser?.id,
        updated_by: currentUser?.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      
      const fields = TABLE_CORE_FIELDS[storeName] 
        ? ['id', 'admin_id', 'created_at', 'updated_at', 'deleted_at', ...TABLE_CORE_FIELDS[storeName]].join(',')
        : '*'
      
      const { data, error } = await supabase
        .from(tableName)
        .insert(dataToInsert)
        .select(fields)
        .single()
      
      if (error) throw error
      
      // Cache in IndexedDB
      if (isIndexedDBAvailable() && adminId) {
        await putIndexedDBItem(storeName, adminId, data)
      }
      
      return data
    } else if (storage === 'indexeddb') {
      if (!adminId) throw new Error('No adminId available for offline creation')
      
      // Generate temp ID for offline creation
      const tempId = `local_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
      const dataToStore = {
        ...item,
        id: item.id || tempId,
        adminId: adminId,
        createdBy: currentUser?.id,
        updatedBy: currentUser?.id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        _isPendingSync: true, // Mark for sync
      }
      
      await putIndexedDBItem(storeName, adminId, dataToStore)
      
      // Add to sync queue
      await addToSyncQueue({
        operation: 'CREATE',
        storeName,
        tableName: STORE_TO_TABLE_MAP[storeName],
        data: dataToStore,
      })
      
      return dataToStore
    }
    
    throw new Error('No storage available')
  } catch (error) {
    console.error(`Error creating in ${storeName}:`, error)
    throw error
  }
}

/**
 * UPDATE: Modify an existing item
 */
export const hybridUpdate = async (storeName, id, updates) => {
  const storage = determineStorage()
  const adminId = getAdminId()
  const currentUser = getCurrentUser()
  
  try {
    if (storage === 'supabase') {
      const tableName = STORE_TO_TABLE_MAP[storeName] || storeName
      
      const dataToUpdate = {
        ...updates,
        updated_by: currentUser?.id,
        updated_at: new Date().toISOString(),
      }
      
      const fields = TABLE_CORE_FIELDS[storeName] 
        ? ['id', 'admin_id', 'created_at', 'updated_at', 'deleted_at', ...TABLE_CORE_FIELDS[storeName]].join(',')
        : '*'
      
      const { data, error } = await supabase
        .from(tableName)
        .update(dataToUpdate)
        .eq('id', id)
        .select(fields)
        .single()
      
      if (error) throw error
      
      // Update cache
      if (isIndexedDBAvailable() && adminId) {
        await putIndexedDBItem(storeName, adminId, data)
      }
      
      return data
    } else if (storage === 'indexeddb') {
      if (!adminId) throw new Error('No adminId available for offline update')
      
      // Get existing item
      const items = await getIndexedDBItems(storeName, adminId)
      const existing = items.find(item => item.id === id)
      
      if (!existing) {
        throw new Error(`Item ${id} not found in ${storeName}`)
      }
      
      const dataToUpdate = {
        ...existing,
        ...updates,
        updatedBy: currentUser?.id,
        updatedAt: Date.now(),
        _isPendingSync: true,
      }
      
      await putIndexedDBItem(storeName, adminId, dataToUpdate)
      
      // Add to sync queue
      await addToSyncQueue({
        operation: 'UPDATE',
        storeName,
        tableName: STORE_TO_TABLE_MAP[storeName],
        id,
        data: updates,
      })
      
      return dataToUpdate
    }
    
    throw new Error('No storage available')
  } catch (error) {
    console.error(`Error updating in ${storeName}:`, error)
    throw error
  }
}

/**
 * DELETE: Soft delete an item
 */
export const hybridDelete = async (storeName, id) => {
  const storage = determineStorage()
  const adminId = getAdminId()
  const currentUser = getCurrentUser()
  
  try {
    if (storage === 'supabase') {
      const tableName = STORE_TO_TABLE_MAP[storeName] || storeName
      
      const fields = TABLE_CORE_FIELDS[tableName] 
        ? ['id', 'admin_id', 'created_at', 'updated_at', 'deleted_at', ...TABLE_CORE_FIELDS[tableName]].join(',')
        : '*'
      
      const { data, error } = await supabase
        .from(tableName)
        .update({
          deleted_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select(fields)
        .single()
      
      if (error) throw error
      
      // Update cache — convert to camelCase so IndexedDB is consistent with UI
      const camelData = snakeToCamel(data)
      if (isIndexedDBAvailable() && adminId) {
        await putIndexedDBItem(storeName, adminId, camelData)
      }
      
      return camelData
    } else if (storage === 'indexeddb') {
      if (!adminId) throw new Error('No adminId available for offline delete')
      
      // Get existing item
      const items = await getIndexedDBItems(storeName, adminId)
      const existing = items.find(item => item.id === id)
      
      if (!existing) {
        throw new Error(`Item ${id} not found in ${storeName}`)
      }
      
      const dataToUpdate = {
        ...existing,
        deletedAt: Date.now(),
        deletedBy: currentUser?.id,
        _isPendingSync: true,
      }
      
      await putIndexedDBItem(storeName, adminId, dataToUpdate)
      
      // Add to sync queue
      await addToSyncQueue({
        operation: 'DELETE',
        storeName,
        tableName: STORE_TO_TABLE_MAP[storeName],
        id,
      })
      
      return dataToUpdate
    }
    
    throw new Error('No storage available')
  } catch (error) {
    console.error(`Error deleting from ${storeName}:`, error)
    throw error
  }
}

/**
 * Add operation to sync queue (for offline operations)
 * Uses localStorage for simplicity - doesn't require adminId
 */
const addToSyncQueue = async (operation) => {
  try {
    const queueItem = {
      ...operation,
      id: `sync_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      status: 'PENDING',
      createdAt: Date.now(),
      retryCount: 0,
    }
    
    // Use localStorage for sync queue (simpler than IndexedDB)
    const queueStr = localStorage.getItem('mezani-sync-queue') || '[]'
    const queue = JSON.parse(queueStr)
    queue.push(queueItem)
    localStorage.setItem('mezani-sync-queue', JSON.stringify(queue))
    
    slog('✅ Operation added to sync queue:', operation.operation, operation.storeName)
  } catch (error) {
    console.error('Error adding to sync queue:', error)
  }
}

/**
 * BULK READ: Get all shared data (compatible with readSharedData)
 * Returns complete data object with all stores
 */
export const hybridReadAllSharedData = async (adminId) => {
  try {
    // Load all stores in parallel for faster response
    const [inventory, transactions, customers, suppliers, purchaseOrders, 
           goodsReceivedNotes, supplierPayments, stockAdjustments, expenses] = await Promise.all([
      hybridReadAll('inventory'),
      hybridReadAll('transactions'),
      hybridReadAll('customers'),
      hybridReadAll('suppliers'),
      hybridReadAll('purchaseOrders'),
      hybridReadAll('goodsReceivedNotes'),
      hybridReadAll('supplierPayments'),
      hybridReadAll('stockAdjustments'),
      hybridReadAll('expenses'),
    ])
    
    const data = {
      inventory,
      transactions,
      customers,
      suppliers,
      purchaseOrders,
      goodsReceivedNotes,
      supplierPayments,
      stockAdjustments,
      expenses,
      settings: {
        storeName: 'DK POS',
        currency: 'KSH',
        vatRate: 0.16,
        vatEnabled: true,
        spendingLimitPercentage: 50,
        enableSpendingAlerts: true,
        lastBackupDate: null
      },
      lastSync: new Date().toISOString()
    }
    
    return data
  } catch (error) {
    console.error('Error reading all shared data:', error)
    throw error
  }
}

/**
 * Helper: Convert camelCase to snake_case
 */
const camelToSnake = (str) => {
  return str.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)
}

/**
 * Helper: Convert object keys from snake_case to camelCase
 */
const snakeToCamel = (obj) => {
  if (!obj || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map(snakeToCamel)
  
  const camelObj = {}
  for (const [key, value] of Object.entries(obj)) {
    const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())
    camelObj[camelKey] = typeof value === 'object' && value !== null ? snakeToCamel(value) : value
  }
  return camelObj
}

/**
 * Helper: Convert object keys from camelCase to snake_case
 */
const keysToSnakeCase = (obj) => {
  if (!obj || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map(keysToSnakeCase)
  
  const snakeObj = {}
  for (const [key, value] of Object.entries(obj)) {
    const snakeKey = camelToSnake(key)
    snakeObj[snakeKey] = value
  }
  return snakeObj
}

/**
 * Helper: Check if ID is a valid UUID (not numeric)
 */
const isValidUUID = (id) => {
  if (!id) return false
  // UUID pattern: 8-4-4-4-12 hex characters
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  return uuidPattern.test(id)
}

/**
 * BULK WRITE: Write all shared data (compatible with writeSharedData)
 * Optimized for INSTANT UI feedback:
 * 1. Write to IndexedDB FIRST (< 10ms - instant)
 * 2. Sync to Supabase in BACKGROUND (non-blocking)
 */
export const hybridWriteAllSharedData = async (dataObject, adminIdParam, { skipLocalWrite = false, changedIds = null } = {}) => {
  try {
    const storage = determineStorage()
    const adminId = adminIdParam || getAdminId()
    
    // Debug log storage mode
    console.log('💾 hybridWriteAllSharedData:', { storage, adminId: adminId?.substring(0, 8), stores: Object.keys(dataObject), skipLocalWrite, changedIds: changedIds ? Object.keys(changedIds) : 'all' })
    
    if (!adminId) {
      swarn('hybridWriteAllSharedData: No adminId available')
      return false
    }
    
    // CRITICAL: Invalidate in-memory cache before writing
    // This ensures next read fetches fresh data from IndexedDB
    try {
      invalidateStorageCache()
    } catch (e) {
      // Ignore circular dependency errors during init
    }
    
    // FIX #2: Skip IndexedDB write if caller already wrote to IndexedDB (e.g. writeSharedData in storage.js)
    // This eliminates the double IndexedDB write that was causing redundant storageRefresh events
    if (!skipLocalWrite && isIndexedDBAvailable()) {
      slog('⚡ Fast write to IndexedDB first...')
      for (const [key, value] of Object.entries(dataObject)) {
        if (key !== 'settings' && key !== 'lastSync' && Array.isArray(value)) {
          await putIndexedDBBatch(key, adminId, value)
          
          // Dispatch storageRefresh event so other components update
          if (typeof window !== 'undefined') {
            slog(`📢 Dispatching storageRefresh for ${key} after local save`)
            window.dispatchEvent(new CustomEvent('storageRefresh', { 
              detail: { storeName: key, adminId, itemCount: value.length, source: 'local' } 
            }))
          }
        }
      }
      slog('✅ IndexedDB write complete (instant)')
    } else if (skipLocalWrite) {
      slog('⏭️ Skipping IndexedDB write (already done by caller)')
    }
    
    // BACKGROUND: Sync to Supabase (non-blocking)
    if (storage === 'supabase') {
      const storesToSync = Object.keys(dataObject).filter(k => Array.isArray(dataObject[k]) && dataObject[k].length > 0)
      console.log('☁️ Starting background Supabase sync for:', storesToSync)
      
      // CRITICAL: Log if transactions are being synced
      if (dataObject.transactions && Array.isArray(dataObject.transactions)) {
        console.log(`📊 Transactions to sync: ${dataObject.transactions.length}`, {
          ids: dataObject.transactions.map(t => t.id?.substring(0, 8)),
          firstTransaction: dataObject.transactions[0] ? {
            id: dataObject.transactions[0].id,
            total: dataObject.transactions[0].total,
            userId: dataObject.transactions[0].userId,
            cashierId: dataObject.transactions[0].cashierId
          } : null
        })
      } else {
        console.log('⚠️ No transactions in dataObject to sync')
      }
      
      // Don't await - sync in background
      // Pass changedIds so only modified records are synced (not all 15 POs when 1 changed)
      syncToSupabase(dataObject, adminId, changedIds).catch(err => 
        console.error('❌ Background Supabase sync failed:', err)
      )
    }
    
    return true
  } catch (error) {
    console.error('Error writing all shared data:', error)
    throw error
  }
}

/**
 * Background sync to Supabase (non-blocking)
 */
const syncToSupabase = async (dataObject, adminId, changedIds = null) => {
  slog('☁️ Background sync to Supabase...', {
    adminId,
    dataObjectKeys: Object.keys(dataObject),
    changedIds: changedIds ? Object.entries(changedIds).filter(([, v]) => v).map(([k, v]) => `${k}:${v.length}`) : 'all',
    itemCounts: Object.entries(dataObject).reduce((acc, [key, val]) => {
      acc[key] = Array.isArray(val) ? val.length : 'not-array'
      return acc
    }, {})
  })
  
  // CRITICAL: Define sync order to respect foreign key dependencies
  // Dependencies must sync BEFORE dependents to prevent FK constraint errors
  const SYNC_ORDER = [
    'suppliers',           // No dependencies
    'customers',           // No dependencies - MUST come before transactions
    'inventory',           // No dependencies
    'branches',            // No dependencies
    'purchase_orders',     // Depends on suppliers
    'goods_received_notes', // Depends on purchase_orders
    'supplier_payments',   // Depends on suppliers
    'stock_adjustments',   // Depends on inventory
    'expenses',            // No strong dependencies
    'transactions',        // Depends on customers - MUST come after customers
  ]
  
  // FIX: Map table_name (snake_case) to storeName (camelCase) for dataObject access
  const TABLE_TO_STORE_MAP = {
    'purchase_orders': 'purchaseOrders',
    'goods_received_notes': 'goodsReceivedNotes',
    'supplier_payments': 'supplierPayments',
    'stock_adjustments': 'stockAdjustments',
    'suppliers': 'suppliers',
    'customers': 'customers',
    'inventory': 'inventory',
    'branches': 'branches',
    'expenses': 'expenses',
    'transactions': 'transactions',
  }
  
  // Write each store to Supabase in dependency order
  for (const tableName of SYNC_ORDER) {
    // Convert table_name to storeName (snake_case to camelCase)
    const storeName = TABLE_TO_STORE_MAP[tableName] || tableName
    let items = dataObject[storeName]
    console.log(`🔍 Checking ${tableName} → ${storeName}:`, { 
      hasItems: !!items, 
      isArray: Array.isArray(items), 
      length: items?.length,
      firstItem: items?.[0]?.id?.substring(0, 8)
    })
    
    if (!items || storeName === 'settings' || storeName === 'lastSync' || !Array.isArray(items) || items.length === 0) {
      console.log(`⏭️  Skipping ${tableName} (no items or invalid)`)
      continue
    }
    
    // FIX: Only sync specific records if changedIds is provided for this store
    // This prevents syncing ALL 15 POs when only 1 changed (eliminates write amplification)
    const storeChangedIds = changedIds?.[storeName]
    if (storeChangedIds && storeChangedIds.length > 0) {
      const before = items.length
      items = items.filter(item => storeChangedIds.includes(item.id))
      console.log(`🎯 ${storeName}: Selective sync ${items.length}/${before} records (IDs: ${storeChangedIds.map(id => id.substring(0, 8)).join(', ')})`)
    }
    
    if (items.length === 0) continue
    
    // tableName is already from SYNC_ORDER (Supabase table name)
    // storeName is the camelCase version for dataObject access
    
    try {
      // Handle special cases for normalized tables
      if (storeName === 'transactions') {
            // Filter out old numeric IDs - only sync UUIDs
            const validTxns = items.filter(txn => isValidUUID(txn.id))
            const skippedTxns = items.filter(txn => !isValidUUID(txn.id))
            
            // Log transaction sync summary
            console.log(`🔄 Transaction sync starting: ${validTxns.length} valid, ${skippedTxns.length} skipped (non-UUID)`)
            // Note: Skipped IDs are legacy timestamp-based transactions that can't sync to Supabase
            
            // Get all customers for validation (credit transactions need valid customer references)
            const { getAllItems } = await import('../utils/indexedDBStorage.js')
            const allCustomers = await getAllItems('customers', adminId)
            const customerIds = new Set(allCustomers.map(c => c.id))
            
            for (const txn of validTxns) {
              // VALIDATION: Check if credit transaction has valid customer reference
              if ((txn.paymentMethod === 'credit' || txn.paymentMethod === 'loan') && txn.customerId) {
                if (!customerIds.has(txn.customerId)) {
                  console.error(`❌ CORRUPTED TRANSACTION DETECTED: ${txn.id}`)
                  console.error(`   Payment: ${txn.paymentMethod}, Customer ID: ${txn.customerId}`)
                  console.error(`   Customer does not exist - removing from IndexedDB to prevent sync errors`)
                  
                  // Delete corrupted transaction from IndexedDB
                  try {
                    const { deleteItem } = await import('../utils/indexedDBStorage.js')
                    await deleteItem('transactions', adminId, txn.id)
                    console.log(`✅ Deleted corrupted transaction ${txn.id} from IndexedDB`)
                  } catch (delError) {
                    console.error(`❌ Failed to delete corrupted transaction:`, delError)
                  }
                  
                  // Skip syncing this transaction
                  continue
                }
              }
              // Normalize payment_method to valid database values
              // Support: 'cash', 'mpesa', 'card', 'credit', 'split'
              const validPaymentMethods = ['cash', 'mpesa', 'card', 'credit', 'split']
              const normalizedPaymentMethod = validPaymentMethods.includes(txn.paymentMethod) 
                ? txn.paymentMethod 
                : 'cash' // Default unknown methods to 'cash'
              
              const txnData = keysToSnakeCase({
                id: txn.id,
                transactionType: txn.transactionType || 'sale',
                totalAmount: txn.total,
                paymentMethod: normalizedPaymentMethod,
                amountPaid: txn.cashReceived || txn.total,
                changeGiven: txn.changeGiven || 0,
                customerId: txn.customerId || null,
                cashierSessionId: txn.cashierSessionId || null,
                branchId: txn.branchId,
                adminId: adminId,
                createdBy: txn.userId || txn.cashierId || null,
                businessDayDate: txn.businessDayDate || new Date().toISOString().split('T')[0],
                createdAt: txn.timestamp || txn.createdAt || new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                // Payment status and cancellation fields
                paymentStatus: txn.paymentStatus || (normalizedPaymentMethod === 'credit' ? 'pending' : 'completed'),
                cancelledAt: txn.cancelledAt || null,
                cancelledBy: txn.cancelledBy || null,
                cancelledByRole: txn.cancelledByRole || null,
                cancelledByUserId: txn.cancelledByUserId || null,
                cancellationRequestedAt: txn.cancellationRequestedAt || null,
                cancellationRequestedBy: txn.cancellationRequestedBy || null,
                cancellationReason: txn.cancellationReason || null,
                cancellationNotes: txn.cancellationNotes || null,
                // Include split payment data if payment method is split
                ...(normalizedPaymentMethod === 'split' && txn.splitPayment ? {
                  splitPayment: txn.splitPayment
                } : {})
              })
              
              console.log('💾 Syncing transaction:', {
                id: txn.id.substring(0, 20),
                total: txn.total,
                items: txn.items?.length || 0,
                businessDayDate: txnData.business_day_date,
                createdBy: txnData.created_by?.substring(0, 8),
                cashierSessionId: txnData.cashier_session_id?.substring(0, 8) || 'none'
              })
              
              const { error: txnError } = await supabase
                .from(tableName)
                .upsert(txnData, { onConflict: 'id' })
              
              // Log ALL errors with full details
              if (txnError) {
                console.error(`❌ Transaction sync failed ${txn.id}:`, txnError)
                console.error(`❌ Transaction data:`, txnData)
                console.error(`❌ Error type:`, typeof txnError, Object.keys(txnError))
                
                // Try to extract error message
                const errorMsg = txnError?.message || txnError?.msg || txnError?.error || 
                                JSON.stringify(txnError) || 'Unknown error'
                console.error(`❌ Error message:`, errorMsg)
                continue
              }
              
              // SUCCESS LOG
              console.log(`✅ Transaction synced to Supabase: ${txn.id.substring(0, 8)}... total: ${txn.total}`)
              
              // Handle transaction items in normalized table
              if (txn.items && txn.items.length > 0) {
                // CRITICAL: Delete existing items first to prevent duplicates
                // This is necessary because NULL product_id values don't conflict (NULL != NULL in SQL)
                const { error: deleteError } = await supabase
                  .from('transaction_items')
                  .delete()
                  .eq('transaction_id', txn.id)
                
                if (deleteError && deleteError.message) {
                  swarn(`⚠️ Failed to clear old transaction items for ${txn.id}:`, deleteError.message)
                }
                
                const itemsData = txn.items.map(item => {
                  // Validate product_id - must be a valid UUID or null
                  let productId = item.productId || item.id || null
                  if (productId && !isValidUUID(productId)) {
                    swarn(`⚠️ Transaction item has invalid product_id: ${productId} - setting to null`)
                    productId = null
                  }
                  
                  const quantity = item.quantity || 0
                  const unitPrice = item.price || item.unitPrice || 0
                  const total = quantity * unitPrice // CRITICAL: Calculate total (NOT a generated column!)
                  
                  return {
                    admin_id: adminId, // Required for RLS!
                    transaction_id: txn.id,
                    product_id: productId,
                    product_name: item.productName || item.name || 'Unknown Product',
                    sku: item.sku || '',
                    quantity: quantity,
                    unit_price: unitPrice,
                    cost_price: item.costPrice || 0,
                    total: total, // MUST include - NOT NULL constraint in database
                    vat_amount: item.itemVAT || item.vatAmount || 0,
                    created_at: new Date().toISOString(),
                  }
                })
                
                // Use insert instead of upsert since we just deleted all items
                const { error: itemsError } = await supabase
                  .from('transaction_items')
                  .insert(itemsData)
                
                if (itemsError) {
                  console.error(`❌ Transaction items sync failed for ${txn.id}:`, {
                    message: itemsError.message,
                    code: itemsError.code,
                    details: itemsError.details,
                    hint: itemsError.hint,
                    fullErrorString: JSON.stringify(itemsError, null, 2),
                    itemsDataSample: itemsData[0] // Show first item being inserted
                  })
                  
                  // CRITICAL: Also log to console for debugging
                  console.log('Full transaction items data that failed:', itemsData)
                } else {
                  console.log(`✅ Synced ${itemsData.length} items for transaction ${txn.id.substring(0, 8)}`)
                }
              }
            }
            
            // Log success after all transactions synced
            if (validTxns.length > 0) {
              slog(`✅ Synced ${validTxns.length} transactions`)
            }
          } else if (storeName === 'purchaseOrders') {
            // Handle purchase orders with normalized items table
            // Filter out old numeric IDs - only sync UUIDs
            const validPOs = items.filter(po => isValidUUID(po.id))
            const skippedPOs = items.filter(po => !isValidUUID(po.id))
            
            if (validPOs.length > 0) {
              console.log(`🔄 Syncing ${validPOs.length} purchase orders to Supabase:`, validPOs.map(po => `${po.poNumber} (${po.status})`).join(', '))
            }
            if (skippedPOs.length > 0) {
              console.log(`⏭️ Skipping ${skippedPOs.length} legacy POs with numeric IDs`)
            }
            
            for (const po of validPOs) {
              // Convert to snake_case and filter to only allowed fields
              const allowedFields = TABLE_CORE_FIELDS[tableName] || []
              const poDataRaw = keysToSnakeCase(po)
              
              // Filter to only allowed fields
              const poData = {}
              allowedFields.forEach(field => {
                if (poDataRaw[field] !== undefined) {
                  poData[field] = poDataRaw[field]
                }
              })
              
              // Always include required fields
              poData.id = po.id
              poData.admin_id = adminId
              poData.created_at = po.createdAt || po.created_at || new Date().toISOString()
              poData.updated_at = new Date().toISOString()
              // Include deleted_at if present (soft-delete sync)
              if (poDataRaw.deleted_at) poData.deleted_at = poDataRaw.deleted_at
              
              // CRITICAL: supplier_id is NOT NULL in Supabase! 
              // If missing, sync will fail - PO will remain local-only
              if (poData.supplier_id === '' || poData.supplier_id === undefined || poData.supplier_id === null) {
                console.error(`❌ PO ${po.poNumber || po.id} missing supplier_id (NOT NULL in DB) - skipping Supabase sync`)
                console.error(`   Full PO data:`, { id: po.id, poNumber: po.poNumber, supplierId: po.supplierId, supplier_id: poData.supplier_id })
                continue // Skip this PO - cannot sync without supplier
              }
              
              // DEBUG: Log PO being synced
              console.log(`🔄 Syncing PO ${po.poNumber || po.id} to Supabase`, {
                id: po.id,
                poNumber: po.poNumber,
                status: po.status,
                supplier_id: poData.supplier_id,
                hasItems: po.items?.length || 0
              })
              
              // Ensure date fields are null not empty string (Supabase rejects "" for date columns)
              if (poData.order_date === '' || poData.order_date === undefined) {
                poData.order_date = new Date().toISOString().split('T')[0] // Default to today
              }
              if (poData.expected_delivery_date === '') {
                poData.expected_delivery_date = null
              }
              if (poData.received_date === '') {
                poData.received_date = null
              }
              
              const poFields = ['id', 'po_number', 'supplier_id', 'order_date', 'expected_delivery_date', 'received_date', 'status', 'total_amount', 'tax_amount', 'notes', 'branch_id', 'admin_id', 'created_at', 'updated_at', 'deleted_at'].join(',')
              
              const { data: poResult, error: poError } = await supabase
                .from(tableName)
                .upsert(poData, { onConflict: 'id' })
                .select(poFields)
              
              // Log ALL errors with full details
              if (poError) {
                const errorMsg = poError?.message || poError?.msg || 'Unknown error'
                const errorCode = poError?.code || 'NO_CODE'
                const errorDetails = poError?.details || 'No details'
                const errorHint = poError?.hint || 'No hint'
                
                console.error(`❌ PO sync failed ${po.poNumber || po.id}: ${errorMsg}`)
                console.error(`   Error code: ${errorCode}`)
                console.error(`   Details: ${errorDetails}`)
                console.error(`   Hint: ${errorHint}`)
                console.error(`   Full error:`, JSON.stringify(poError, null, 2))
                console.error(`   PO data sent:`, JSON.stringify(poData, null, 2))
                continue
              }
              
              // Log success
              if (poResult && poResult.length > 0) {
                console.log(`✅ PO ${po.poNumber || po.id} synced to Supabase (status: ${poResult[0].status})`)
              } else {
                console.warn(`⚠️ PO ${po.poNumber || po.id} sync returned no result (might still have succeeded)`)
              }
              
              // Handle purchase order items in normalized table
              if (po.items && po.items.length > 0) {
                // CRITICAL: Delete existing items first to prevent duplicates
                // This is necessary because NULL product_id values don't conflict (NULL != NULL in SQL)
                const { error: deleteError } = await supabase
                  .from('purchase_order_items')
                  .delete()
                  .eq('purchase_order_id', po.id)
                
                if (deleteError && deleteError.message) {
                  swarn(`⚠️ Failed to clear old PO items for ${po.poNumber || po.id}:`, deleteError.message)
                }
                
                const itemsData = po.items.map((item, index) => {
                  // Validate product_id - must be a valid UUID or null
                  // Temp IDs like "temp-123456" are invalid for Supabase
                  let productId = item.productId || item.id || null
                  if (productId && !isValidUUID(productId)) {
                    swarn(`⚠️ PO item has invalid product_id: ${productId} - setting to null`)
                    productId = null
                  }
                  
                  const quantity = item.quantity || 0
                  const costPrice = item.costPrice || item.unitPrice || item.price || 0
                  const total = quantity * costPrice
                  
                  return {
                    admin_id: adminId, // Required for RLS!
                    purchase_order_id: po.id,
                    product_id: productId,
                    product_name: item.productName || item.name || 'Unknown Product',
                    sku: item.sku || '',
                    quantity: quantity,
                    cost_price: costPrice,
                    total: total, // NOT NULL constraint - must be explicitly sent
                    created_at: new Date().toISOString(),
                  }
                })
                
                // Use insert instead of upsert since we just deleted all items
                const { error: itemsError } = await supabase
                  .from('purchase_order_items')
                  .insert(itemsData)
                
                if (itemsError && itemsError.message) {
                  console.error(`❌ PO items sync failed for ${po.poNumber || po.id}:`, itemsError.message)
                } else {
                  slog(`✅ PO ${po.poNumber || po.id} items synced (${po.items.length} items)`)
                }
              }
            }
          } else if (storeName === 'goodsReceivedNotes') {
            // Handle goods received notes with normalized items table
            // Filter out old numeric IDs - only sync UUIDs
            const validGRNs = items.filter(grn => isValidUUID(grn.id))
            
            for (const grn of validGRNs) {
              // Convert to snake_case and filter to only allowed fields
              const allowedFields = TABLE_CORE_FIELDS[tableName] || []
              const grnDataRaw = keysToSnakeCase(grn)
              
              // Filter to only allowed fields
              const grnData = {}
              allowedFields.forEach(field => {
                if (grnDataRaw[field] !== undefined) {
                  grnData[field] = grnDataRaw[field]
                }
              })
              
              // Always include required fields
              grnData.id = grn.id
              grnData.admin_id = adminId
              grnData.created_at = grn.createdAt || grn.created_at || new Date().toISOString()
              grnData.updated_at = new Date().toISOString()
              // Include deleted_at if present (soft-delete sync)
              if (grnDataRaw.deleted_at) grnData.deleted_at = grnDataRaw.deleted_at
              
              // CRITICAL: supplier_id is NOT NULL in Supabase!
              // If missing, sync will fail - GRN will remain local-only
              if (!grn.supplierId || !isValidUUID(grn.supplierId)) {
                console.error(`❌ GRN ${grn.grnNumber || grn.id} missing valid supplier_id - skipping sync`, {
                  supplierId: grn.supplierId,
                  hasItems: grn.items?.length || 0
                })
                continue
              }
              
              console.log(`🔄 Syncing GRN ${grn.grnNumber} to Supabase`, {
                id: grn.id,
                supplier_id: grnData.supplier_id,
                poId: grn.purchaseOrderId || grn.poId
              })
              
              // Ensure date fields are null not empty string (Supabase rejects "" for date columns)
              if (grnData.received_date === '' || grnData.received_date === undefined) {
                grnData.received_date = new Date().toISOString().split('T')[0] // Default to today
              }
              
              const grnFields = ['id', 'grn_number', 'purchase_order_id', 'supplier_id', 'received_date', 'notes', 'invoice_number', 'branch_id', 'admin_id', 'created_at', 'updated_at', 'deleted_at'].join(',')
              
              const { data: grnResult, error: grnError } = await supabase
                .from(tableName)
                .upsert(grnData, { onConflict: 'id' })
                .select(grnFields)
              
              // Log ALL errors (even empty objects)
              if (grnError) {
                console.error(`❌ GRN sync failed ${grn.grnNumber || grn.id}:`, {
                  message: grnError.message,
                  code: grnError.code,
                  details: grnError.details,
                  fullError: JSON.stringify(grnError)
                })
                console.error(`   GRN data that failed:`, grnData)
                continue
              }
              
              // Log success
              if (grnResult && grnResult.length > 0) {
                console.log(`✅ GRN ${grn.grnNumber || grn.id} synced to Supabase`)
              } else {
                console.warn(`⚠️ GRN ${grn.grnNumber || grn.id} sync returned no result`)
              }
              
              // Handle goods received items in normalized table
              if (grn.items && grn.items.length > 0) {
                // CRITICAL: Delete existing items first to prevent duplicates
                const { error: deleteError } = await supabase
                  .from('goods_received_items')
                  .delete()
                  .eq('grn_id', grn.id)
                
                if (deleteError && deleteError.message) {
                  swarn(`⚠️ Failed to clear old GRN items for ${grn.grnNumber || grn.id}:`, deleteError.message)
                }
                
                const itemsData = grn.items.map((item) => {
                  // Validate product_id - must be a valid UUID or null
                  let productId = item.productId || item.id || null
                  if (productId && !isValidUUID(productId)) {
                    swarn(`⚠️ GRN item has invalid product_id: ${productId} - setting to null`)
                    productId = null
                  }
                  
                  return {
                    admin_id: adminId, // Required for RLS!
                    grn_id: grn.id,
                    product_id: productId,
                    product_name: item.productName || item.name || 'Unknown Product',
                    quantity_ordered: item.orderedQuantity || 0,
                    quantity_received: item.receivedQuantity || 0,
                    unit_price: item.unitPrice || item.costPrice || item.price || 0,
                    created_at: new Date().toISOString(),
                  }
                })
                
                // Use insert instead of upsert since we just deleted all items
                const { error: itemsError } = await supabase
                  .from('goods_received_items')
                  .insert(itemsData)
                
                if (itemsError && itemsError.message) {
                  console.error(`❌ GRN items sync failed for ${grn.grnNumber || grn.id}:`, itemsError.message)
                } else {
                  slog(`✅ GRN ${grn.grnNumber || grn.id} items synced (${grn.items.length} items)`)
                }
              }
            }
          } else {
            // Simple tables: inventory, suppliers, customers, etc.
            // Filter out old numeric IDs - only sync UUIDs
            const validItems = items.filter(item => isValidUUID(item.id))
            const skippedItems = items.filter(item => !isValidUUID(item.id))
            
            // Skip legacy numeric IDs silently
            
            // Use simple upsert for all valid UUID items
            const allowedFields = TABLE_CORE_FIELDS[tableName] || []
            
            const itemsData = validItems.map(item => {
              const data = keysToSnakeCase(item)
              
              // Filter to only allowed fields if whitelist exists
              const filteredData = allowedFields.length > 0
                ? Object.fromEntries(
                    Object.entries(data).filter(([key]) => 
                      allowedFields.includes(key) || key === 'id' || key === 'admin_id' || key === 'created_at' || key === 'updated_at' || key === 'deleted_at'
                    )
                  )
                : data
              
              // Clean empty strings to null for date/uuid fields
              // CRITICAL: Only clean fields that exist in filteredData - don't create new fields!
              const cleanedData = { ...filteredData }
              const dateFields = ['order_date', 'expected_delivery_date', 'expense_date', 'payment_date', 'received_date', 'loan_date', 'loan_due_date', 'cancelled_at', 'cancellation_requested_at']
              const uuidFields = ['supplier_id', 'customer_id', 'product_id', 'inventory_id', 'purchase_order_id', 'branch_id', 'created_by', 'cancelled_by_user_id', 'recorded_by', 'adjusted_by', 'user_id']

              if ('recorded_by' in cleanedData) {
                const fallbackRecordedBy = item.recordedById || item.recorded_by || item.createdBy || item.userId || null
                cleanedData.recorded_by = isValidUUID(fallbackRecordedBy) ? fallbackRecordedBy : null
              }
              
              dateFields.forEach(field => {
                if (field in cleanedData && (cleanedData[field] === '' || cleanedData[field] === undefined)) {
                  cleanedData[field] = null
                }
              })
              uuidFields.forEach(field => {
                if (field in cleanedData && (cleanedData[field] === '' || cleanedData[field] === undefined || (cleanedData[field] !== null && !isValidUUID(cleanedData[field])))) {
                  cleanedData[field] = null
                }
              })
              // SKU/barcode: NOT NULL + UNIQUE in DB — use item ID as fallback to satisfy both constraints
              if ('sku' in cleanedData && (!cleanedData.sku || cleanedData.sku === '')) {
                cleanedData.sku = cleanedData.id || item.id || crypto.randomUUID()
              }
              if ('barcode' in cleanedData && (!cleanedData.barcode || cleanedData.barcode === '')) {
                cleanedData.barcode = null
              }
              
              return {
                ...cleanedData,
                admin_id: adminId,
                created_at: item.createdAt || item.created_at || new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }
            })

            // Prevent poison retries for supplier payments with unrecoverable required fields.
            // Keep records local-first, but skip invalid cloud writes that would always 400.
            const upsertItems = tableName === 'supplier_payments'
              ? itemsData.filter((syncItem) => {
                  const issues = []

                  if (!isValidUUID(syncItem.supplier_id)) issues.push('supplier_id')

                  const amount = Number(syncItem.amount)
                  if (!Number.isFinite(amount) || amount <= 0) issues.push('amount')
                  else syncItem.amount = amount

                  if (!syncItem.payment_date || Number.isNaN(Date.parse(syncItem.payment_date))) {
                    issues.push('payment_date')
                  } else {
                    syncItem.payment_date = new Date(syncItem.payment_date).toISOString().split('T')[0]
                  }

                  if (!isValidUUID(syncItem.admin_id)) issues.push('admin_id')

                  if (issues.length > 0) {
                    swarn(`⚠️ supplierPayments: skipping cloud sync for ${syncItem.id} (invalid: ${issues.join(', ')})`)
                    return false
                  }
                  return true
                })
              : itemsData

            if (tableName === 'supplier_payments' && upsertItems.length === 0 && itemsData.length > 0) {
              swarn('⚠️ supplierPayments: no valid records ready for cloud sync (kept locally)')
              continue
            }
            
            const { error: upsertError } = await supabase
              .from(tableName)
              .upsert(upsertItems, { onConflict: 'id' })
            
            // If batch fails due to unique constraint (e.g. SKU), retry individually with merge
            if (upsertError && upsertError.message) {
              if (upsertError.code === '23505') {
                console.warn(`⚠️ ${storeName} batch upsert hit unique constraint, syncing individually...`)
                let successCount = 0
                for (const item of upsertItems) {
                  // Try normal upsert first
                  const { error: singleError } = await supabase
                    .from(tableName)
                    .upsert(item, { onConflict: 'id' })
                  if (singleError && singleError.code === '23505') {
                    // SKU conflict: find existing row by sku and update it instead
                    if (item.sku && tableName === 'inventory') {
                      const { error: updateError } = await supabase
                        .from(tableName)
                        .update({ quantity: item.quantity, cost_price: item.cost_price, selling_price: item.selling_price, updated_at: item.updated_at })
                        .eq('sku', item.sku)
                        .eq('admin_id', item.admin_id)
                      if (!updateError) { successCount++; continue }
                      console.error(`❌ ${storeName} SKU update failed for ${item.sku}:`, updateError.message)
                    } else {
                      console.error(`❌ ${storeName} individual sync failed for ${item.id}:`, singleError.message)
                    }
                  } else if (singleError) {
                    console.error(`❌ ${storeName} individual sync failed for ${item.id}:`, singleError.message)
                  } else {
                    successCount++
                  }
                }
                if (successCount > 0) slog(`✅ Synced ${successCount}/${upsertItems.length} ${storeName} (individual)`)
              } else {
                console.error(`❌ ${storeName} sync failed:`, upsertError.message)
                // RETRY: For UUID validation errors, sanitize bad UUID values and retry individually.
                // This handles records where a non-UUID value (e.g., user display name "Mitchel")
                // was stored in a UUID column (e.g., recorded_by) before source-side validation
                // was added. Pre-processing already handles new records; this catches any that slip through.
                if (upsertError.message && upsertError.message.includes('invalid input syntax for type uuid')) {
                  swarn(`⚠️ ${storeName}: UUID validation error — retrying with sanitized fields...`)
                  const retryUuidFields = ['supplier_id', 'customer_id', 'product_id', 'inventory_id',
                    'purchase_order_id', 'branch_id', 'created_by', 'cancelled_by_user_id',
                    'recorded_by', 'adjusted_by', 'user_id']
                  let retrySynced = 0
                  for (const syncItem of upsertItems) {
                    const sanitized = { ...syncItem }
                    retryUuidFields.forEach(f => {
                      if (f in sanitized && sanitized[f] !== null && sanitized[f] !== undefined && !isValidUUID(sanitized[f])) {
                        sanitized[f] = null
                      }
                    })
                    const { error: retryErr } = await supabase
                      .from(tableName)
                      .upsert(sanitized, { onConflict: 'id' })
                    if (!retryErr) {
                      retrySynced++
                    } else {
                      console.error(`❌ ${storeName} sanitized retry failed for ${syncItem.id}:`, retryErr.message)
                    }
                  }
                  if (retrySynced > 0) slog(`✅ ${storeName} sanitized retry synced ${retrySynced}/${upsertItems.length} records`)
                }
              }
            } else if (upsertItems.length > 0) {
              slog(`✅ Synced ${upsertItems.length} ${storeName}`)
            }
          }
        } catch (err) {
          console.error(`❌ ${storeName} sync exception:`, {
            message: err.message,
            stack: err.stack,
            fullError: err
          })
        }
      }
      
      slog('✅ Background Supabase sync complete')
      
      // Dispatch event to notify all listeners that Supabase sync is done
      // This allows other tabs/windows to refresh their data
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('supabaseSyncComplete', { 
          detail: { 
            adminId, 
            stores: Object.keys(dataObject).filter(k => k !== 'settings' && k !== 'lastSync'),
            timestamp: Date.now(),
            source: 'hybridStorage'
          } 
        }))
      }
    }

export { fetchPOItemsFromSupabase, fetchGRNItemsFromSupabase, fetchTransactionItemsFromSupabase }

export default {
  readAll: hybridReadAll,
  create: hybridCreate,
  update: hybridUpdate,
  delete: hybridDelete,
  setMode: setStorageMode,
  getMode: getStorageMode,
  readAllSharedData: hybridReadAllSharedData,
  writeAllSharedData: hybridWriteAllSharedData,
}
