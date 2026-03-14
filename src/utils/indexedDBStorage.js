/**
 * IndexedDB Storage Layer
 * Provides admin-isolated storage for POS data with support for large datasets
 * Designed to handle 5000-10000+ products and transactions efficiently
 */

const DB_NAME = 'KeroteWhiskeyBalletPOS'
// IMPORTANT: Only increment DB_VERSION when you need to add new stores or indexes
// Never decrement or reset this version - it will delete all user data!
// Current version history:
// v1: Initial schema
// v2: Added soft delete (deletedAt indexes)
// v3: Data preservation improvements
// v4: Branding updates and database stability fixes
const DB_VERSION = 4

// Cached database connection (singleton pattern for efficiency)
let cachedDB = null
let dbInitPromise = null

// Verbose logging helper
function isVerboseEnabled() {
  if (typeof window === 'undefined') return false
  return localStorage.getItem('kerote-verbose-logs') === 'true'
}
const slog = (...args) => { if (isVerboseEnabled()) console.log(...args) }

// Object store names
const STORES = {
  INVENTORY: 'inventory',
  TRANSACTIONS: 'transactions',
  SUPPLIERS: 'suppliers',
  PURCHASE_ORDERS: 'purchaseOrders',
  GOODS_RECEIVED_NOTES: 'goodsReceivedNotes',
  SUPPLIER_PAYMENTS: 'supplierPayments',
  STOCK_ADJUSTMENTS: 'stockAdjustments',
  CUSTOMERS: 'customers',
  EXPENSES: 'expenses',
  SETTINGS: 'settings'
}

/**
 * Initialize IndexedDB database with all required object stores
 * Uses singleton pattern - only opens DB once and reuses connection
 */
