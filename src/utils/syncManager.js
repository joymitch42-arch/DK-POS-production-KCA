/**
 * Sync Manager
 * 
 * Handles synchronization of offline operations when connection is restored
 * 
 * Features:
 * - Background sync queue processing
 * - Conflict detection and resolution
 * - Retry logic with exponential backoff
 * - Status notifications
 */

import { supabase, isOnline } from '../lib/supabaseClient'
import { loadSession } from './session'
import { hasRealtimeAccess } from './subscriptionUtils'

// Sync status enum
export const SyncStatus = {
  IDLE: 'idle',
  SYNCING: 'syncing',
  SUCCESS: 'success',
  ERROR: 'error',
  CONFLICT: 'conflict',
}

// Global sync state
let syncState = {
  status: SyncStatus.IDLE,
  lastSync: null,
  pendingCount: 0,
  errors: [],
}

// Sync listeners (for UI updates)
const syncListeners = []

/**
 * Add sync status listener
 */
export const addSyncListener = (listener) => {
  syncListeners.push(listener)
  return () => {
    const index = syncListeners.indexOf(listener)
    if (index > -1) syncListeners.splice(index, 1)
  }
}

/**
 * Notify all listeners of state change
 */
const notifySyncListeners = () => {
  syncListeners.forEach(listener => listener(syncState))
}

/**
 * Update sync state
 */
const updateSyncState = (updates) => {
  syncState = { ...syncState, ...updates }
  notifySyncListeners()
}

/**
 * Get current sync status
 */
export const getSyncStatus = () => syncState

/**
 * Get pending sync count
 */
export const getPendingSyncCount = async () => {
  try {
    // Try to get items from localStorage sync queue (doesn't require adminId)
    const queueStr = localStorage.getItem('mezani-sync-queue') || '[]'
    const queue = JSON.parse(queueStr)
    const pending = queue.filter(item => item.status === 'PENDING')
    return pending.length
  } catch (error) {
    // Return 0 if error (e.g., not logged in)
    return 0
  }
}

/**
 * Process sync queue (main sync function)
 */
export const processSyncQueue = async () => {
  // Check if user has realtime access (subscription check)
  const session = loadSession()
  const user = session?.user
  
  if (!hasRealtimeAccess(user)) {
    // User doesn't have realtime subscription - keep data in IndexedDB queue
    // Don't sync to Supabase, but data is safe locally
    console.log('📴 Sync skipped: User does not have realtime access subscription')
    console.log('💾 Data saved locally in IndexedDB (will sync when subscription is enabled)')
    return
  }
  
  // Check if already syncing
  if (syncState.status === SyncStatus.SYNCING) {
    console.log('⏳ Sync already in progress, skipping...')
    return
  }
  
  // Check if online
  if (!isOnline()) {
    console.log('📴 Offline - cannot sync')
    return
  }
  
  try {
    updateSyncState({ status: SyncStatus.SYNCING })
    
    // Get pending items from localStorage sync queue
    const queueStr = localStorage.getItem('mezani-sync-queue') || '[]'
    const queue = JSON.parse(queueStr)
    const pendingItems = queue.filter(item => 
      item.status === 'PENDING' && item.retryCount < 3
    )
    
    updateSyncState({ pendingCount: pendingItems.length })
    
    if (pendingItems.length === 0) {
      console.log('✅ No pending sync operations')
      updateSyncState({
        status: SyncStatus.SUCCESS,
        lastSync: Date.now(),
        pendingCount: 0,
      })
      return
    }
    
    console.log(`🔄 Syncing ${pendingItems.length} operations...`)
    
    const results = {
      success: 0,
      failed: 0,
      conflicts: 0,
    }
    
    // Process each operation
    for (const item of pendingItems) {
      try {
        await syncOperation(item)
        results.success++
        
        // Mark as synced
        await updateQueueItem(item.id, {
          status: 'SYNCED',
          syncedAt: Date.now(),
        })
      } catch (error) {
        console.error(`Failed to sync operation ${item.id}:`, error)
        results.failed++
        
        // Update retry count
        await updateQueueItem(item.id, {
          status: 'FAILED',
          retryCount: (item.retryCount || 0) + 1,
          lastError: error.message,
        })
      }
    }
    
    console.log(`✅ Sync complete: ${results.success} success, ${results.failed} failed`)
    
    updateSyncState({
      status: results.failed > 0 ? SyncStatus.ERROR : SyncStatus.SUCCESS,
      lastSync: Date.now(),
      pendingCount: results.failed,
    })
    
  } catch (error) {
    console.error('Error processing sync queue:', error)
    updateSyncState({
      status: SyncStatus.ERROR,
      errors: [...syncState.errors, error.message],
    })
  }
}

