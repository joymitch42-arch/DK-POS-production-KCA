"use client"

import { useState, useEffect, useRef } from "react"
import { toast } from "sonner"
import TopBar from "../components/TopBar"
import DashboardCard from "../components/DashboardCard"
import RecentTransactions from "../components/RecentTransactions"
import AccountabilityModal from "../components/AccountabilityModal"
import { BranchBadge } from "../components/BranchSelector"
import { useBranchContext } from "../contexts/BranchContext"
import { readSharedData } from "../utils/storage"
import { getAdminIdForStorage } from "../utils/auth"
import { startCashierShift, endCashierShift, getActiveCashierShift } from "../utils/cashierSessions"
import { getBusinessDayDateString, isInBusinessDay } from "../utils/businessDay"
import { calculateTransactionMetrics, filterByShift } from "../utils/transactionCalculations"
import { addChangeListener } from "../lib/realtimeSync"
import { BUSINESS_INFO } from '../lib/settings'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../components/ui/alert-dialog'

export default function CashierDashboard({ currentUser }) {
  const { branches } = useBranchContext()
  const cashierBranchId = currentUser?.branchId
  const getTransactionTimestamp = (transaction) => (
    transaction?.timestamp || transaction?.createdAt || transaction?.created_at || null
  )
  
  const [dashboardData, setDashboardData] = useState({
    dailyTotal: 0,
    cashTotal: 0,
    mpesaTotal: 0,
    transactionsCount: 0,
    averageSale: 0,
    recentTransactions: [],
    fullTransactions: []
  })
  const [showAccountabilityModal, setShowAccountabilityModal] = useState(false)
  const [accountabilityType, setAccountabilityType] = useState(null)
  const [activeShift, setActiveShift] = useState(null)
  const [isLoadingShift, setIsLoadingShift] = useState(false)
  const [showEndShiftDialog, setShowEndShiftDialog] = useState(false)
  
  // Date filter state
  const [filterDate, setFilterDate] = useState(getBusinessDayDateString())
  const [showDatePicker, setShowDatePicker] = useState(false)
  const datePickerRef = useRef(null)

  // Load active shift — refresh frequently to keep transactionIds current
  useEffect(() => {
    const loadActiveShift = async () => {
      if (!currentUser || currentUser.role !== 'cashier') {
        setActiveShift(null)
        return
      }
      try {
        const result = await getActiveCashierShift(currentUser)
        console.log('🔍 CashierDashboard: Active shift loaded:', result.shift ? 'Found' : 'None')
        setActiveShift(result.shift)
      } catch (error) {
        console.error('Error loading active shift:', error)
        setActiveShift(null)
      }
    }
    loadActiveShift()
    // Refresh shift status every 10 seconds so transactionIds stays current
    const interval = setInterval(loadActiveShift, 10000)
    
    // Listen for shift start/end events for immediate updates
    const onShiftChanged = () => loadActiveShift()
    window.addEventListener('cashier-shift-changed', onShiftChanged)
    
    return () => {
      clearInterval(interval)
      window.removeEventListener('cashier-shift-changed', onShiftChanged)
    }
  }, [currentUser])

  // Close date picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (datePickerRef.current && !datePickerRef.current.contains(event.target)) {
        setShowDatePicker(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    const loadDashboardData = async () => {
      try {
        // Early return if no user is logged in
        if (!currentUser || !currentUser.id) {
          console.warn('⚠️ CashierDashboard: No user logged in yet')
          return
        }
        
        const userId = currentUser.id
        
        // Read from SHARED storage for transactions (visible to all users)
        const adminId = getAdminIdForStorage(currentUser)
        if (!adminId) {
          console.error('❌ CashierDashboard: Invalid adminId, cannot load dashboard')
          return
        }
        const sharedData = await readSharedData(adminId)
        const allTransactions = sharedData.transactions || []
        
        // Filter transactions created by THIS cashier only
        const cashierTransactions = allTransactions.filter(t => t.userId === userId)
        
        // Calculate metrics based on active shift OR selected date
        let metricsTransactions = []
        
        if (activeShift) {
          // If there's an active shift, use filterByShift from centralized utility
          metricsTransactions = filterByShift(cashierTransactions, activeShift)
        } else {
          // No active shift - show date-filtered transactions (using business day boundary)
          metricsTransactions = cashierTransactions.filter(t => {
            const transactionTimestamp = getTransactionTimestamp(t)
            if (!transactionTimestamp) return false
            return isInBusinessDay(transactionTimestamp, filterDate)
          })
        }
        
        // Calculate metrics using centralized utility
        const metrics = calculateTransactionMetrics(metricsTransactions, false)
        const dailyTotal = metrics.totalSales
        const cashTotal = metrics.cashTotal
        const mpesaTotal = metrics.mpesaTotal
        const transactionsCount = metrics.transactionCount
        const averageSale = Math.round(metrics.averageTransaction)
        
        // Format ALL cashier transactions for Recent Transactions (allows shift filter to work across dates)
        const allFormattedTransactions = cashierTransactions
          .sort((a, b) => {
            const bTime = new Date(getTransactionTimestamp(b) || 0).getTime()
            const aTime = new Date(getTransactionTimestamp(a) || 0).getTime()
            return bTime - aTime
          })
          .map(t => {
            // Use timestamp or createdAt (Supabase) for time calculation
            const txnTime = getTransactionTimestamp(t)
            const txnDate = new Date(txnTime)
            const timeDiff = Date.now() - txnDate.getTime()
            const minutes = Math.floor(timeDiff / 60000)
            const hours = Math.floor(minutes / 60)
            const days = Math.floor(hours / 24)
            
            // Only debug log for SEVERELY wrong timestamps (> 24 hours off expected)
            // Removed verbose logging for normal timestamps to reduce console spam
            
            let timeAgo
            if (days > 0) timeAgo = `${days}d ago`
            else if (hours > 0) timeAgo = `${hours}h ago`
            else if (minutes > 0) timeAgo = `${minutes} min ago`
            else timeAgo = 'Just now'
            
            return {
              id: t.id,
              type: t.paymentMethod === 'mpesa' ? 'M-Pesa' : 
                    t.paymentMethod === 'credit' ? 'Credit' :
                    t.paymentMethod === 'split' ? 'Split Payment' : 'Cash',
              amount: t.total ?? 0,
              time: timeAgo,
              items: t.items?.length || t.itemCount || 0
            }
          })
        
        setDashboardData({
          dailyTotal,
          cashTotal,
          mpesaTotal,
          transactionsCount,
          averageSale,
          recentTransactions: allFormattedTransactions, // All transactions for filtering
          fullTransactions: cashierTransactions // All full transactions for shift filter
        })
      } catch (error) {
        console.error('Error loading dashboard data:', error)
      }
    }
    
    loadDashboardData()
    
    // 🚀 INSTANT UPDATE: Listen for new transaction events from POS
    // This provides instant updates without waiting for storage round-trip
    const handleNewTransaction = (event) => {
      const { transaction, adminId: txnAdminId } = event.detail || {}
      if (!transaction) return
      
      // Only process if this is our admin's transaction
      const currentAdminId = getAdminIdForStorage(currentUser)
      if (txnAdminId !== currentAdminId) return
      
      // Only process if this is the current cashier's transaction
      if (transaction.userId !== currentUser?.id && transaction.cashierId !== currentUser?.id) return
      
      console.log('🚀 CashierDashboard: INSTANT transaction update received', transaction.id?.substring(0, 8))
      
      // Add the new transaction immediately to state
      setDashboardData(prevData => {
        if (!prevData) return prevData
        
        // Calculate time ago for the new transaction
        const timeDiff = Date.now() - new Date(transaction.timestamp).getTime()
        const minutes = Math.floor(timeDiff / 60000)
        const hours = Math.floor(minutes / 60)
        const days = Math.floor(hours / 24)
        let timeAgo = days > 0 ? `${days}d ago` : hours > 0 ? `${hours}h ago` : minutes > 0 ? `${minutes} min ago` : 'Just now'
        
        const newFormattedTxn = {
          id: transaction.id,
          type: transaction.paymentMethod === 'mpesa' ? 'M-Pesa' : 
                transaction.paymentMethod === 'credit' ? 'Credit' :
                transaction.paymentMethod === 'split' ? 'Split Payment' : 'Cash',
          amount: transaction.total ?? 0,
          time: timeAgo,
          items: transaction.items?.length || transaction.itemCount || 0
        }
        
        // Check if already exists (avoid duplicates)
        const exists = prevData.recentTransactions?.some(t => t.id === transaction.id)
        if (exists) return prevData
        
        // CRITICAL ACCOUNTING: Calculate new totals (EXCLUDE credit sales from revenue)
        // Credit sales are accounts receivable, not collected revenue
        const transactionAmount = transaction.total || 0
        const isCredit = transaction.paymentMethod === 'credit'
        
        // Only add to daily total if NOT credit (credit is accounts receivable, not revenue)
        const newDailyTotal = isCredit ? prevData.dailyTotal : prevData.dailyTotal + transactionAmount
        
        const newCashTotal = transaction.paymentMethod === 'cash' || transaction.paymentMethod === 'split'
          ? prevData.cashTotal + (transaction.splitPayment?.cashAmount || transaction.total || 0)
          : prevData.cashTotal
        const newMpesaTotal = transaction.paymentMethod === 'mpesa' || transaction.paymentMethod === 'split'
          ? prevData.mpesaTotal + (transaction.splitPayment?.mpesaAmount || (transaction.paymentMethod === 'mpesa' ? transaction.total : 0))
          : prevData.mpesaTotal
        
        // Only increment count for non-credit, or always? Let's keep all transactions in count
        const newCount = prevData.transactionsCount + 1
        
        return {
          ...prevData,
          dailyTotal: newDailyTotal,
          cashTotal: newCashTotal,
          mpesaTotal: newMpesaTotal,
          transactionsCount: newCount,
          averageSale: newCount > 0 ? Math.round(newDailyTotal / newCount) : 0,
          recentTransactions: [newFormattedTxn, ...(prevData.recentTransactions || [])],
          fullTransactions: [transaction, ...(prevData.fullTransactions || [])]
        }
      })
    }
    window.addEventListener('newTransaction', handleNewTransaction)
    
    // Real-time listener for instant transaction updates (Supabase)
    const unsubscribeTransactions = addChangeListener('transactions', (event) => {
      console.log('💳 Cashier Dashboard: transaction update from Supabase', event.eventType)
      loadDashboardData()
    })
    
    // FALLBACK: Listen for local storage updates (IndexedDB writes)
    // ONLY react to user-initiated writes (source: 'local'), NOT background cache updates
    const handleStorageRefresh = (event) => {
      const { storeName, source } = event.detail || {}
      // Ignore background cache updates to prevent infinite reload loops
      if (source === 'background-cache') return
      if (storeName === 'transactions') {
        console.log('💳 Cashier Dashboard: local transaction storage update')
        loadDashboardData()
      }
    }
    window.addEventListener('storageRefresh', handleStorageRefresh)
    
    // Listen for Supabase sync completion for data consistency
    const handleSupabaseSyncComplete = (event) => {
      const { stores } = event.detail || {}
      if (stores?.includes('transactions')) {
        console.log('☁️ Cashier Dashboard: Supabase sync complete, refreshing...')
        loadDashboardData()
      }
    }
    window.addEventListener('supabaseSyncComplete', handleSupabaseSyncComplete)
    
    // Fallback refresh every 60 seconds
    const interval = setInterval(loadDashboardData, 60000)
    
    return () => {
      window.removeEventListener('newTransaction', handleNewTransaction)
      unsubscribeTransactions()
      window.removeEventListener('storageRefresh', handleStorageRefresh)
      window.removeEventListener('supabaseSyncComplete', handleSupabaseSyncComplete)
      clearInterval(interval)
    }
  }, [currentUser, filterDate, activeShift])

  const handleStartShift = async () => {
    setIsLoadingShift(true)
    const result = await startCashierShift(currentUser)
    setIsLoadingShift(false)
    if (result.success) {
      setActiveShift(result.shift)
      toast.success('Shift Started', {
        description: `Your shift started at ${new Date(result.shift.sessionStartTime).toLocaleTimeString('en-KE')}`,
        duration: 5000
      })
    } else {
      toast.error('Failed to Start Shift', {
        description: result.error || 'Could not start shift. Please try again.',
        duration: 5000
      })
    }
  }

  const handleEndShift = async () => {
    setShowEndShiftDialog(false)
    setIsLoadingShift(true)
    const result = await endCashierShift(currentUser)
    setIsLoadingShift(false)
    if (result.success) {
      setActiveShift(null)
      toast.success('Shift Ended', {
        description: 'Your shift has been ended. Thank you for your work today!',
        duration: 5000
      })
    } else {
      toast.error('Failed to End Shift', {
        description: result.error || 'Could not end shift. Please try again.',
        duration: 5000
      })
    }
  }

  const formatTime = (isoString) => {
    if (!isoString) return 'N/A'
    return new Date(isoString).toLocaleTimeString('en-KE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
  }

  const formatDateTime = (isoString) => {
    if (!isoString) return 'N/A'
    return new Date(isoString).toLocaleString('en-KE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Cashier Dashboard" subtitle="Your daily sales summary" />

      <div className="p-6 flex-1">
        {/* Branch Assignment Warning */}
        {!cashierBranchId && (
          <div className="mb-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
            <p className="text-sm font-semibold text-red-800 dark:text-red-200">
              🚨 CRITICAL: No branch assigned! Contact admin immediately. You cannot create transactions without a branch.
            </p>
          </div>
        )}
        
        {/* Branch Badge */}
        {cashierBranchId && (
          <div className="mb-4 flex items-center gap-2">
            <BranchBadge />
            <span className="text-xs text-muted-foreground">Your assigned branch</span>
          </div>
        )}
        
        {/* Shift Control Section */}
        <div className={`bg-card border-2 rounded-lg p-6 mb-6 shadow-sm ${
          !activeShift 
            ? 'border-yellow-500 dark:border-yellow-600 bg-yellow-50 dark:bg-yellow-900/20' 
            : 'border-[#2C1810] dark:border-[#3D2318] bg-[#2C1810]/10 dark:bg-[#2C1810]/20'
        }`}>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex-1">
              <h3 className="text-lg font-bold text-foreground mb-2">
                {!activeShift && '⚠️ '} Shift Management
              </h3>
              {activeShift ? (
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">
                    <span className="font-semibold text-[#2C1810] dark:text-[#D4AF37]">● Active Shift</span>
                  </p>
                  <p className="text-sm text-foreground">
                    Started: <span className="font-semibold">{formatDateTime(activeShift.sessionStartTime)}</span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Transactions in this shift: <span className="font-semibold text-foreground">{activeShift.transactionIds?.length || 0}</span>
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-yellow-700 dark:text-yellow-300">
                    ⚠️ No active shift running
                  </p>
                  <p className="text-sm text-muted-foreground">
                    You must start your shift to access the POS system and make sales.
                  </p>
                </div>
              )}
            </div>
            <div className="flex gap-3">
              {!activeShift ? (
                <button
                  onClick={handleStartShift}
                  disabled={isLoadingShift}
                  className="px-6 py-3 bg-[#2C1810] hover:bg-[#3D2318] text-white font-bold rounded-lg transition-all shadow-lg hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  <span>⏰</span>
                  <span>{isLoadingShift ? 'Starting...' : 'Start Shift'}</span>
                </button>
              ) : (
                <button
                  onClick={() => setShowEndShiftDialog(true)}
                  disabled={isLoadingShift}
                  className="px-6 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg transition-all shadow-lg hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  <span>🛑</span>
                  <span>{isLoadingShift ? 'Ending...' : 'End Shift'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <DashboardCard
            title={activeShift ? "Shift Total" : "Today's Total"}
            value={`${BUSINESS_INFO.currency} ${dashboardData.dailyTotal.toLocaleString()}`}
            icon="💰"
            variant="success"
            onClick={() => {
              setAccountabilityType('sales')
              setShowAccountabilityModal(true)
            }}
          />
          <DashboardCard
            title="Cash Sales"
            value={`${BUSINESS_INFO.currency} ${dashboardData.cashTotal.toLocaleString()}`}
            icon="💵"
            variant="primary"
            onClick={() => {
              setAccountabilityType('cash')
              setShowAccountabilityModal(true)
            }}
          />
          <DashboardCard
            title="M-Pesa Sales"
            value={`${BUSINESS_INFO.currency} ${dashboardData.mpesaTotal.toLocaleString()}`}
            icon="📱"
            variant="accent"
            onClick={() => {
              setAccountabilityType('mpesa')
              setShowAccountabilityModal(true)
            }}
          />
          <DashboardCard
            title={activeShift ? "Shift Transactions" : "Today's Transactions"}
            value={dashboardData.transactionsCount}
            icon="📋"
            variant="warning"
          />
        </div>

        {/* Second row for average sale */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <DashboardCard
            title="Average Sale"
            value={`${BUSINESS_INFO.currency} ${dashboardData.averageSale.toLocaleString()}`}
            icon="📈"
            variant="warning"
          />
        </div>

        <RecentTransactions 
          transactions={dashboardData.recentTransactions} 
          fullTransactions={dashboardData.fullTransactions}
          activeShift={activeShift}
        />
      </div>

      {/* Accountability Modal */}
      {showAccountabilityModal && (
        <AccountabilityModal
          type={accountabilityType}
          onClose={() => setShowAccountabilityModal(false)}
          dateRange="today"
          currentUser={currentUser}
        />
      )}

      {/* End Shift Confirmation Dialog */}
      <AlertDialog open={showEndShiftDialog} onOpenChange={setShowEndShiftDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End Your Shift?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to end your shift? All transactions will be recorded for this shift period.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isLoadingShift}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleEndShift} 
              disabled={isLoadingShift}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isLoadingShift ? 'Ending Shift...' : 'End Shift'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