const initDB = () => {
  // Return cached connection if available
  if (cachedDB) {
    return Promise.resolve(cachedDB)
  }
  
  // If initialization is in progress, wait for it
  if (dbInitPromise) {
    return dbInitPromise
  }
  
  // Start new initialization
  dbInitPromise = new Promise((resolve, reject) => {
    // Check if IndexedDB is available
    if (typeof indexedDB === 'undefined') {
      console.error('❌ IndexedDB is not available in this environment')
      reject(new Error('IndexedDB not available'))
      return
    }

    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)

      request.onerror = () => {
        console.error('❌ IndexedDB initialization failed:', request.error)
        dbInitPromise = null // Reset so it can be retried
        reject(request.error)
      }

      request.onsuccess = () => {
        console.log('✅ IndexedDB initialized successfully')
        cachedDB = request.result
        
        // Handle connection close (browser tab closed, etc.)
        cachedDB.onclose = () => {
          console.log('📦 IndexedDB connection closed')
          cachedDB = null
          dbInitPromise = null
        }
        
        resolve(cachedDB)
      }

      request.onupgradeneeded = (event) => {
      const db = event.target.result
      const oldVersion = event.oldVersion
      console.log(`📦 Upgrading IndexedDB from version ${oldVersion} to ${DB_VERSION}...`)

      // Create object stores with admin isolation
      // Each store uses compound key: [adminId, id] for admin isolation
      
      // Inventory store - products/items
      let inventoryStore
      if (!db.objectStoreNames.contains(STORES.INVENTORY)) {
        inventoryStore = db.createObjectStore(STORES.INVENTORY, { keyPath: ['adminId', 'id'] })
        inventoryStore.createIndex('adminId', 'adminId', { unique: false })
        inventoryStore.createIndex('sku', ['adminId', 'sku'], { unique: false })
        inventoryStore.createIndex('barcode', ['adminId', 'barcode'], { unique: false })
        inventoryStore.createIndex('category', ['adminId', 'category'], { unique: false })
        console.log('✅ Created inventory store')
      } else if (oldVersion < 2) {
        inventoryStore = event.target.transaction.objectStore(STORES.INVENTORY)
      }
      
      // Add deletedAt index for soft delete (version 2+)
      if (oldVersion < 2 && inventoryStore && !inventoryStore.indexNames.contains('deletedAt')) {
        inventoryStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to inventory store')
      }

      // Transactions store
      let transactionsStore
      if (!db.objectStoreNames.contains(STORES.TRANSACTIONS)) {
        transactionsStore = db.createObjectStore(STORES.TRANSACTIONS, { keyPath: ['adminId', 'id'] })
        transactionsStore.createIndex('adminId', 'adminId', { unique: false })
        transactionsStore.createIndex('date', ['adminId', 'date'], { unique: false })
        transactionsStore.createIndex('paymentStatus', ['adminId', 'paymentStatus'], { unique: false })
        transactionsStore.createIndex('paymentMethod', ['adminId', 'paymentMethod'], { unique: false })
        console.log('✅ Created transactions store')
      } else if (oldVersion < 2) {
        transactionsStore = event.target.transaction.objectStore(STORES.TRANSACTIONS)
      }
      
      if (oldVersion < 2 && transactionsStore && !transactionsStore.indexNames.contains('deletedAt')) {
        transactionsStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to transactions store')
      }

      // Suppliers store
      let suppliersStore
      if (!db.objectStoreNames.contains(STORES.SUPPLIERS)) {
        suppliersStore = db.createObjectStore(STORES.SUPPLIERS, { keyPath: ['adminId', 'id'] })
        suppliersStore.createIndex('adminId', 'adminId', { unique: false })
        suppliersStore.createIndex('name', ['adminId', 'name'], { unique: false })
        console.log('✅ Created suppliers store')
      } else if (oldVersion < 2) {
        suppliersStore = event.target.transaction.objectStore(STORES.SUPPLIERS)
      }
      
      if (oldVersion < 2 && suppliersStore && !suppliersStore.indexNames.contains('deletedAt')) {
        suppliersStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to suppliers store')
      }

      // Purchase Orders store
      let poStore
      if (!db.objectStoreNames.contains(STORES.PURCHASE_ORDERS)) {
        poStore = db.createObjectStore(STORES.PURCHASE_ORDERS, { keyPath: ['adminId', 'id'] })
        poStore.createIndex('adminId', 'adminId', { unique: false })
        poStore.createIndex('status', ['adminId', 'status'], { unique: false })
        console.log('✅ Created purchase orders store')
      } else if (oldVersion < 2) {
        poStore = event.target.transaction.objectStore(STORES.PURCHASE_ORDERS)
      }
      
      if (oldVersion < 2 && poStore && !poStore.indexNames.contains('deletedAt')) {
        poStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to purchase orders store')
      }

      // Goods Received Notes store
      let grnStore
      if (!db.objectStoreNames.contains(STORES.GOODS_RECEIVED_NOTES)) {
        grnStore = db.createObjectStore(STORES.GOODS_RECEIVED_NOTES, { keyPath: ['adminId', 'id'] })
        grnStore.createIndex('adminId', 'adminId', { unique: false })
        console.log('✅ Created goods received notes store')
      } else if (oldVersion < 2) {
        grnStore = event.target.transaction.objectStore(STORES.GOODS_RECEIVED_NOTES)
      }
      
      if (oldVersion < 2 && grnStore && !grnStore.indexNames.contains('deletedAt')) {
        grnStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to goods received notes store')
      }

      // Supplier Payments store
      let paymentsStore
      if (!db.objectStoreNames.contains(STORES.SUPPLIER_PAYMENTS)) {
        paymentsStore = db.createObjectStore(STORES.SUPPLIER_PAYMENTS, { keyPath: ['adminId', 'id'] })
        paymentsStore.createIndex('adminId', 'adminId', { unique: false })
        console.log('✅ Created supplier payments store')
      } else if (oldVersion < 2) {
        paymentsStore = event.target.transaction.objectStore(STORES.SUPPLIER_PAYMENTS)
      }
      
      if (oldVersion < 2 && paymentsStore && !paymentsStore.indexNames.contains('deletedAt')) {
        paymentsStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to supplier payments store')
      }

      // Stock Adjustments store
      let adjustmentsStore
      if (!db.objectStoreNames.contains(STORES.STOCK_ADJUSTMENTS)) {
        adjustmentsStore = db.createObjectStore(STORES.STOCK_ADJUSTMENTS, { keyPath: ['adminId', 'id'] })
        adjustmentsStore.createIndex('adminId', 'adminId', { unique: false })
        console.log('✅ Created stock adjustments store')
      } else if (oldVersion < 2) {
        adjustmentsStore = event.target.transaction.objectStore(STORES.STOCK_ADJUSTMENTS)
      }
      
      if (oldVersion < 2 && adjustmentsStore && !adjustmentsStore.indexNames.contains('deletedAt')) {
        adjustmentsStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to stock adjustments store')
      }

      // Customers store
      let customersStore
      if (!db.objectStoreNames.contains(STORES.CUSTOMERS)) {
        customersStore = db.createObjectStore(STORES.CUSTOMERS, { keyPath: ['adminId', 'id'] })
        customersStore.createIndex('adminId', 'adminId', { unique: false })
        customersStore.createIndex('phone', ['adminId', 'phone'], { unique: false })
        console.log('✅ Created customers store')
      } else if (oldVersion < 2) {
        customersStore = event.target.transaction.objectStore(STORES.CUSTOMERS)
      }
      
      if (oldVersion < 2 && customersStore && !customersStore.indexNames.contains('deletedAt')) {
        customersStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to customers store')
      }

      // Expenses store
      let expensesStore
      if (!db.objectStoreNames.contains(STORES.EXPENSES)) {
        expensesStore = db.createObjectStore(STORES.EXPENSES, { keyPath: ['adminId', 'id'] })
        expensesStore.createIndex('adminId', 'adminId', { unique: false })
        expensesStore.createIndex('date', ['adminId', 'date'], { unique: false })
        console.log('✅ Created expenses store')
      } else if (oldVersion < 2) {
        expensesStore = event.target.transaction.objectStore(STORES.EXPENSES)
      }
      
      if (oldVersion < 2 && expensesStore && !expensesStore.indexNames.contains('deletedAt')) {
        expensesStore.createIndex('deletedAt', ['adminId', 'deletedAt'], { unique: false })
        console.log('✅ Added deletedAt index to expenses store')
      }

      // Settings store (per admin)
      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        const settingsStore = db.createObjectStore(STORES.SETTINGS, { keyPath: 'adminId' })
        console.log('✅ Created settings store')
      }

      console.log('✅ All IndexedDB stores created successfully')
      }
    } catch (error) {
      console.error('❌ Exception opening IndexedDB:', error)
      dbInitPromise = null // Reset so it can be retried
      reject(error)
    }
  })
  
  return dbInitPromise
}