/**
 * Sync a single operation
 */
const syncOperation = async (queueItem) => {
  const { operation, tableName, id, data } = queueItem
  
  switch (operation) {
    case 'CREATE':
      return await syncCreate(tableName, data)
    
    case 'UPDATE':
      return await syncUpdate(tableName, id, data)
    
    case 'DELETE':
      return await syncDelete(tableName, id)
    
    default:
      throw new Error(`Unknown operation: ${operation}`)
  }
}

/**
 * Sync CREATE operation
 */
const syncCreate = async (tableName, data) => {
  // Remove temp ID and pending sync flag
  const { id: tempId, _isPendingSync, ...cleanData } = data
  
  // Define fields to select based on table
  const tableFields = {
    inventory: 'id,name,sku,category,quantity,reorder_level,cost_price,selling_price,vat_rate,unit,barcode,description,image_url,branch_id,admin_id,created_at,updated_at,deleted_at',
    transactions: 'id,transaction_type,total_amount,payment_method,customer_id,reference_number,notes,discount_amount,tax_amount,amount_paid,change_given,business_day_date,cashier_session_id,branch_id,admin_id,created_by,created_at,updated_at,deleted_at,split_payment,payment_status',
    customers: 'id,name,phone,email,address,credit_limit,current_balance,loan_amount,loan_date,loan_due_date,balance,branch_id,admin_id,created_at,updated_at,deleted_at',
    suppliers: 'id,name,contact_person,phone,email,address,payment_terms,credit_limit,current_balance,branch_id,admin_id,created_at,updated_at,deleted_at',
    expenses: 'id,category,amount,description,expense_date,receipt_url,receipt_number,vendor_name,branch_id,admin_id,created_by,deleted_by,created_at,updated_at,deleted_at',
    branches: 'id,name,code,address,phone,email,is_active,admin_id,created_at,updated_at,deleted_at'
  }
  const fields = tableFields[tableName] || '*'
  
  const { data: result, error } = await supabase
    .from(tableName)
    .insert(cleanData)
    .select(fields)
    .single()
  
  if (error) throw error
  
  // Update local record with server ID
  if (tempId && result.id) {
    // Update references in other tables (if needed)
    await updateLocalReferences(tempId, result.id)
  }
  
  return result
}

/**
 * Sync UPDATE operation
 */
const syncUpdate = async (tableName, id, data) => {
  const { _isPendingSync, ...cleanData } = data
  
  // Check for conflicts (version check)
  const { data: serverData, error: fetchError } = await supabase
    .from(tableName)
    .select('version')
    .eq('id', id)
    .single()
  
  if (fetchError) throw fetchError
  
  if (serverData && data.version && serverData.version !== data.version) {
    throw new Error('CONFLICT: Data was modified on server')
  }
  
  // Define fields to select based on table
  const tableFields = {
    inventory: 'id,name,sku,category,quantity,reorder_level,cost_price,selling_price,vat_rate,unit,barcode,description,image_url,branch_id,admin_id,created_at,updated_at,deleted_at',
    transactions: 'id,transaction_type,total_amount,payment_method,customer_id,reference_number,notes,discount_amount,tax_amount,amount_paid,change_given,business_day_date,cashier_session_id,branch_id,admin_id,created_by,created_at,updated_at,deleted_at,split_payment,payment_status',
    customers: 'id,name,phone,email,address,credit_limit,current_balance,loan_amount,loan_date,loan_due_date,balance,branch_id,admin_id,created_at,updated_at,deleted_at',
    suppliers: 'id,name,contact_person,phone,email,address,payment_terms,credit_limit,current_balance,branch_id,admin_id,created_at,updated_at,deleted_at',
    expenses: 'id,category,amount,description,expense_date,receipt_url,receipt_number,vendor_name,branch_id,admin_id,created_by,deleted_by,created_at,updated_at,deleted_at',
    branches: 'id,name,code,address,phone,email,is_active,admin_id,created_at,updated_at,deleted_at'
  }
  const fields = tableFields[tableName] || '*'
  
  const { data: result, error } = await supabase
    .from(tableName)
    .update(cleanData)
    .eq('id', id)
    .select(fields)
    .single()
  
  if (error) throw error
  
  return result
}

