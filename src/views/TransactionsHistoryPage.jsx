"use client"

import { useState, useEffect, useMemo } from "react"
import { toast } from "sonner"
import TopBar from "../components/TopBar"
import AdminTrashBin from "../components/AdminTrashBin"
import TransactionDetailsModal from "../components/TransactionDetailsModal"
import { readSharedData, writeSharedData, readData, writeData, invalidateCache } from "../utils/storage"
import { hybridReadAll } from "../lib/hybridStorage"
import { getAdminIdForStorage } from "../utils/auth"
import { BUSINESS_INFO } from "../lib/settings"
import { exportTransactionsToCSV } from "../utils/csvExport"
import { getFirstName } from "../utils/nameHelpers"
import { addAdminNotification, deleteNotificationsByTransaction } from "../utils/adminNotifications"
import { getAllUsers } from "../utils/auth"
import { getCashierShifts } from "../utils/cashierSessions"
import { getBusinessDayDateString, getBusinessDayForTimestamp, isInBusinessDay, getBusinessDayStart, getDateRangeStart, getDateRangeEnd, getYesterdayBusinessDayDateString, getBusinessDayStartHourForDisplay, getBusinessDayDescription } from "../utils/businessDay"
import { calculatePaymentMethodTotals } from "../utils/transactionCalculations"
import { useBranchContext } from "../contexts/BranchContext"
import { BranchSelector } from "../components/BranchSelector"
import { addChangeListener, isRealtimeSyncActive } from "../lib/realtimeSync"

// Transaction ID display length for UI
const TRANSACTION_ID_DISPLAY_LENGTH = 8