/**
 * Close the cached database connection
 * Call this on logout to ensure clean state
 */
const closeDB = () => {
  if (cachedDB) {
    try {
      cachedDB.close()
    } catch (e) {
      // Connection might already be closed
    }
    cachedDB = null
    dbInitPromise = null
    console.log('📦 IndexedDB connection closed')
  }
}

/**
 * Check if the cached DB connection is still valid
 */
const isDBConnectionValid = () => {
  if (!cachedDB) return false
  
  try {
    // Try to access objectStoreNames - this will throw if connection is closing/closed
    const storeNames = cachedDB.objectStoreNames
    return storeNames.length > 0
  } catch (e) {
    return false
  }
}

/**
 * Get database connection with retry logic
 * Automatically reconnects if connection was closed
 */
const getDB = async () => {
  // Check if cached connection is still valid
  if (cachedDB && !isDBConnectionValid()) {
    console.log('📦 IndexedDB connection was closed, reconnecting...')
    cachedDB = null
    dbInitPromise = null
  }
  
  try {
    return await initDB()
  } catch (error) {
    // Clear cache on error so next call can retry
    cachedDB = null
    dbInitPromise = null
    console.error('❌ Failed to get DB connection:', error)
    throw error
  }
}

/**
 * Add or update a single item in a store
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 * @param {object} data - Data to store (must have 'id' property for compound-key stores)
 */