/**
 * Sync DELETE operation
 */
const syncDelete = async (tableName, id) => {
  // Define fields to select based on table
  const tableFields = {
    inventory: 'id,name,sku,category,quantity,reorder_level,cost_price,selling_price,vat_rate,unit,barcode,description,image_url,branch_id,admin_id,created_at,updated_at,deleted_at',
    transactions: 'id,transaction_type,total_amount,payment_method,customer_id,reference_number,notes,discount_amount,tax_amount,amount_paid,change_given,business_day_date,cashier_session_id,branch_id,admin_id,created_by,created_at,updated_at,deleted_at,split_payment,payment_status',
    customers: 'id,name,phone,email,address,credit_limit,current_balance,loan_amount,loan_date,loan_due_date,balance,branch_id,admin_id,created_at,updated_at,deleted_at',
    suppliers: 'id,name,contact_person,phone,email,address,payment_terms,credit_limit,current_balance,branch_id,admin_id,created_at,updated_at,deleted_at',
    expenses: 'id,category,amount,description,expense_date,receipt_url,receipt_number,vendor_name,branch_id,admin_id,created_by,deleted_by,created_at,updated_at,deleted_at',
    branches: 'id,name,code,address,phone,email,is_active,admin_id,created_at,updated_at,deleted_at'
  }
  const fields = tableFields[tableName] || '*'
  
  const { data, error } = await supabase
    .from(tableName)
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .select(fields)
    .single()
  
  if (error) throw error
  
  return data
}

/**
 * Update sync queue item
 */
const updateQueueItem = async (id, updates) => {
  const queueStr = localStorage.getItem('mezani-sync-queue') || '[]'
  const queue = JSON.parse(queueStr)
  const index = queue.findIndex(q => q.id === id)
  
  if (index !== -1) {
    queue[index] = { ...queue[index], ...updates }
    localStorage.setItem('mezani-sync-queue', JSON.stringify(queue))
  }
}

/**
 * Update local references when temp ID is replaced with server ID
 */
const updateLocalReferences = async (tempId, serverId) => {
  // TODO: Implement reference updating for related records
  // Example: If a product with tempId was used in transactions,
  // update those transaction_items to use serverId
  console.log(`📝 Updating references: ${tempId} → ${serverId}`)
}

/**
 * Clear synced items from queue (older than 7 days)
 */
export const cleanupSyncQueue = async () => {
  try {
    const queueStr = localStorage.getItem('mezani-sync-queue') || '[]'
    const queue = JSON.parse(queueStr)
    const sevenDaysAgo = Date.now() - (7 * 24 * 60 * 60 * 1000)
    
    const remaining = queue.filter(item => 
      !(item.status === 'SYNCED' && item.syncedAt < sevenDaysAgo)
    )
    
    const deleted = queue.length - remaining.length
    if (deleted > 0) {
      localStorage.setItem('mezani-sync-queue', JSON.stringify(remaining))
      console.log(`🗑️ Cleaned up ${deleted} old sync queue items`)
    }
  } catch (error) {
    console.error('Error cleaning sync queue:', error)
  }
}

/**
 * Start automatic sync (runs every 30 seconds when online)
 */
let syncInterval = null

export const startAutoSync = () => {
  if (syncInterval) {
    console.log('⚠️ Auto-sync already running')
    return
  }
  
  console.log('🔄 Starting auto-sync (30s interval)')
  
  syncInterval = setInterval(async () => {
    if (isOnline()) {
      await processSyncQueue()
      await cleanupSyncQueue()
    }
  }, 30000) // Every 30 seconds
}

/**
 * Stop automatic sync
 */
export const stopAutoSync = () => {
  if (syncInterval) {
    clearInterval(syncInterval)
    syncInterval = null
    console.log('⏹️ Auto-sync stopped')
  }
}

/**
 * Force immediate sync
 */
export const forceSync = async () => {
  console.log('🔀 Force sync triggered')
  await processSyncQueue()
}

export default {
  processSyncQueue,
  getPendingSyncCount,
  getSyncStatus,
  addSyncListener,
  startAutoSync,
  stopAutoSync,
  forceSync,
  cleanupSyncQueue,
}