export default function TransactionsHistoryPage({ currentUser }) {
  const { branches, selectedBranchId, isAdmin } = useBranchContext()
  const getTransactionTimestamp = (transaction) => (
    transaction?.timestamp || transaction?.createdAt || transaction?.created_at || null
  )
  const [transactions, setTransactions] = useState([])
  const [selectedTransaction, setSelectedTransaction] = useState(null)
  const [showTrashBin, setShowTrashBin] = useState(false)
  const [loading, setLoading] = useState(true)
  const [showCancelled, setShowCancelled] = useState(true) // Show cancelled by default
  const [cashiers, setCashiers] = useState([]) // List of all cashiers for filter (admin only)
  const [cashierShifts, setCashierShifts] = useState([]) // List of cashier's shifts (cashier only)
  const [selectedShiftId, setSelectedShiftId] = useState('all') // Filter by shift (cashier only)
  
  // Filter states
  const [dateFilter, setDateFilter] = useState('all') // 'today', 'week', 'month', 'all', 'custom'
  const [paymentFilter, setPaymentFilter] = useState('all') // 'all', 'cash', 'mpesa'
  const [statusFilter, setStatusFilter] = useState('all') // 'all', 'completed', 'pending_cancellation', 'cancelled'
  const [cashierFilter, setCashierFilter] = useState('all') // 'all' or cashier userId
  const [filterDate, setFilterDate] = useState(getBusinessDayDateString()) // Default to today's business day
  const [shiftStartTime, setShiftStartTime] = useState('') // Start time filter (HH:MM format like "07:00")
  const [shiftEndTime, setShiftEndTime] = useState('') // End time filter (HH:MM format like "21:00")
  const [monthFilter, setMonthFilter] = useState('') // YYYY-MM format
  const [customStartDate, setCustomStartDate] = useState('')
  const [customEndDate, setCustomEndDate] = useState('')
  
  // Time filter states (optional)
  const [useTimeFilter, setUseTimeFilter] = useState(false)
  const [startTime, setStartTime] = useState('07:00')
  const [endTime, setEndTime] = useState('17:00')
  
  // Pagination states
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 20

  useEffect(() => {
    loadTransactions()
    if (currentUser?.role === 'admin' || currentUser?.role === 'manager') {
      loadCashiers()
    } else if (currentUser?.role === 'cashier') {
      loadCashierShifts()
    }
    
    // 🚀 INSTANT UPDATE: Listen for new transaction events from POS (same browser)
    // This provides instant updates without waiting for storage/Supabase round-trip
    const handleNewTransaction = (event) => {
      const { transaction, adminId: txnAdminId } = event.detail || {}
      if (!transaction) return
      
      console.log('🚀 TransactionsHistory: INSTANT transaction update received', transaction.id?.substring(0, 8))
      
      setTransactions(prev => {
        // Check if transaction already exists (avoid duplicates)
        const exists = prev.some(t => t.id === transaction.id)
        if (exists) return prev
        
        // For cashiers, only add if it's their transaction
        if (currentUser?.role === 'cashier') {
          const isOwnTransaction = transaction.userId === currentUser.id || 
                                  transaction.cashierId === currentUser.id ||
                                  transaction.createdBy === currentUser.id
          if (!isOwnTransaction) return prev
        }
        
        // Add to top of list instantly
        return [transaction, ...prev]
      })
    }
    window.addEventListener('newTransaction', handleNewTransaction)
    
    // Real-time listener for transaction changes from Supabase
    const unsubscribeTransactions = addChangeListener('transactions', (event) => {
      console.log('📡 TransactionsHistory Real-time update:', event.eventType, event.data?.id?.substring(0, 8))
      
      if (event.eventType === 'INSERT' && event.data) {
        // Add new transaction to the top of the list (surgical update)
        setTransactions(prev => {
          // Check if transaction already exists (avoid duplicates)
          const exists = prev.some(t => t.id === event.data.id)
          if (exists) {
            // Update existing
            return prev.map(t => t.id === event.data.id ? { ...t, ...event.data } : t)
          }
          // For cashiers, only add if it's their transaction
          if (currentUser?.role === 'cashier') {
            const isOwnTransaction = event.data.userId === currentUser.id || 
                                    event.data.cashierId === currentUser.id ||
                                    event.data.createdBy === currentUser.id
            if (!isOwnTransaction) return prev
          }
          // Add to top of list
          return [event.data, ...prev]
        })
      } else if (event.eventType === 'UPDATE' && event.data) {
        // Update existing transaction (surgical update)
        console.log(`📡 TransactionsHistory Real-time update: UPDATE ${event.data.id?.substring(0, 8)}`)
        setTransactions(prev => prev.map(t => 
          t.id === event.data.id ? { ...t, ...event.data } : t
        ))
      } else if (event.eventType === 'DELETE' && event.data?.id) {
        setTransactions(prev => prev.filter(t => t.id !== event.data.id))
      }
    })
    
    // FALLBACK: Also listen to storageRefresh events from local IndexedDB writes
    // ONLY react to user-initiated writes (source: 'local'), NOT background cache updates
    const handleStorageRefresh = (event) => {
      const { storeName, source, eventType } = event.detail || {}
      // Ignore background cache updates to prevent infinite reload loops
      if (source === 'background-cache') return
      // Skip reload for real-time UPDATE events - they're already handled surgically above
      if (source === 'realtime' && eventType === 'UPDATE') {
        console.log('⏭️ TransactionsHistory: Skipping reload for real-time UPDATE (already handled surgically)')
        return
      }
      if (storeName === 'transactions') {
        console.log('🔄 TransactionsHistory: Local storage updated, reloading...')
        invalidateCache()
        loadTransactions(true)
      }
    }
    window.addEventListener('storageRefresh', handleStorageRefresh)
    
    // Listen for fresh Supabase data (background fetch completed)
    // This updates the UI with cloud data without requiring full reload
    const handleDataRefresh = (event) => {
      const { storeName, data, source } = event.detail || {}
      if (storeName === 'transactions' && source === 'supabase-background' && Array.isArray(data)) {
        console.log('☁️ TransactionsHistory: Fresh Supabase data received:', data.length, 'transactions')
        
        // Apply same filtering as loadTransactions
        let freshTransactions = data
        if (currentUser?.role === 'cashier') {
          freshTransactions = freshTransactions.filter(t => 
            t.userId === currentUser.id || t.cashierId === currentUser.id
          )
        }
        // Sort by timestamp descending
        freshTransactions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
        
        // Only update if data actually changed (prevent unnecessary re-renders)
        setTransactions(prev => {
          // Quick check: if length is same and first/last IDs match, likely no change
          if (prev.length === freshTransactions.length && prev.length > 0) {
            const sameFirst = prev[0]?.id === freshTransactions[0]?.id
            const sameLast = prev[prev.length - 1]?.id === freshTransactions[freshTransactions.length - 1]?.id
            if (sameFirst && sameLast) {
              console.log('⏭️ TransactionsHistory: Data unchanged, skipping update')
              return prev
            }
          }
          return freshTransactions
        })
      }
    }
    window.addEventListener('dataRefresh', handleDataRefresh)
    
    // Listen for Supabase sync completion - dataRefresh already handles updates,
    // so we don't need to trigger another full reload here (prevents double-reload)
    const handleSupabaseSyncComplete = (event) => {
      const { stores } = event.detail || {}
      if (stores?.includes('transactions')) {
        console.log('☁️ TransactionsHistory: Supabase sync complete (data already updated via dataRefresh)')
        // Don't reload - dataRefresh event already updated the UI
      }
    }
    window.addEventListener('supabaseSyncComplete', handleSupabaseSyncComplete)
    
    // Periodic sync when real-time is inactive (offline mode)
    const interval = setInterval(() => {
      if (!isRealtimeSyncActive()) {
        console.log('📡 TransactionsHistory: Real-time inactive, background sync...')
        invalidateCache()
        loadTransactions(true)
      }
    }, 30000)
    
    console.log('✅ Real-time + newTransaction + storageRefresh + dataRefresh + supabaseSyncComplete listeners registered for transactions history')
    
    // Cleanup listeners on unmount
    return () => {
      window.removeEventListener('newTransaction', handleNewTransaction)
      unsubscribeTransactions()
      window.removeEventListener('storageRefresh', handleStorageRefresh)
      window.removeEventListener('dataRefresh', handleDataRefresh)
      window.removeEventListener('supabaseSyncComplete', handleSupabaseSyncComplete)
      clearInterval(interval)
      console.log('🧹 All listeners cleaned up for transactions history')
    }
  }, [currentUser])

  // Check for transaction to open from notification click
  useEffect(() => {
    if (transactions.length === 0) return
    
    try {
      const transactionIdToOpen = typeof sessionStorage !== 'undefined' 
        ? sessionStorage.getItem('openTransactionId') 
        : null
      
      if (transactionIdToOpen) {
        // Find the transaction
        const transaction = transactions.find(t => t.id === transactionIdToOpen)
        if (transaction) {
          console.log('📱 Opening transaction from notification:', transactionIdToOpen.substring(0, 8))
          setSelectedTransaction(transaction)
        }
        
        // Clear the flag
        sessionStorage.removeItem('openTransactionId')
      }
    } catch (err) {
      console.warn('Error checking for transaction to open:', err)
    }
  }, [transactions])

  const loadCashiers = async () => {
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'manager')) return
    try {
      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) return
      const users = await getAllUsers(adminId)
      let cashierUsers = users.filter(u => u.role === 'cashier' && u.isActive)
      
      // Managers can only see cashiers from their own branch
      if (currentUser.role === 'manager' && currentUser.branchId) {
        cashierUsers = cashierUsers.filter(u => u.branchId === currentUser.branchId)
      }
      
      setCashiers(cashierUsers)
    } catch (error) {
      console.error('Error loading cashiers:', error)
    }
  }

  const loadCashierShifts = async () => {
    if (!currentUser || currentUser.role !== 'cashier') return
    try {
      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) return
      const shifts = await getCashierShifts(adminId, { cashierId: currentUser.id })
      setCashierShifts(shifts || [])
    } catch (error) {
      console.error('Error loading cashier shifts:', error)
    }
  }

  const loadTransactions = async (isRefresh = false) => {
    try {
      // Only show loading spinner on initial load, not on refresh
      // This prevents the "Loading..." flicker when data already exists
      if (!isRefresh) {
        setLoading(true)
      }
      
      // Early return if no user is logged in
      if (!currentUser || !currentUser.id) {
        console.warn('⚠️ TransactionsHistoryPage: No user logged in yet')
        setLoading(false)
        return
      }
      
      const userId = currentUser.id
      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) {
        console.error('❌ TransactionsHistoryPage: Invalid adminId, cannot load transactions')
        setLoading(false)
        return
      }
      
      // Use hybridReadAll to get transactions from Supabase (with IndexedDB fallback)
      // This ensures Manager/Admin see all transactions, not just their local cache
      let allTransactions = await hybridReadAll('transactions')
      
      // For cashiers: filter to show only their own transactions
      if (currentUser?.role === 'cashier') {
        allTransactions = allTransactions.filter(t => 
          t.userId === userId || t.cashierId === userId
        )
      }
      
      // Sort by timestamp descending (newest first)
      // Shows all transactions regardless of payment status (completed, pending, or cancelled)
      const sortedTransactions = allTransactions
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
      
      setTransactions(sortedTransactions)
    } catch (error) {
      console.error('Error loading transactions:', error)
    } finally {
      // Always clear loading state when done
      setLoading(false)
    }
  }

  const handleCancelTransaction = async (transaction) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        toast.error('Authentication Error', {
          description: 'You must be logged in to cancel transactions'
        })
        return
      }

      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) {
        toast.error('Configuration Error', {
          description: 'Invalid admin configuration. Please contact support.'
        })
        return
      }
      
      // Read both shared data (inventory, transactions, customers) and user-specific data (expenses)
      const sharedData = await readSharedData(adminId)
      const userData = await readData(userId)
      
      // Find and update the transaction - mark as cancelled
      const updatedTransactions = sharedData.transactions.map(t => 
        t.id === transaction.id 
          ? { 
              ...t, 
              paymentStatus: 'cancelled',
              cancelledAt: new Date().toISOString(),
              cancelledBy: currentUser.name || 'Admin',
              cancelledByRole: currentUser.role || 'admin',
              cancelledByUserId: currentUser.id
            }
          : t
      )

      // Reverse inventory changes - restore quantities that were sold
      const currentInventory = sharedData.inventory || []
      const updatedInventory = currentInventory.map(item => {
        const transactionItem = transaction.items?.find(ti => ti.id === item.id)
        if (transactionItem && typeof transactionItem.quantity === 'number') {
          // Validate that we're adding back a positive quantity
          const quantityToRestore = Math.max(0, transactionItem.quantity)
          return {
            ...item,
            quantity: item.quantity + quantityToRestore
          }
        }
        return item
      })

      // Reverse customer balance and loan amount for credit sales
      let updatedCustomers = sharedData.customers || []
      if (transaction.paymentMethod === 'credit' && transaction.customerId) {
        const transactionTotal = transaction.total || 0
        updatedCustomers = updatedCustomers.map(c => {
          if (c.id === transaction.customerId) {
            // Reverse the balance and loan amount that were added during the sale
            const newBalance = Math.max(0, (c.balance || 0) - transactionTotal)
            const newLoanAmount = Math.max(0, (c.loanAmount || 0) - transactionTotal)
            return {
              ...c,
              balance: newBalance,
              loanAmount: newLoanAmount
            }
          }
          return c
        })
      }

      // Remove expense entry created for credit sales (if it exists)
      let updatedExpenses = userData.expenses || []
      if (transaction.paymentMethod === 'credit' && transaction.id) {
        // Find and remove expense entries linked to this transaction
        updatedExpenses = updatedExpenses.filter(expense => 
          expense.transactionId !== transaction.id
        )
      }

      // Save updated shared data (inventory, transactions, customers)
      await writeSharedData({
        ...sharedData,
        transactions: updatedTransactions,
        inventory: updatedInventory,
        customers: updatedCustomers
      }, adminId)

      // Save updated user-specific data (expenses)
      await writeData({
        ...userData,
        expenses: updatedExpenses
      }, userId)

      // Reload transactions to reflect changes
      await loadTransactions()

      // Delete any cancellation request notifications for this transaction
      // This clears the notification when admin approves the cancellation
      if (transaction.paymentStatus === 'pending_cancellation') {
        await deleteNotificationsByTransaction(adminId, transaction.id)
      }

      // Build success message with details of what was reversed
      let successMessage = `Transaction ${transaction.id?.slice(-TRANSACTION_ID_DISPLAY_LENGTH) || 'Unknown'} has been cancelled.`
      const reversals = []
      if (transaction.items && transaction.items.length > 0) {
        reversals.push('Inventory restored')
      }
      if (transaction.paymentMethod === 'credit') {
        reversals.push('Customer balance reversed')
      }
      if (reversals.length > 0) {
        successMessage += ` ${reversals.join(', ')}.`
      }

      toast.success('Transaction Cancelled', {
        description: successMessage,
        duration: 5000
      })
    } catch (error) {
      console.error('Error cancelling transaction:', error)
      toast.error('Cancellation Failed', {
        description: 'Failed to cancel transaction. Please try again.',
        duration: 5000
      })
      throw error
    }
  }

  // Cashier: request cancellation (sets pending_cancellation; no inventory change). Admin approves later.
  const handleRequestCancellation = async (transaction, { reason, notes }) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        toast.error('Authentication Error', {
          description: 'You must be logged in to request cancellation'
        })
        return
      }
      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) {
        toast.error('Configuration Error', {
          description: 'Invalid admin configuration. Please contact support.'
        })
        return
      }
      const sharedData = await readSharedData(adminId)
      const updatedTransactions = sharedData.transactions.map(t =>
        t.id === transaction.id
          ? {
              ...t,
              paymentStatus: 'pending_cancellation',
              cancellationRequestedAt: new Date().toISOString(),
              cancellationRequestedBy: currentUser.name || currentUser.id || 'Cashier',
              cancellationReason: reason || 'Other',
              cancellationNotes: notes || ''
            }
          : t
      )
      await writeSharedData({ ...sharedData, transactions: updatedTransactions }, adminId)
      
      const requestedBy = currentUser.name || currentUser.id || 'Cashier'
      const shortId = transaction.id && typeof transaction.id === 'string' ? transaction.id.slice(-8) : transaction.id
      
      // Send notification to admin (always)
      await addAdminNotification(adminId, {
        type: 'cancellation_requested',
        transactionId: transaction.id,
        requestedBy,
        reason: reason || 'Other',
        notes: notes || '',
        description: `${requestedBy} requested cancellation for transaction ${shortId || '—'} – ${reason || 'Other'}`,
        branchId: transaction.branchId || currentUser.branchId
      })
      
      // Send notification to branch manager (if different from admin)
      try {
        const allUsers = await getAllUsers(adminId)
        const branchManager = allUsers.find(u => 
          u.role === 'manager' && 
          u.branchId === (transaction.branchId || currentUser.branchId) &&
          u.id !== adminId
        )
        
        if (branchManager) {
          // Send notification to manager as well
          await addAdminNotification(branchManager.id, {
            type: 'cancellation_requested',
            transactionId: transaction.id,
            requestedBy,
            reason: reason || 'Other',
            notes: notes || '',
            description: `${requestedBy} requested cancellation for transaction ${shortId || '—'} – ${reason || 'Other'}`,
            branchId: transaction.branchId || currentUser.branchId
          })
        }
      } catch (err) {
        console.warn('Could not send notification to branch manager:', err)
      }
      
      await loadTransactions()
      toast.success('Cancellation requested', {
        description: 'Your manager and admin will review and approve. Stock and payment are unchanged until then.',
        duration: 5000
      })
    } catch (error) {
      console.error('Error requesting cancellation:', error)
      toast.error('Request failed', {
        description: 'Could not submit cancellation request. Please try again.',
        duration: 5000
      })
      throw error
    }
  }

  // Filter shifts by the currently active date so dropdown matches Reports page behavior
  // A shift is classified by when it STARTED (its start time's business day)
  const dateFilteredShifts = useMemo(() => {
    if (!cashierShifts.length) return []
    
    // If a specific date is picked, filter shifts to that business day
    if (filterDate) {
      return cashierShifts.filter(shift => {
        const shiftBusinessDay = getBusinessDayForTimestamp(shift.sessionStartTime)
        return shiftBusinessDay === filterDate
      })
    }

    // If a preset date range is active, filter shifts accordingly
    if (dateFilter === 'today') {
      const todayStr = getBusinessDayDateString()
      return cashierShifts.filter(shift => {
        const shiftBusinessDay = getBusinessDayForTimestamp(shift.sessionStartTime)
        return shiftBusinessDay === todayStr
      })
    }
    
    // For 'all', 'week', 'month', 'custom' — show all shifts (no per-day filter)
    return cashierShifts
  }, [cashierShifts, filterDate, dateFilter])

  // Filter cashiers by selected branch
  const filteredCashiers = useMemo(() => {
    // Managers: already filtered to their own branch in loadCashiers
    if (currentUser?.role === 'manager') {
      return cashiers
    }
    
    // Admins: filter by selected branch, or show all if no branch selected
    if (isAdmin && selectedBranchId) {
      return cashiers.filter(cashier => cashier.branchId === selectedBranchId)
    }
    
    // Admin with no branch selected: show all cashiers
    return cashiers
  }, [cashiers, selectedBranchId, isAdmin, currentUser])

  // When date changes or shifts load, default to active shift or show all
  useEffect(() => {
    const activeShift = dateFilteredShifts.find(s => !s.sessionEndTime)
    if (activeShift) {
      setSelectedShiftId(activeShift.id)
    } else {
      setSelectedShiftId('all')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterDate, dateFilter]) // dateFilteredShifts updates when these change

  // Reset cashier filter when branch changes and selected cashier is not in filtered list
  useEffect(() => {
    if (cashierFilter !== 'all') {
      const isCashierInList = filteredCashiers.some(c => String(c.id) === String(cashierFilter))
      if (!isCashierInList) {
        setCashierFilter('all') // Reset if selected cashier not in current branch
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBranchId, cashierFilter]) // Only trigger on branch or cashier filter change

  // Apply filters
  const filteredTransactions = useMemo(() => {
    let filtered = [...transactions]
    
    console.log('🔍 Transaction Filtering Debug:')
    console.log('Total transactions loaded:', filtered.length)
    // Only log detailed debug info if there are transactions to debug
    if (filtered.length > 0 || currentUser?.role === 'admin') {
      console.log('📊 TransactionHistory Loaded Data:', {
        role: currentUser?.role,
        userName: currentUser?.name,
        userId: currentUser?.id,
        userBranchId: currentUser?.branchId,
        totalTransactions: filtered.length,
        transactionsWithBranchId: filtered.filter(t => t.branchId).length,
        transactionsWithoutBranchId: filtered.filter(t => !t.branchId).length,
        // Show user IDs from transactions to debug cashier filter
        sampleUserIds: filtered.slice(0, 3).map(t => ({
          txnId: t.id?.substring(0, 8),
          userId: t.userId,
          cashierId: t.cashierId
        }))
      })
    }
    
    // SECURITY: Cashiers can ONLY see their own transactions
    if (currentUser?.role === 'cashier') {
      filtered = filtered.filter(t => 
        String(t.userId) === String(currentUser.id) || 
        String(t.cashierId) === String(currentUser.id)
      )
      console.log('After cashier filter:', filtered.length)
    }
    
    // Branch filter (admin only) - filter by selected branch (include shared)
    if (isAdmin && selectedBranchId) {
      const beforeBranch = filtered.length
      filtered = filtered.filter(t => !t.branchId || t.branchId === selectedBranchId)
      console.log(`After branch filter (${branches.find(b => b.id === selectedBranchId)?.name}):`, filtered.length, `(removed ${beforeBranch - filtered.length})`)
    }
    
    // SECURITY: Managers can ONLY see their own branch's transactions
    if (currentUser?.role === 'manager') {
      const beforeBranch = filtered.length
      filtered = filtered.filter(t => !t.branchId || t.branchId === currentUser.branchId)
      console.log(`After manager branch filter:`, filtered.length, `(removed ${beforeBranch - filtered.length})`)
    }
    
    // Filter cancelled transactions if needed
    if (!showCancelled) {
      const beforeCancelled = filtered.length
      filtered = filtered.filter(t => t.paymentStatus !== 'cancelled')
      console.log('After cancelled filter:', filtered.length, `(removed ${beforeCancelled - filtered.length})`)
    }
    
    // Status filter (completed, pending cancellation, cancelled)
    if (statusFilter === 'completed') {
      filtered = filtered.filter(t => t.paymentStatus === 'completed' || t.paymentStatus === 'pending')
    } else if (statusFilter === 'pending_cancellation') {
      filtered = filtered.filter(t => t.paymentStatus === 'pending_cancellation')
    } else if (statusFilter === 'cancelled') {
      filtered = filtered.filter(t => t.paymentStatus === 'cancelled')
    }
    
    // Payment method filter
    if (paymentFilter !== 'all') {
      filtered = filtered.filter(t => t.paymentMethod === paymentFilter)
    }
    
    // Cashier filter (admin and manager)
    if (cashierFilter !== 'all') {
      const beforeCashier = filtered.length
      // Check userId, cashierId, AND createdBy (newer transactions use createdBy)
      filtered = filtered.filter(t => 
        String(t.userId) === String(cashierFilter) || 
        String(t.cashierId) === String(cashierFilter) ||
        String(t.createdBy) === String(cashierFilter)
      )
      const cashierName = cashiers.find(c => String(c.id) === String(cashierFilter))?.name || 'Unknown'
      console.log(`After cashier filter (${cashierName}):`, filtered.length, `(removed ${beforeCashier - filtered.length})`)
    }
    
    // Shift filter (cashier only - filter by their own shifts)
    if (currentUser?.role === 'cashier' && selectedShiftId !== 'all') {
      const selectedShift = dateFilteredShifts.find(s => s.id === selectedShiftId)
      if (selectedShift && selectedShift.transactionIds) {
        const beforeShift = filtered.length
        filtered = filtered.filter(t => selectedShift.transactionIds.includes(t.id))
        console.log('After shift filter:', filtered.length, `(removed ${beforeShift - filtered.length})`)
      }
    }
    
    // ADMIN Date + Time filter (using business day boundaries)
    if (currentUser?.role === 'admin') {
      // Custom date range filter
      if (dateFilter === 'custom' && customStartDate && customEndDate) {
        const start = getDateRangeStart('custom', customStartDate)
        const end = getDateRangeEnd(customEndDate)
        filtered = filtered.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          const date = new Date(transactionTimestamp)
          if (Number.isNaN(date.getTime())) return false
          return date >= start && date <= end
        })
      }
      // Filter by date (if set) — uses business day boundary (6 AM – 6 AM)
      else if (filterDate) {
        const beforeDate = filtered.length
        filtered = filtered.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          return isInBusinessDay(transactionTimestamp, filterDate)
        })
        console.log(`After date filter (${filterDate}):`, filtered.length, `(removed ${beforeDate - filtered.length})`)
        if (filtered.length === 0 && beforeDate > 0) {
          console.log('⚠️ All transactions removed by date filter. Check if date is correct.')
        }
      }
      
      // Filter by time (only if enabled AND date is selected)
      if (useTimeFilter && filterDate && startTime && endTime) {
        filtered = filtered.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          const transDate = new Date(transactionTimestamp)
          if (Number.isNaN(transDate.getTime())) return false
          const transTime = String(transDate.getHours()).padStart(2, '0') + ':' + String(transDate.getMinutes()).padStart(2, '0')
          return transTime >= startTime && transTime <= endTime
        })
      }
    }
    
    // Date filters (for non-admin users using preset filters)
    // Skip date filters when a specific shift is selected — the shift already defines the time period
    if (currentUser?.role !== 'admin' && !(currentUser?.role === 'cashier' && selectedShiftId !== 'all')) {
      // Specific date filter (from date picker) — uses business day boundary
      if (filterDate) {
        filtered = filtered.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          return isInBusinessDay(transactionTimestamp, filterDate)
        })
      }
      // Preset date filters
      else if (dateFilter === 'today') {
        const startOfDay = getBusinessDayStart()
        filtered = filtered.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          const txDate = new Date(transactionTimestamp)
          if (Number.isNaN(txDate.getTime())) return false
          return txDate >= startOfDay
        })
      } else if (dateFilter === 'week') {
        const weekStart = getDateRangeStart('week')
        filtered = filtered.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          const txDate = new Date(transactionTimestamp)
          if (Number.isNaN(txDate.getTime())) return false
          return txDate >= weekStart
        })
      } else if (dateFilter === 'month') {
        const monthStart = getDateRangeStart('month')
        filtered = filtered.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          const txDate = new Date(transactionTimestamp)
          if (Number.isNaN(txDate.getTime())) return false
          return txDate >= monthStart
        })
      } else if (dateFilter === 'custom' && customStartDate && customEndDate) {
        const start = getDateRangeStart('custom', customStartDate)
        const end = getDateRangeEnd(customEndDate)
        filtered = filtered.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          const date = new Date(transactionTimestamp)
          if (Number.isNaN(date.getTime())) return false
          return date >= start && date <= end
        })
      }
      
      // Monthly filter (separate from date filter, only if no specific date is set)
      if (monthFilter && !filterDate) {
        const parts = monthFilter.split('-')
        if (parts.length === 2) {
          const year = parseInt(parts[0])
          const month = parseInt(parts[1])
          if (!isNaN(year) && !isNaN(month)) {
            filtered = filtered.filter(t => {
              const transactionTimestamp = getTransactionTimestamp(t)
              if (!transactionTimestamp) return false
              const date = new Date(transactionTimestamp)
              if (Number.isNaN(date.getTime())) return false
              return date.getFullYear() === year && 
                     date.getMonth() === month - 1
            })
          }
        }
      }
    }
    
    console.log('✅ Final filtered transactions:', filtered.length)
    console.log('Active filters:', {
      branch: selectedBranchId ? branches.find(b => b.id === selectedBranchId)?.name : 'All',
      cashier: cashierFilter !== 'all' ? cashiers.find(c => String(c.id) === String(cashierFilter))?.name : 'All',
      date: filterDate || 'All',
      showCancelled
    })
    
    return filtered
  }, [transactions, dateFilter, paymentFilter, statusFilter, cashierFilter, selectedShiftId, dateFilteredShifts, filterDate, monthFilter, customStartDate, customEndDate, showCancelled, currentUser, useTimeFilter, startTime, endTime, isAdmin, selectedBranchId, branches, cashiers])

  // Paginate transactions
  const paginatedTransactions = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage
    return filteredTransactions.slice(startIndex, startIndex + itemsPerPage)
  }, [filteredTransactions, currentPage])

  const totalPages = Math.ceil(filteredTransactions.length / itemsPerPage)

  // Calculate summary statistics using centralized utility
  const summary = useMemo(() => {
    const activeTransactions = filteredTransactions.filter(
      t => t.paymentStatus !== 'cancelled' && t.paymentStatus !== 'pending_cancellation'
    )
    
    const paymentTotals = calculatePaymentMethodTotals(activeTransactions, false)
    
    return {
      total: paymentTotals.total,  // REVENUE (excludes credit)
      cashTotal: paymentTotals.cashTotal,
      mpesaTotal: paymentTotals.mpesaTotal,
      creditTotal: paymentTotals.creditTotal,  // Accounts Receivable (NOT revenue)
      splitTotal: paymentTotals.splitTotal,
      splitCount: paymentTotals.splitCount,
      count: activeTransactions.length,
      average: activeTransactions.length > 0 ? paymentTotals.total / activeTransactions.length : 0
    }
  }, [filteredTransactions])

  const formatDate = (timestamp) => {
    if (!timestamp) return 'N/A'
    const date = new Date(timestamp)
    if (isNaN(date.getTime())) return 'Invalid Date'
    return date.toLocaleDateString('en-KE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
  }

  // Format business day date (for transactions, shows which business day they belong to)
  const formatBusinessDayDate = (timestamp) => {
    if (!timestamp) return 'N/A'
    const businessDayStr = getBusinessDayForTimestamp(timestamp) // Returns YYYY-MM-DD string
    if (!businessDayStr) return formatDate(timestamp)
    
    // Convert YYYY-MM-DD string to Date object
    const [year, month, day] = businessDayStr.split('-').map(Number)
    const businessDayDate = new Date(year, month - 1, day)
    
    return businessDayDate.toLocaleDateString('en-KE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
  }

  const formatTime = (timestamp) => {
    if (!timestamp) return 'N/A'
    const date = new Date(timestamp)
    if (isNaN(date.getTime())) return 'Invalid Time'
    return date.toLocaleTimeString('en-KE', {
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const formatDateTime = (timestamp) => {
    return `${formatDate(timestamp)} ${formatTime(timestamp)}`
  }

  // Get available months from transactions
  const availableMonths = useMemo(() => {
    const months = new Set()
    transactions.forEach(t => {
      const transactionTimestamp = getTransactionTimestamp(t)
      if (!transactionTimestamp) return
      const date = new Date(transactionTimestamp)
      if (Number.isNaN(date.getTime())) return
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      months.add(monthKey)
    })
    return Array.from(months).sort().reverse()
  }, [transactions])

  // Helper function to format time nicely (e.g., "7:00 AM")
  const formatTimeNice = (timeStr) => {
    if (!timeStr) return ''
    const [hours, minutes] = timeStr.split(':').map(Number)
    const period = hours >= 12 ? 'PM' : 'AM'
    const displayHours = hours % 12 || 12
    return `${displayHours}:${String(minutes).padStart(2, '0')} ${period}`
  }

  // Format 24h time to 12h display (e.g., "07:00" -> "7:00 AM")
  const formatTimeDisplay = (time24) => {
    if (!time24) return ''
    const [hours, minutes] = time24.split(':')
    const h = parseInt(hours)
    const ampm = h >= 12 ? 'PM' : 'AM'
    const h12 = h % 12 || 12
    return `${h12}:${minutes} ${ampm}`
  }

  // Get selected cashier name
  const getSelectedCashierName = () => {
    if (cashierFilter === 'all') return null
    const cashier = cashiers.find(c => String(c.id) === String(cashierFilter))
    return cashier?.name || 'Unknown'
  }

  const resetFilters = () => {
    setDateFilter('all')
    setPaymentFilter('all')
    setStatusFilter('all')
    setCashierFilter('all')
    setSelectedShiftId('all')
    setFilterDate('')
    setShiftStartTime('')
    setShiftEndTime('')
    setMonthFilter('')
    setCustomStartDate('')
    setCustomEndDate('')
    setShowCancelled(true) // Reset to show cancelled transactions
    setUseTimeFilter(false)
    setStartTime('07:00')
    setEndTime('17:00')
    setCurrentPage(1)
  }

  const handleExportTransactions = () => {
    const dateLabel = dateFilter === 'today' ? 'Today' :
                      dateFilter === 'week' ? 'Last-7-Days' :
                      dateFilter === 'month' ? 'Last-30-Days' :
                      dateFilter === 'custom' ? 'Custom-Range' :
                      monthFilter ? monthFilter : 'All'
    const paymentLabel = paymentFilter === 'all' ? 'All-Methods' :
                         paymentFilter === 'cash' ? 'Cash-Only' :
                         paymentFilter === 'mpesa' ? 'MPesa-Only' :
                         paymentFilter === 'split' ? 'Split-Only' :
                         'All-Methods'
    
    const filename = `transactions-${dateLabel}-${paymentLabel}-${new Date().toISOString().split('T')[0]}.csv`
    exportTransactionsToCSV(filteredTransactions, filename)
  }

  const formatShiftLabel = (shift) => {
    const start = new Date(shift.sessionStartTime)
    const end = shift.sessionEndTime ? new Date(shift.sessionEndTime) : null
    const startStr = start.toLocaleString('en-KE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
    if (end) {
      // Show end date too if shift spans overnight (different calendar day)
      const sameDay = start.getFullYear() === end.getFullYear() &&
                      start.getMonth() === end.getMonth() &&
                      start.getDate() === end.getDate()
      const endStr = sameDay
        ? end.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })
        : end.toLocaleString('en-KE', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      return `${startStr} - ${endStr} (${shift.transactionIds?.length || 0} transactions)`
    }
    return `${startStr} - Active (${shift.transactionIds?.length || 0} transactions)`
  }

  return (
    <div className="min-h-screen bg-background">
      <TopBar 
        title="📊 Transaction History" 
        subtitle={
          currentUser?.role === 'cashier' 
            ? 'Your transaction history' 
            : currentUser?.role === 'manager'
            ? 'Track cashier sales and performance'
            : 'All transactions across branches'
        } 
      />
      
      <div className="p-6 max-w-7xl mx-auto space-y-6">
        {/* Branch Selector for Admin - Prominent */}
        {isAdmin && branches.length > 0 && (
          <div className="bg-linear-to-r from-purple-500/20 to-blue-500/20 border-2 border-purple-500/40 rounded-xl p-5 shadow-lg">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="text-3xl">🏢</span>
                <div>
                  <h3 className="text-lg font-bold text-foreground">Branch Filter</h3>
                  <p className="text-sm text-muted-foreground">
                    {selectedBranchId 
                      ? `Showing: ${branches.find(b => b.id === selectedBranchId)?.name || 'Selected Branch'}`
                      : 'Showing all branches'}
                  </p>
                </div>
              </div>
              <BranchSelector />
            </div>
          </div>
        )}
        
        {/* Filter Section */}
        <div className="bg-card border-2 border-border rounded-lg p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-foreground">Filters</h3>
            <div className="flex gap-2">
              <button
                onClick={handleExportTransactions}
                className="px-4 py-2 bg-[#2C1810] hover:bg-[#3D2318] text-white font-semibold rounded-lg transition-colors flex items-center gap-2"
                title="Export Filtered Transactions to CSV"
              >
                <span>📥</span>
                <span>Export CSV</span>
              </button>
              <button
                onClick={resetFilters}
                className="px-3 py-1.5 text-sm font-semibold text-primary hover:text-primary/80 transition-colors"
              >
                Reset Filters
              </button>
            </div>
          </div>

          {/* Business Day Info Banner */}
          <div className="mb-4 p-3 bg-blue-500/10 border border-blue-500/30 rounded-lg flex items-start gap-3">
            <span className="text-2xl">ℹ️</span>
            <div className="flex-1">
              <p className="text-sm font-semibold text-blue-700 dark:text-blue-300 mb-1">
                About Business Day
              </p>
              <p className="text-xs text-muted-foreground">
                {getBusinessDayDescription()}
                <br/>
                <span className="font-medium">Example:</span> Transactions made at 3 AM on March 6 belong to March 5 business day.
              </p>
            </div>
          </div>

          {/* Simple Filters - Admin & Manager */}
          {(currentUser?.role === 'admin' || currentUser?.role === 'manager') && (
            <div className="mb-6 p-5 bg-card border-2 border-primary/30 rounded-xl shadow-lg">
              
              {/* Visual Filter Summary - Shows Current Selection */}
              {(selectedBranchId || cashierFilter !== 'all' || filterDate || (dateFilter === 'custom' && customStartDate && customEndDate) || useTimeFilter || !showCancelled || statusFilter !== 'all' || paymentFilter !== 'all') ? (
                <div className="mb-5 p-4 bg-primary/10 border-2 border-primary/40 rounded-xl">
                  <div className="flex flex-wrap items-center gap-4 text-lg">
                    <span className="font-bold text-foreground">Filtering:</span>
                    {selectedBranchId && (
                      <span className="inline-flex items-center gap-2 px-4 py-2 bg-purple-500/20 text-purple-700 dark:text-purple-300 rounded-full font-bold border-2 border-purple-500/40">
                        <span className="text-xl">🏢</span>
                        {branches.find(b => b.id === selectedBranchId)?.name || 'Branch'}
                      </span>
                    )}
                    {cashierFilter !== 'all' && (
                      <span className="inline-flex items-center gap-2 px-4 py-2 bg-blue-500/20 text-blue-700 dark:text-blue-300 rounded-full font-bold border-2 border-blue-500/40">
                        <span className="text-xl">👤</span>
                        {getSelectedCashierName()}
                      </span>
                    )}
                    {filterDate && (
                      <span className="inline-flex items-center gap-2 px-4 py-2 bg-[#2C1810]/20 text-[#2C1810] dark:text-[#D4AF37] rounded-full font-bold border-2 border-[#D4AF37]/40">
                        <span className="text-xl">📅</span>
                        {new Date(filterDate + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                      </span>
                    )}
                    {dateFilter === 'custom' && customStartDate && customEndDate && (
                      <span className="inline-flex items-center gap-2 px-4 py-2 bg-green-500/20 text-green-700 dark:text-green-300 rounded-full font-bold border-2 border-green-500/40">
                        <span className="text-xl">📆</span>
                        {new Date(customStartDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} — {new Date(customEndDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </span>
                    )}
                    {useTimeFilter && filterDate && (
                      <span className="inline-flex items-center gap-2 px-4 py-2 bg-purple-500/20 text-purple-700 dark:text-purple-300 rounded-full font-bold border-2 border-purple-500/40">
                        <span className="text-xl">🕐</span>
                        {formatTimeDisplay(startTime)} - {formatTimeDisplay(endTime)}
                      </span>
                    )}
                    {!showCancelled && (
                      <span className="inline-flex items-center gap-2 px-4 py-2 bg-red-500/20 text-red-700 dark:text-red-300 rounded-full font-bold border-2 border-red-500/40">
                        <span className="text-xl">🚫</span>
                        Hiding Cancelled
                      </span>
                    )}
                    {statusFilter !== 'all' && (
                      <span className="inline-flex items-center gap-2 px-4 py-2 bg-yellow-500/20 text-yellow-700 dark:text-yellow-300 rounded-full font-bold border-2 border-yellow-500/40">
                        <span className="text-xl">📋</span>
                        Status: {statusFilter}
                      </span>
                    )}
                    {paymentFilter !== 'all' && (
                      <span className="inline-flex items-center gap-2 px-4 py-2 bg-purple-500/20 text-purple-700 dark:text-purple-300 rounded-full font-bold border-2 border-purple-500/40">
                        <span className="text-xl">💳</span>
                        {paymentFilter === 'cash' ? 'Cash Only' : 'M-Pesa Only'}
                      </span>
                    )}
                    <span className="font-bold text-primary ml-auto">
                      {filteredTransactions.length} found
                    </span>
                    <button
                      onClick={resetFilters}
                      className="px-4 py-2 bg-[#2C1810] hover:bg-[#3D2318] text-white font-bold rounded-lg transition-colors flex items-center gap-2"
                    >
                      👁️ SHOW ALL
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mb-5 p-4 bg-[#2C1810]/10 border-2 border-[#D4AF37]/40 rounded-xl">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">✅</span>
                      <span className="text-lg font-bold text-[#2C1810] dark:text-[#D4AF37]">
                        Showing ALL {transactions.length} transactions
                      </span>
                    </div>
                  </div>
                </div>
              )}
              
              {/* Simple Filter - Cashier & Date */}
              <div className={`grid grid-cols-1 gap-6 ${currentUser?.role === 'admin' ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
                
                {/* Cashier Filter - ADMIN & MANAGER */}
                {(currentUser?.role === 'admin' || currentUser?.role === 'manager') && (
                  <div className="p-4 bg-blue-500/10 border-2 border-blue-500/30 rounded-xl">
                    <label className="flex items-center gap-2 text-lg font-bold text-foreground mb-3">
                      <span className="text-2xl">👤</span>
                      <span>Select Cashier</span>
                    </label>
                    <select
                      value={cashierFilter}
                      onChange={(e) => {
                        setCashierFilter(e.target.value)
                        setCurrentPage(1)
                      }}
                      className="w-full px-4 py-4 border-2 border-blue-500/50 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 bg-background text-foreground font-bold text-lg"
                      disabled={filteredCashiers.length === 0}
                    >
                      <option value="all">
                        {filteredCashiers.length === 0 
                          ? '⚠️ No cashiers in this branch' 
                          : isAdmin && selectedBranchId 
                            ? `👥 All Cashiers in ${branches.find(b => b.id === selectedBranchId)?.name || 'Branch'} (${filteredCashiers.length})`
                            : `👥 All Cashiers (${filteredCashiers.length})`
                        }
                      </option>
                      {filteredCashiers.map(cashier => (
                        <option key={cashier.id} value={cashier.id}>
                          {cashier.name}
                        </option>
                      ))}
                    </select>
                    <p className="mt-2 text-xs text-blue-600 dark:text-blue-400 font-medium">
                      💡 {currentUser?.role === 'manager'
                        ? `Showing cashiers from your branch (${filteredCashiers.length})`
                        : isAdmin && selectedBranchId
                          ? `Showing ${filteredCashiers.length} cashier${filteredCashiers.length === 1 ? '' : 's'} from ${branches.find(b => b.id === selectedBranchId)?.name || 'selected branch'}`
                          : `Filter by cashier (${filteredCashiers.length} total)`
                      }
                    </p>
                  </div>
                )}

                {/* Date Filter */}
                <div className="p-4 bg-green-500/10 border-2 border-green-500/30 rounded-xl">
                  <label className="flex items-center gap-2 text-lg font-bold text-foreground mb-3">
                    <span className="text-2xl">📅</span>
                    <span>Select Date</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={filterDate}
                      onChange={(e) => {
                        setFilterDate(e.target.value)
                        setCurrentPage(1)
                      }}
                      className="flex-1 px-4 py-4 border-2 border-green-500/50 rounded-xl focus:outline-none focus:ring-2 focus:ring-green-500 bg-background text-foreground font-bold text-lg"
                    />
                    {filterDate && (
                      <button
                        onClick={() => {
                          setFilterDate('')
                          setCurrentPage(1)
                        }}
                        className="px-4 py-4 bg-red-500 hover:bg-red-600 text-white rounded-xl font-bold text-lg"
                        title="Clear date"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  {/* Quick date buttons */}
                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={() => {
                        const dateStr = getBusinessDayDateString() // Use current business day, not calendar date
                        setFilterDate(dateStr)
                        setCurrentPage(1)
                      }}
                      className={`flex-1 px-3 py-2 font-bold rounded-lg transition-colors ${
                        filterDate === getBusinessDayDateString()
                          ? 'bg-green-500 text-white'
                          : 'bg-green-500/20 text-green-700 dark:text-green-300 hover:bg-green-500/30'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      onClick={() => {
                        const dateStr = getYesterdayBusinessDayDateString() // Use yesterday's business day
                        setFilterDate(dateStr)
                        setCurrentPage(1)
                      }}
                      className={`flex-1 px-3 py-2 font-bold rounded-lg transition-colors ${
                        filterDate === getYesterdayBusinessDayDateString()
                          ? 'bg-green-500 text-white'
                          : 'bg-green-500/20 text-green-700 dark:text-green-300 hover:bg-green-500/30'
                      }`}
                    >
                      Yesterday
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-green-600 dark:text-green-400 font-medium">
                    💡 Pick a date or use quick buttons
                  </p>
                  {/* Custom Date Range */}
                  <div className="mt-3 pt-3 border-t border-green-500/30">
                    <button
                      onClick={() => {
                        setDateFilter('custom')
                        setFilterDate('')
                        setMonthFilter('')
                        setCurrentPage(1)
                      }}
                      className={`w-full px-3 py-2 font-bold rounded-lg transition-colors ${
                        dateFilter === 'custom'
                          ? 'bg-green-500 text-white'
                          : 'bg-green-500/20 text-green-700 dark:text-green-300 hover:bg-green-500/30'
                      }`}
                    >
                      📅 Custom Range
                    </button>
                    {dateFilter === 'custom' && (
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        <div>
                          <label className="block text-xs font-semibold text-green-600 dark:text-green-400 mb-1">From</label>
                          <input
                            type="date"
                            value={customStartDate}
                            onChange={(e) => {
                              setCustomStartDate(e.target.value)
                              setCurrentPage(1)
                            }}
                            className="w-full px-3 py-2 border-2 border-green-500/50 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 bg-background text-foreground font-medium"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-green-600 dark:text-green-400 mb-1">To</label>
                          <input
                            type="date"
                            value={customEndDate}
                            onChange={(e) => {
                              setCustomEndDate(e.target.value)
                              setCurrentPage(1)
                            }}
                            className="w-full px-3 py-2 border-2 border-green-500/50 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 bg-background text-foreground font-medium"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Time Filter - ADMIN ONLY */}
                {currentUser?.role === 'admin' && (
                  <div className="p-4 bg-purple-500/10 border-2 border-purple-500/30 rounded-xl">
                    <div className="flex items-center justify-between mb-3">
                      <label className="flex items-center gap-2 text-lg font-bold text-foreground">
                        <span className="text-2xl">🕐</span>
                        <span>Time</span>
                      </label>
                      <button
                        onClick={() => setUseTimeFilter(!useTimeFilter)}
                        className={`px-4 py-1.5 text-sm font-bold rounded-lg transition-colors ${
                          useTimeFilter
                            ? 'bg-purple-500 text-white'
                            : 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/50'
                        }`}
                      >
                        {useTimeFilter ? '✓ ON' : 'OFF'}
                      </button>
                    </div>
                    {useTimeFilter ? (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-semibold text-purple-600 dark:text-purple-400 mb-1">From</label>
                          <input
                            type="time"
                            value={startTime}
                            onChange={(e) => {
                              setStartTime(e.target.value)
                              setCurrentPage(1)
                            }}
                            className="w-full px-3 py-3 border-2 border-purple-500/50 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 bg-background text-foreground font-bold text-base"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-purple-600 dark:text-purple-400 mb-1">To</label>
                          <input
                            type="time"
                            value={endTime}
                            onChange={(e) => {
                              setEndTime(e.target.value)
                              setCurrentPage(1)
                            }}
                            className="w-full px-3 py-3 border-2 border-purple-500/50 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 bg-background text-foreground font-bold text-base"
                          />
                        </div>
                        <div className="text-sm text-purple-600 dark:text-purple-400 font-medium text-center py-1 bg-purple-500/10 rounded-lg">
                          {formatTimeDisplay(startTime)} — {formatTimeDisplay(endTime)}
                        </div>
                        {!filterDate && (
                          <div className="text-xs text-orange-600 dark:text-orange-400 text-center">
                            ⚠️ Select a date for time filter to apply
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-sm text-muted-foreground text-center py-6">
                        Turn on to filter by time range
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
          
          {currentUser?.role === 'cashier' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Date Filter with Calendar */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  📅 Pick a Date
                </label>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={filterDate}
                    onChange={(e) => {
                      setFilterDate(e.target.value)
                      setMonthFilter('') // Clear month filter when specific date is selected
                      setCurrentPage(1)
                    }}
                    className="flex-1 px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                  />
                  {filterDate && (
                    <button
                      onClick={() => {
                        setFilterDate('')
                        setCurrentPage(1)
                      }}
                      className="px-3 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg font-bold"
                      title="Clear date"
                    >
                      ✕
                    </button>
                  )}
                </div>
                {/* Quick date buttons */}
                <div className="flex gap-2 mt-2">
                  <button
                    onClick={() => {
                      const dateStr = getBusinessDayDateString() // Use current business day, not calendar date
                      setFilterDate(dateStr)
                      setMonthFilter('')
                      setCurrentPage(1)
                    }}
                    className={`flex-1 px-2 py-1 text-sm font-bold rounded-lg transition-colors ${
                      filterDate === getBusinessDayDateString()
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-primary/20 text-foreground hover:bg-primary/30'
                    }`}
                  >
                    Today
                  </button>
                  <button
                    onClick={() => {
                      const dateStr = getYesterdayBusinessDayDateString() // Use yesterday's business day
                      setFilterDate(dateStr)
                      setMonthFilter('')
                      setCurrentPage(1)
                    }}
                    className={`flex-1 px-2 py-1 text-sm font-bold rounded-lg transition-colors ${
                      filterDate === getYesterdayBusinessDayDateString()
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-primary/20 text-foreground hover:bg-primary/30'
                    }`}
                  >
                    Yesterday
                  </button>
                  <button
                    onClick={() => {
                      setDateFilter('custom')
                      setFilterDate('')
                      setMonthFilter('')
                      setCurrentPage(1)
                    }}
                    className={`flex-1 px-2 py-1 text-sm font-bold rounded-lg transition-colors ${
                      dateFilter === 'custom'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-primary/20 text-foreground hover:bg-primary/30'
                    }`}
                  >
                    Custom
                  </button>
                </div>
                {dateFilter === 'custom' && (
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground mb-1">From</label>
                      <input
                        type="date"
                        value={customStartDate}
                        onChange={(e) => {
                          setCustomStartDate(e.target.value)
                          setCurrentPage(1)
                        }}
                        className="w-full px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground mb-1">To</label>
                      <input
                        type="date"
                        value={customEndDate}
                        onChange={(e) => {
                          setCustomEndDate(e.target.value)
                          setCurrentPage(1)
                        }}
                        className="w-full px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Month Filter */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  📆 Filter by Month
                </label>
                <select
                  value={monthFilter}
                  onChange={(e) => {
                    setMonthFilter(e.target.value)
                    setFilterDate('') // Clear date filter when month is selected
                    setCurrentPage(1)
                  }}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                >
                  <option value="">All Months</option>
                  {availableMonths.map(month => {
                    const [year, monthNum] = month.split('-')
                    const date = new Date(year, monthNum - 1)
                    const monthName = date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
                    return (
                      <option key={month} value={month}>
                        {monthName}
                      </option>
                    )
                  })}
                </select>
              </div>

              {/* Payment Method Filter */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  💳 Payment Method
                </label>
                <select
                  value={paymentFilter}
                  onChange={(e) => {
                    setPaymentFilter(e.target.value)
                    setCurrentPage(1)
                  }}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                >
                  <option value="all">All Methods</option>
                  <option value="cash">💵 Cash Only</option>
                  <option value="mpesa">📱 M-Pesa Only</option>
                  <option value="split">💳 Split Payment Only</option>
                  <option value="credit">📋 Credit Only</option>
                </select>
              </div>

              {/* Status Filter (completed / pending cancellation / cancelled) */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  📋 Status
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value)
                    setCurrentPage(1)
                  }}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                >
                  <option value="all">All</option>
                  <option value="completed">✅ Completed</option>
                  <option value="pending_cancellation">⏳ Pending cancellation</option>
                  <option value="cancelled">❌ Cancelled</option>
                </select>
              </div>
            </div>
          )}
          
            {/* Shift Filter (cashier only) */}
            {currentUser?.role === 'cashier' && dateFilteredShifts.length > 0 && (
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  My Shifts {filterDate || dateFilter === 'today' ? '' : '(All Dates)'}
                </label>
                <select
                  value={selectedShiftId}
                  onChange={(e) => {
                    setSelectedShiftId(e.target.value)
                    setCurrentPage(1)
                  }}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                >
                  <option value="all">📅 All Shifts ({dateFilteredShifts.length})</option>
                  {dateFilteredShifts.map(shift => (
                    <option key={shift.id} value={shift.id}>
                      {formatShiftLabel(shift)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Admin Trash Bin Button */}
            {currentUser?.role === 'admin' && (
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Admin Actions
                </label>
                <button
                  onClick={() => setShowTrashBin(true)}
                  className="w-full px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  <span>🗑️</span>
                  <span>Trash Bin</span>
                </button>
              </div>
            )}

          {/* Show Cancelled Transactions Toggle */}
          <div className="mt-4 pt-4 border-t border-border">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showCancelled}
                onChange={(e) => {
                  setShowCancelled(e.target.checked)
                  setCurrentPage(1)
                }}
                className="w-4 h-4 rounded border-border text-primary focus:ring-2 focus:ring-primary"
              />
              <span className="text-sm font-medium text-foreground">
                Show cancelled transactions
              </span>
            </label>
          </div>

          {/* Custom Date Range Inputs */}
          {dateFilter === 'custom' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 pt-4 border-t border-border">
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Start Date
                </label>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => {
                    setCustomStartDate(e.target.value)
                    setCurrentPage(1)
                  }}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  End Date
                </label>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => {
                    setCustomEndDate(e.target.value)
                    setCurrentPage(1)
                  }}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                />
              </div>
            </div>
          )}

        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">Total Transactions</div>
            <div className="text-2xl font-bold text-foreground">{summary.count}</div>
          </div>
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">Total Revenue</div>
            <div className="text-2xl font-bold text-primary">{BUSINESS_INFO.currency} {summary.total.toLocaleString()}</div>
          </div>
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">Cash Sales</div>
            <div className="text-2xl font-bold text-green-600">{BUSINESS_INFO.currency} {summary.cashTotal.toLocaleString()}</div>
          </div>
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">M-Pesa Sales</div>
            <div className="text-2xl font-bold text-blue-600">{BUSINESS_INFO.currency} {summary.mpesaTotal.toLocaleString()}</div>
          </div>
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">Credit Sales</div>
            <div className="text-sm text-orange-600 mb-1">(Not Yet Paid)</div>
            <div className="text-2xl font-bold text-orange-600">{BUSINESS_INFO.currency} {summary.creditTotal.toLocaleString()}</div>
          </div>
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">Split Sales</div>
            <div className="text-2xl font-bold text-purple-600">{BUSINESS_INFO.currency} {summary.splitTotal.toLocaleString()}</div>
          </div>
        </div>

        {/* Transactions Table */}
        <div className="bg-card border-2 border-border rounded-lg shadow-sm overflow-hidden">
          <div className="p-6 border-b border-border">
            <h3 className="text-lg font-bold text-foreground">
              Transactions ({filteredTransactions.length})
            </h3>
          </div>

          {loading ? (
            <div className="p-12 text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
              <p className="text-muted-foreground">Loading transactions...</p>
            </div>
          ) : filteredTransactions.length === 0 ? (
            <div className="p-12 text-center">
              <div className="text-6xl mb-4">📊</div>
              <h3 className="text-xl font-semibold text-foreground mb-2">
                No transactions found
              </h3>
              {transactions.length > 0 ? (
                <>
                  <p className="text-muted-foreground mb-2">
                    Your filters are hiding {transactions.length} transactions
                  </p>
                  <div className="mb-4 text-sm text-muted-foreground">
                    Active filters:
                    {selectedBranchId && <div>🏢 Branch: {branches.find(b => b.id === selectedBranchId)?.name}</div>}
                    {cashierFilter !== 'all' && <div>👤 Cashier: {getSelectedCashierName()}</div>}
                    {filterDate && <div>📅 Date: {new Date(filterDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div>}
                    {paymentFilter !== 'all' && <div>💳 Payment: {paymentFilter}</div>}
                    {statusFilter !== 'all' && <div>📋 Status: {statusFilter}</div>}
                    {!showCancelled && <div>🚫 Hiding cancelled transactions</div>}
                  </div>
                  <button
                    onClick={resetFilters}
                    className="px-6 py-3 bg-[#2C1810] hover:bg-[#3D2318] text-white font-bold rounded-lg transition-colors text-lg"
                  >
                    👁️ SHOW ALL {transactions.length} TRANSACTIONS
                  </button>
                </>
              ) : (
                <p className="text-muted-foreground">
                  No transactions have been recorded yet
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-muted/50 border-b border-border">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                        Date & Time
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                        Transaction ID
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                        Items
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                        Payment Method
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                        Amount
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                        Cashier
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paginatedTransactions.map((transaction) => (
                      <tr
                        key={transaction.id}
                        onClick={() => setSelectedTransaction(transaction)}
                        className={`hover:bg-muted/40 cursor-pointer transition-colors ${
                          transaction.paymentStatus === 'cancelled' ? 'opacity-60 bg-destructive/5' : ''
                        } ${
                          transaction.paymentStatus === 'pending_cancellation' ? 'bg-amber-500/10' : ''
                        }`}
                      >
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm font-medium text-foreground">
                            {formatBusinessDayDate(transaction.timestamp)}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            {formatTime(transaction.timestamp)}
                          </div>
                          {(() => {
                            const actualDate = formatDate(transaction.timestamp);
                            const businessDate = formatBusinessDayDate(transaction.timestamp);
                            return actualDate !== businessDate && (
                              <div className="text-xs text-blue-600 dark:text-blue-400 mt-1" title={`Actual time: ${actualDate} ${formatTime(transaction.timestamp)}`}>
                                📅 Business Day
                              </div>
                            );
                          })()}
                          {transaction.paymentStatus === 'cancelled' && (
                            <div className="text-xs text-destructive font-semibold mt-1">
                              CANCELLED
                            </div>
                          )}
                          {transaction.paymentStatus === 'pending_cancellation' && (
                            <div className="text-xs text-amber-600 dark:text-amber-400 font-semibold mt-1">
                              Waiting for approval
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm font-mono text-foreground">
                            {transaction.id && typeof transaction.id === 'string' 
                              ? transaction.id.slice(-8) 
                              : 'N/A'}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm text-foreground">
                            {transaction.items?.length || 0} items
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            transaction.paymentMethod === 'mpesa'
                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400'
                              : transaction.paymentMethod === 'split'
                              ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400'
                              : transaction.paymentMethod === 'credit'
                              ? 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400'
                              : 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                          }`}>
                            {transaction.paymentMethod === 'mpesa' ? '📱 M-Pesa' : 
                             transaction.paymentMethod === 'split' ? '💳 Split Payment' :
                             transaction.paymentMethod === 'credit' ? '📋 Credit' : '💵 Cash'}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm font-bold text-primary">
                            {BUSINESS_INFO.currency} {(transaction.total || 0).toLocaleString()}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm text-muted-foreground">
                            {getFirstName(transaction.cashier || transaction.cashierName || 'N/A')}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="px-6 py-4 border-t border-border bg-muted/20 flex items-center justify-between">
                  <div className="text-sm text-muted-foreground">
                    Showing {((currentPage - 1) * itemsPerPage) + 1} to {Math.min(currentPage * itemsPerPage, filteredTransactions.length)} of {filteredTransactions.length} transactions
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="px-4 py-2 bg-primary text-primary-foreground rounded-lg font-semibold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Previous
                    </button>
                    <div className="flex items-center gap-2 px-4">
                      <span className="text-sm text-foreground">
                        Page {currentPage} of {totalPages}
                      </span>
                    </div>
                    <button
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="px-4 py-2 bg-primary text-primary-foreground rounded-lg font-semibold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>


      {selectedTransaction ? (
        <TransactionDetailsModal
          transaction={selectedTransaction}
          currentUser={currentUser}
          onClose={() => setSelectedTransaction(null)}
          onCancel={handleCancelTransaction}
          onRequestCancellation={handleRequestCancellation}
        />
      ) : null}

      {showTrashBin ? (
        <AdminTrashBin
          adminId={getAdminIdForStorage(currentUser)}
          onClose={() => setShowTrashBin(false)}
          onRestore={() => loadTransactions()}
        />
      ) : null}
    </div>
  );
}
