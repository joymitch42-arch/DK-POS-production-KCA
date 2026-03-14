/**
 * useRealtimeSync Hook
 * 
 * React hook for subscribing to real-time data changes from Supabase.
 * Automatically cleans up subscriptions when component unmounts.
 * 
 * Usage:
 * ```jsx
 * const { data, isLoading, lastUpdate } = useRealtimeSync('inventory', initialData)
 * ```
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  initializeRealtimeSync,
  addChangeListener,
  isRealtimeSyncActive,
} from '../lib/realtimeSync'
import { hybridReadAllSharedData } from '../lib/hybridStorage'
import { getAdminIdForStorage } from '../utils/auth'

/**
 * Hook for real-time data synchronization
 * @param {string} table - Table/store name to watch
 * @param {array} initialData - Initial data array
 * @param {object} options - Options: { user, filter, autoRefresh }
 * @returns {object} { data, isLoading, error, lastUpdate, refetch }
 */
export const useRealtimeSync = (table, initialData = [], options = {}) => {
  const { user, filter, autoRefresh = true } = options
  
  const [data, setData] = useState(initialData)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [lastUpdate, setLastUpdate] = useState(null)
  
  // Track if component is mounted
  const isMounted = useRef(true)

  // Store name mapping (Supabase uses snake_case, IndexedDB uses camelCase)
  const storeMapping = {
    inventory: 'inventory',
    transactions: 'transactions',
    suppliers: 'suppliers',
    purchase_orders: 'purchaseOrders',
    purchaseOrders: 'purchaseOrders',
    goods_received_notes: 'goodsReceivedNotes',
    goodsReceivedNotes: 'goodsReceivedNotes',
    supplier_payments: 'supplierPayments',
    supplierPayments: 'supplierPayments',
    stock_adjustments: 'stockAdjustments',
    stockAdjustments: 'stockAdjustments',
    customers: 'customers',
    expenses: 'expenses',
    branches: 'branches',
    users: 'users',
  }

  // Get the correct store name
  const storeName = storeMapping[table] || table

  /**
   * Fetch data from hybrid storage
   */
  const fetchData = useCallback(async () => {
    if (!user) return
    
    setIsLoading(true)
    setError(null)
    
    try {
      const adminId = getAdminIdForStorage(user)
      if (!adminId) {
        throw new Error('No admin ID available')
      }
      
      const sharedData = await hybridReadAllSharedData(adminId)
      let fetchedData = sharedData[storeName] || []
      
      // Apply filter if provided
      if (filter && typeof filter === 'function') {
        fetchedData = fetchedData.filter(filter)
      }
      
      if (isMounted.current) {
        setData(fetchedData)
        setLastUpdate(Date.now())
      }
    } catch (err) {
      console.error(`Error fetching ${table}:`, err)
      if (isMounted.current) {
        setError(err.message)
      }
    } finally {
      if (isMounted.current) {
        setIsLoading(false)
      }
    }
  }, [user, table, storeName, filter])

  /**
   * Handle real-time change events
   */
  const handleChange = useCallback((event) => {
    if (!isMounted.current) return
    
    console.log(`🔄 Real-time change in ${table}:`, event.eventType)
    
    setData(currentData => {
      switch (event.eventType) {
        case 'INSERT':
          // Check if already exists (idempotency)
          if (currentData.some(item => item.id === event.data.id)) {
            return currentData
          }
          // Apply filter if needed
          if (filter && typeof filter === 'function' && !filter(event.data)) {
            return currentData
          }
          return [...currentData, event.data]
          
        case 'UPDATE':
          return currentData.map(item => 
            item.id === event.data.id ? event.data : item
          )
          
        case 'DELETE':
          return currentData.filter(item => item.id !== event.data.id)
          
        default:
          return currentData
      }
    })
    
    setLastUpdate(Date.now())
  }, [table, filter])

  // Initialize real-time sync and subscribe to changes
  useEffect(() => {
    isMounted.current = true
    
    // Initialize global real-time sync (idempotent)
    if (!isRealtimeSyncActive()) {
      initializeRealtimeSync()
    }
    
    // Subscribe to changes for this table
    const unsubscribe = addChangeListener(table, handleChange)
    
    // Initial fetch
    if (autoRefresh) {
      fetchData()
    }
    
    return () => {
      isMounted.current = false
      unsubscribe()
    }
  }, [table, handleChange, autoRefresh, fetchData])

  // Refetch when user changes
  useEffect(() => {
    if (autoRefresh && user) {
      fetchData()
    }
  }, [user, autoRefresh, fetchData])

  return {
    data,
    setData,
    isLoading,
    error,
    lastUpdate,
    refetch: fetchData,
  }
}

/**
 * Hook for subscribing to all data changes (global listener)
 * @param {function} callback - Function called on any data change
 */
export const useRealtimeListener = (callback) => {
  useEffect(() => {
    if (!isRealtimeSyncActive()) {
      initializeRealtimeSync()
    }
    
    const unsubscribe = addChangeListener('*', callback)
    
    return () => unsubscribe()
  }, [callback])
}

export default useRealtimeSync