const putItem = async (storeName, adminId, data) => {
  // Validate adminId first
  if (adminId === undefined || adminId === null || adminId === '') {
    const error = new Error(`Invalid adminId: ${adminId} for store ${storeName}`)
    console.error('❌ putItem: Invalid adminId', { storeName, adminId, data })
    throw error
  }
  
  const db = await getDB()
  
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction([storeName], 'readwrite')
      const store = transaction.objectStore(storeName)
      
      // Add adminId to the data
      const dataWithAdmin = { ...data, adminId }
      
      // Validate key for compound-key stores
      if (storeName !== STORES.SETTINGS && !dataWithAdmin.id) {
        const error = new Error(`Data must have 'id' property for ${storeName} store`)
        console.error('❌ putItem validation failed:', error.message, dataWithAdmin)
        reject(error)
        return
      }
      
      const request = store.put(dataWithAdmin)
      
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
      
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error)
    } catch (error) {
      // If transaction creation fails, invalidate cached connection
      cachedDB = null
      dbInitPromise = null
      reject(error)
    }
  })
}

/**
 * Add multiple items in a batch (optimized for large datasets)
 * IMPORTANT: This function REPLACES all items for the admin in the store
 * It clears existing data first to ensure deleted items are removed
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 * @param {array} items - Array of items to store
 */
const putBatch = async (storeName, adminId, items) => {
  // Validate adminId first
  if (adminId === undefined || adminId === null || adminId === '') {
    const error = new Error(`Invalid adminId: ${adminId} for store ${storeName}`)
    console.error('❌ putBatch: Invalid adminId', { storeName, adminId, itemCount: items?.length })
    throw error
  }
  
  let db
  try {
    db = await getDB()
  } catch (error) {
    console.error(`❌ Failed to open database for putBatch:`, error)
    throw new Error(`Database connection failed: ${error.message}`)
  }
  
  // Only log when actually saving items
  if (items.length > 0) {
    // Throttle logging to prevent console spam - only log if items changed
    const logKey = `idb-log-${storeName}-${adminId}`
    const lastLogCount = parseInt(sessionStorage.getItem(logKey) || '0')
    if (items.length !== lastLogCount) {
      console.log(`💾 IndexedDB: Saving ${items.length} ${storeName}`)
      sessionStorage.setItem(logKey, items.length.toString())
    }
  }
  
  return new Promise((resolve, reject) => {
    try {
      // Verify store exists
      if (!db.objectStoreNames.contains(storeName)) {
        const error = new Error(`Store "${storeName}" does not exist in database`)
        console.error(`❌ ${error.message}`)
        reject(error)
        return
      }

      const transaction = db.transaction([storeName], 'readwrite')
      const store = transaction.objectStore(storeName)
      
      // Verify index exists
      if (!store.indexNames.contains('adminId')) {
        const error = new Error(`Index "adminId" does not exist in store "${storeName}"`)
        console.error(`❌ ${error.message}`)
        reject(error)
        return
      }
      
      const index = store.index('adminId')
      
      let deleteCount = 0
      let successCount = 0
      let errorCount = 0
      let clearingComplete = false
      
      // STEP 1: Clear all existing items for this admin using cursor
      const clearRequest = index.openCursor(adminId)
      
      clearRequest.onsuccess = (event) => {
        try {
          const cursor = event.target.result
          if (cursor) {
            // Still have items to delete
            cursor.delete()
            deleteCount++
            cursor.continue() // Move to next item
          } else {
            // Cursor reached the end - clearing is complete
            clearingComplete = true
            // Only log deletions if more than 5 items were cleared (reduce spam for incremental updates)
            if (deleteCount > 5) {
              console.log(`🧹 IndexedDB: Cleared ${deleteCount} old ${storeName}`)
            }
            
            // STEP 2: Now that clearing is done, add all new items
            // Filter out items with invalid or missing IDs (required for compound key)
            const validItems = items.filter(item => {
              if (item.id === null || item.id === undefined || item.id === '') {
                console.warn(`⚠️ Skipping item in ${storeName} with invalid id:`, item)
                errorCount++
                return false
              }
              return true
            })
            
            if (validItems.length < items.length) {
              console.warn(`⚠️ Filtered out ${items.length - validItems.length} items with invalid IDs from ${storeName}`)
            }
            
            for (const item of validItems) {
              const dataWithAdmin = { ...item, adminId }
              const putRequest = store.put(dataWithAdmin)
              
              putRequest.onsuccess = () => successCount++
              putRequest.onerror = () => {
                errorCount++
                console.error(`❌ Error saving item to ${storeName}:`, putRequest.error, 'Item:', item)
              }
            }
          }
        } catch (error) {
          console.error(`❌ Error in cursor handler:`, error)
          cachedDB = null
          dbInitPromise = null
          reject(error)
        }
      }
      
      clearRequest.onerror = () => {
        console.error(`❌ Error clearing ${storeName} for adminId ${adminId}:`, clearRequest.error)
        reject(clearRequest.error)
      }
      
      transaction.oncomplete = () => {
        // Only log completion when items were actually saved (verbose mode only)
        if (successCount > 0) {
          slog(`✅ IndexedDB: Saved ${successCount} ${storeName}`)
        }
        resolve({ success: successCount, errors: errorCount, total: items.length, deleted: deleteCount })
      }
      
      transaction.onerror = () => {
        console.error(`❌ Transaction error in ${storeName}:`, transaction.error)
        reject(transaction.error)
      }
      
      transaction.onabort = () => {
        console.error(`❌ Transaction aborted in ${storeName}`)
        reject(new Error('Transaction aborted'))
      }
    } catch (error) {
      // If transaction creation fails, invalidate cache
      cachedDB = null
      dbInitPromise = null
      console.error(`❌ Exception in putBatch for ${storeName}:`, error)
      reject(error)
    }
  })
}

/**
 * Get a single item by ID
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 * @param {string|number} id - Item ID (not used for SETTINGS store)
 */
const getItem = async (storeName, adminId, id) => {
  const db = await getDB()
  
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction([storeName], 'readonly')
      const store = transaction.objectStore(storeName)
      
      // SETTINGS store uses single key (adminId), others use compound key [adminId, id]
      const key = storeName === STORES.SETTINGS ? adminId : [adminId, id]
      const request = store.get(key)
      
      request.onsuccess = () => resolve(request.result || null)
      request.onerror = () => {
        console.error(`❌ Error getting item from ${storeName}:`, request.error)
        reject(request.error)
      }
      
      transaction.oncomplete = () => resolve(request.result || null)
      transaction.onerror = () => {
        console.error(`❌ Transaction error in getItem:`, transaction.error)
        reject(transaction.error)
      }
    } catch (error) {
      cachedDB = null
      dbInitPromise = null
      reject(error)
    }
  })
}

/**
 * Get all items for an admin from a store (excludes soft-deleted items by default)
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 * @param {boolean} includeDeleted - Whether to include soft-deleted items (default: false)
 */
const getAllItems = async (storeName, adminId, includeDeleted = false) => {
  // Validate adminId first
  if (adminId === undefined || adminId === null || adminId === '') {
    const error = new Error(`Invalid adminId: ${adminId} for store ${storeName}`)
    console.error('❌ getAllItems: Invalid adminId', { storeName, adminId })
    throw error
  }
  
  const db = await getDB()
  
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction([storeName], 'readonly')
      const store = transaction.objectStore(storeName)
      const index = store.index('adminId')
      
      const request = index.getAll(adminId)
      
      request.onsuccess = () => {
        let items = request.result || []
        
        // Filter out soft-deleted items unless includeDeleted is true
        if (!includeDeleted) {
          items = items.filter(item => !item.deletedAt)
        }
        
        // Throttle logging to reduce console spam
        const logKey = `idb-get-${storeName}-${adminId}`
        const lastLogCount = parseInt(sessionStorage.getItem(logKey) || '-1')
        if (items.length !== lastLogCount) {
          console.log(`📦 IndexedDB: Retrieved ${items.length} items from ${storeName} for adminId: ${adminId?.substring?.(0, 8) || adminId}${includeDeleted ? ' (including deleted)' : ''}`)
          sessionStorage.setItem(logKey, items.length.toString())
        }
        resolve(items)
      }
      request.onerror = () => {
        console.error(`❌ Error getting all items from ${storeName}:`, request.error)
        reject(request.error)
      }
      
      transaction.oncomplete = () => {} // Keep connection open
      transaction.onerror = () => {
        console.error(`❌ Transaction error in getAllItems:`, transaction.error)
        reject(transaction.error)
      }
    } catch (error) {
      cachedDB = null
      dbInitPromise = null
      reject(error)
    }
  })
}

/**
 * Delete a single item (SOFT DELETE - sets deletedAt and deletedBy)
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 * @param {string|number} id - Item ID
 * @param {string|number} userId - User ID who is deleting the item
 */
const deleteItem = async (storeName, adminId, id, userId = null) => {
  const db = await getDB()
  
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction([storeName], 'readwrite')
      const store = transaction.objectStore(storeName)
      
      // First, get the existing item
      const getRequest = store.get([adminId, id])
      
      getRequest.onsuccess = () => {
        const item = getRequest.result
        
        if (!item) {
          console.warn(`⚠️ Item ${id} not found in ${storeName}`)
          resolve(false)
          return
        }
        
        // Perform soft delete by setting deletedAt and deletedBy
        const softDeletedItem = {
          ...item,
          deletedAt: new Date().toISOString(),
          deletedBy: userId
        }
        
        const putRequest = store.put(softDeletedItem)
        
        putRequest.onsuccess = () => {
          console.log(`🗑️ IndexedDB: Soft deleted item ${id} from ${storeName}`)
          resolve(true)
        }
        
        putRequest.onerror = () => {
          console.error(`❌ Error soft deleting item from ${storeName}:`, putRequest.error)
          reject(putRequest.error)
        }
      }
      
      getRequest.onerror = () => {
        console.error(`❌ Error getting item from ${storeName}:`, getRequest.error)
        reject(getRequest.error)
      }
      
      transaction.oncomplete = () => {} // Keep connection open
      transaction.onerror = () => {
        console.error(`❌ Transaction error in deleteItem:`, transaction.error)
        reject(transaction.error)
      }
    } catch (error) {
      cachedDB = null
      dbInitPromise = null
      reject(error)
    }
  })
}

/**
 * Clear all data for an admin from a store
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 */
const clearAdminData = async (storeName, adminId) => {
  const db = await getDB()
  
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction([storeName], 'readwrite')
      const store = transaction.objectStore(storeName)
      const index = store.index('adminId')
      
      const request = index.openCursor(adminId)
      let deleteCount = 0
      
      request.onsuccess = (event) => {
        const cursor = event.target.result
        if (cursor) {
          cursor.delete()
          deleteCount++
          cursor.continue()
        }
      }
      
      request.onerror = () => reject(request.error)
      
      transaction.oncomplete = () => {
        resolve(deleteCount)
      }
      
      transaction.onerror = () => {
        reject(transaction.error)
      }
    } catch (error) {
      cachedDB = null
      dbInitPromise = null
      reject(error)
    }
  })
}

/**
 * Get storage statistics for an admin
 * @param {string|number} adminId - Admin ID
 */
const getStorageStats = async (adminId) => {
  const stats = {}
  
  try {
    for (const storeName of Object.values(STORES)) {
      const items = await getAllItems(storeName, adminId)
      stats[storeName] = items.length
    }
    
    return stats
  } catch (error) {
    console.error('Error getting storage stats:', error)
    return null
  }
}

/**
 * Get all soft-deleted items for an admin from a store
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 */
const getDeletedItems = async (storeName, adminId) => {
  const db = await getDB()
  
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction([storeName], 'readonly')
      const store = transaction.objectStore(storeName)
      const index = store.index('adminId')
      
      const request = index.getAll(adminId)
      
      request.onsuccess = () => {
        const allItems = request.result || []
        // Filter to only include soft-deleted items
        const deletedItems = allItems.filter(item => item.deletedAt != null)
        
        console.log(`🗑️ IndexedDB: Retrieved ${deletedItems.length} deleted items from ${storeName} for adminId: ${adminId}`)
        resolve(deletedItems)
      }
      request.onerror = () => {
        console.error(`❌ Error getting deleted items from ${storeName}:`, request.error)
        reject(request.error)
      }
      
      transaction.oncomplete = () => {}
      transaction.onerror = () => {
        console.error(`❌ Transaction error in getDeletedItems:`, transaction.error)
        reject(transaction.error)
      }
    } catch (error) {
      cachedDB = null
      dbInitPromise = null
      reject(error)
    }
  })
}

/**
 * Restore a single soft-deleted item
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 * @param {string|number} id - Item ID
 */
const restoreItem = async (storeName, adminId, id) => {
  const db = await getDB()
  
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction([storeName], 'readwrite')
      const store = transaction.objectStore(storeName)
      
      // Get the item
      const getRequest = store.get([adminId, id])
      
      getRequest.onsuccess = () => {
        const item = getRequest.result
        
        if (!item) {
          console.warn(`⚠️ Item ${id} not found in ${storeName}`)
          resolve(false)
          return
        }
        
        if (!item.deletedAt) {
          console.warn(`⚠️ Item ${id} is not deleted`)
          resolve(false)
          return
        }
        
        // Restore by removing deletedAt and deletedBy
        const restoredItem = { ...item }
        delete restoredItem.deletedAt
        delete restoredItem.deletedBy
        
        const putRequest = store.put(restoredItem)
        
        putRequest.onsuccess = () => {
          console.log(`♻️ IndexedDB: Restored item ${id} in ${storeName}`)
          resolve(true)
        }
        
        putRequest.onerror = () => {
          console.error(`❌ Error restoring item in ${storeName}:`, putRequest.error)
          reject(putRequest.error)
        }
      }
      
      getRequest.onerror = () => {
        console.error(`❌ Error getting item from ${storeName}:`, getRequest.error)
        reject(getRequest.error)
      }
      
      transaction.oncomplete = () => {}
      transaction.onerror = () => {
        console.error(`❌ Transaction error in restoreItem:`, transaction.error)
        reject(transaction.error)
      }
    } catch (error) {
      cachedDB = null
      dbInitPromise = null
      reject(error)
    }
  })
}

/**
 * Restore multiple items deleted within a time range (Admin Recovery)
 * @param {string} storeName - Name of the object store
 * @param {string|number} adminId - Admin ID for isolation
 * @param {string} startTimestamp - ISO timestamp start of range
 * @param {string} endTimestamp - ISO timestamp end of range
 * @returns {Promise<{restored: number, failed: number}>}
 */
const restoreDataByTimeRange = async (storeName, adminId, startTimestamp, endTimestamp) => {
  const db = await getDB()
  
  console.log(`♻️ IndexedDB: Restoring items from ${storeName} deleted between ${startTimestamp} and ${endTimestamp}`)
  
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction([storeName], 'readwrite')
      const store = transaction.objectStore(storeName)
      const index = store.index('adminId')
      
      const items = []
      let restoredCount = 0
      let failedCount = 0
      
      // First pass: collect items to restore
      const cursorRequest = index.openCursor(adminId)
      
      cursorRequest.onsuccess = (event) => {
        const cursor = event.target.result
        
        if (cursor) {
          const item = cursor.value
          
          // Check if item is soft-deleted and within time range
          if (item.deletedAt && 
              item.deletedAt >= startTimestamp && 
              item.deletedAt <= endTimestamp) {
            items.push(item)
          }
          
          cursor.continue()
        } else {
          // Cursor finished, now restore all collected items
          console.log(`♻️ Found ${items.length} items to restore from ${storeName}`)
          
          items.forEach(item => {
            // Remove soft delete markers
            const restoredItem = { ...item }
            delete restoredItem.deletedAt
            delete restoredItem.deletedBy
            
            const putRequest = store.put(restoredItem)
            
            putRequest.onsuccess = () => {
              restoredCount++
            }
            
            putRequest.onerror = () => {
              failedCount++
              console.error(`❌ Error restoring item ${item.id}:`, putRequest.error)
            }
          })
        }
      }
      
      cursorRequest.onerror = () => {
        console.error(`❌ Error in cursor for ${storeName}:`, cursorRequest.error)
        reject(cursorRequest.error)
      }
      
      transaction.oncomplete = () => {
        console.log(`✅ Restoration complete: ${restoredCount} restored, ${failedCount} failed`)
        resolve({ restored: restoredCount, failed: failedCount })
      }
      
      transaction.onerror = () => {
        console.error(`❌ Transaction error in restoreDataByTimeRange:`, transaction.error)
        reject(transaction.error)
      }
    } catch (error) {
      cachedDB = null
      dbInitPromise = null
      reject(error)
    }
  })
}

/**
 * Restore all items from multiple stores within a time range
 * @param {string|number} adminId - Admin ID for isolation
 * @param {string} startTimestamp - ISO timestamp start of range
 * @param {string} endTimestamp - ISO timestamp end of range
 * @returns {Promise<{results: Object}>}
 */
const restoreAllDataByTimeRange = async (adminId, startTimestamp, endTimestamp) => {
  console.log(`♻️ Starting batch restore for adminId: ${adminId}`)
  
  const results = {}
  const storesToRestore = [
    STORES.INVENTORY,
    STORES.TRANSACTIONS,
    STORES.SUPPLIERS,
    STORES.PURCHASE_ORDERS,
    STORES.GOODS_RECEIVED_NOTES,
    STORES.SUPPLIER_PAYMENTS,
    STORES.STOCK_ADJUSTMENTS,
    STORES.CUSTOMERS,
    STORES.EXPENSES
  ]
  
  try {
    for (const storeName of storesToRestore) {
      try {
        const result = await restoreDataByTimeRange(storeName, adminId, startTimestamp, endTimestamp)
        results[storeName] = result
      } catch (error) {
        console.error(`❌ Error restoring ${storeName}:`, error)
        results[storeName] = { restored: 0, failed: 0, error: error.message }
      }
    }
    
    const totalRestored = Object.values(results).reduce((sum, r) => sum + (r.restored || 0), 0)
    const totalFailed = Object.values(results).reduce((sum, r) => sum + (r.failed || 0), 0)
    
    console.log(`✅ Batch restore complete: ${totalRestored} total restored, ${totalFailed} total failed`)
    
    return { results, totalRestored, totalFailed }
  } catch (error) {
    console.error('❌ Error in batch restore:', error)
    throw error
  }
}

/**if (typeof window === 'undefined') {
      return false // Server-side rendering
    }
    if (typeof indexedDB === 'undefined' || indexedDB === null) {
      return false
    }
    // Try to open a test database to verify it's not blocked
    try {
      const testOpen = indexedDB.open('test-db', 1)
      testOpen.onerror = () => {
        console.warn('⚠️ IndexedDB blocked or unavailable')
      }
      return true
    } catch (e) {
      console.warn('⚠️ IndexedDB test failed:', e)
      return false
    }
  } catch (error) {
    console.error('❌ Error checking IndexedDB availability:', error)DB is available and working
 */
const isIndexedDBAvailable = () => {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null
  } catch (error) {
    return false
  }
}

/**
 * Get estimated storage quota information
 */
const getStorageInfo = async () => {
  try {
    if ('storage' in navigator && 'estimate' in navigator.storage) {
      const estimate = await navigator.storage.estimate()
      return {
        usage: estimate.usage,
        quota: estimate.quota,
        percentUsed: estimate.quota > 0 ? ((estimate.usage / estimate.quota) * 100).toFixed(2) : 0,
        available: estimate.quota - estimate.usage
      }
    }
    return null
  } catch (error) {
    console.error('Error getting storage info:', error)
    return null
  }
}

export {
  STORES,
  initDB,
  getDB,
  closeDB,
  putItem,
  putBatch,
  getItem,
  getAllItems,
  deleteItem,
  clearAdminData,
  getStorageStats,
  getDeletedItems,
  restoreItem,
  restoreDataByTimeRange,
  restoreAllDataByTimeRange,
  isIndexedDBAvailable,
  getStorageInfo
}
