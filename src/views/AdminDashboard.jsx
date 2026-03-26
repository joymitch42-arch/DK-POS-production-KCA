"use client"

import { useState, useEffect } from "react"
import { X } from "lucide-react"
import TopBar from "../components/TopBar"
import DashboardCard from "../components/DashboardCard"
import RecentTransactions from "../components/RecentTransactions"
import AccountabilityModal from "../components/AccountabilityModal"
import ActivityFeed from "../components/ActivityFeed"
import AdminNotificationsPanel from "../components/AdminNotificationsPanel"
import { readData, readSharedData } from "../utils/storage"
import { getAdminIdForStorage } from "../utils/auth"
import { useBranchContext } from "../contexts/BranchContext"
import { BranchFilterHeader } from "../components/BranchSelector"
import { filterByBranch } from "../utils/branchUtils"
import { toast } from "sonner"
import { BUSINESS_INFO } from '../lib/settings'
import { isExpired, isExpiringSoon } from "../utils/dateHelpers"
import { getCashierShifts } from "../utils/cashierSessions"
import { getBusinessDayCutoff, getBusinessDayDateString } from "../utils/businessDay"
import { calculatePaymentMethodTotals, calculateShiftMetrics, filterByShift } from "../utils/transactionCalculations"
import { addChangeListener } from "../lib/realtimeSync"

export default function AdminDashboard({ currentUser, onPageChange }) {
  const { selectedBranchId, branches } = useBranchContext()
  const getTransactionTimestamp = (transaction) => (
    transaction?.timestamp || transaction?.createdAt || transaction?.created_at || null
  )
  const [dashboardData, setDashboardData] = useState({
    cashCollected: 0,
    mpesaCollected: 0,
    expectedTotal: 0,
    salesCount: 0,
    lowStockAlerts: 0,
    expiredItems: 0,
    expiringSoonItems: 0,
    recentTransactions: [],
    fullTransactions: [],
    totalExpenses: 0,
    profit: 0,
    spendingLimitPercentage: 50,
    isOverSpendingLimit: false
  })
  const [alertShownToday, setAlertShownToday] = useState(false)
  const [showAccountabilityModal, setShowAccountabilityModal] = useState(false)
  const [accountabilityType, setAccountabilityType] = useState(null)
  const [recentShifts, setRecentShifts] = useState([])
  const [dismissedNotifications, setDismissedNotifications] = useState(() => {
    try {
      const saved = localStorage.getItem('dismissedDashboardNotifications')
      return saved ? JSON.parse(saved) : {}
    } catch (error) {
      console.error('Error loading dismissed notifications:', error)
      return {}
    }
  })
  
  // Today's date for expenses (using 6 AM business day boundary)
  const filterDate = getBusinessDayDateString()
  const isToday = true

  useEffect(() => {
    const loadDashboardData = async () => {
      try {
        // Early return if no user is logged in
        if (!currentUser || !currentUser.id) {
          console.warn('⚠️ AdminDashboard: No user logged in yet')
          return
        }
        
        const userId = currentUser.id
        
        // Read from SHARED storage for inventory and transactions (visible to all users)
        const adminId = getAdminIdForStorage(currentUser)
        const sharedData = await readSharedData(adminId)
        let transactions = sharedData.transactions || []
        let inventory = sharedData.inventory || []
        
        // Filter by branch if a branch is selected (include shared items)
        if (selectedBranchId) {
          transactions = transactions.filter(t => !t.branchId || t.branchId === selectedBranchId)
          inventory = inventory.filter(i => !i.branchId || i.branchId === selectedBranchId)
        }
        
        // Read from user-specific storage for expenses and settings
        const userData = await readData(userId)
        let expenses = userData.expenses || []
        const settings = userData.settings || {}
        
        // Filter expenses by branch if selected (include shared expenses)
        if (selectedBranchId) {
          expenses = expenses.filter(e => !e.branchId || e.branchId === selectedBranchId)
        }
        
        // Filter transactions since 6 AM today (daily reset — business day boundary)
        const cutoffTime = getBusinessDayCutoff()
        const filteredDateTransactions = transactions.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          if (!transactionTimestamp) return false
          const transTime = new Date(transactionTimestamp).getTime()
          if (Number.isNaN(transTime)) return false
          return transTime > cutoffTime
        })
        
        // Calculate metrics from filtered transactions (whole mart earnings)
        // Include both regular sales AND loan repayments
        // Calculate payment method totals using centralized utility
        const paymentTotals = calculatePaymentMethodTotals(filteredDateTransactions, false)
        const cashCollected = paymentTotals.cashTotal
        const mpesaCollected = paymentTotals.mpesaTotal
        const expectedTotal = paymentTotals.total
        
        // Calculate expenses since 6 AM today (matches transaction filtering)
        const filteredExpenses = expenses.filter(e => {
          const expTime = new Date(e.date).getTime()
          return expTime > cutoffTime
        })
        
        const totalExpenses = filteredExpenses.reduce((sum, e) => {
          const amount = e.amount ?? 0
          // Income entries (loan repayments) should reduce expenses
          return e.type === 'income' ? sum - amount : sum + amount
        }, 0)
        
        // Calculate profit (earnings - expenses)
        const profit = expectedTotal - totalExpenses
        
        // Check spending limit (only for today)
        const spendingLimitPercentage = settings.spendingLimitPercentage || 50
        const spendingLimit = (expectedTotal * spendingLimitPercentage) / 100
        const isOverSpendingLimit = isToday && totalExpenses > spendingLimit && settings.enableSpendingAlerts !== false
        
        // Show alert if over spending limit (only once per day and only for today)
        if (isToday && isOverSpendingLimit && totalExpenses > 0 && expectedTotal > 0 && !alertShownToday) {
          toast.warning('⚠️ Spending Limit Alert', {
            description: `Expenses (${BUSINESS_INFO.currency} ${(totalExpenses || 0).toLocaleString()}) exceed ${spendingLimitPercentage}% of earnings (${BUSINESS_INFO.currency} ${(expectedTotal || 0).toLocaleString()})`,
            duration: 5000,
          })
          setAlertShownToday(true)
        }
        
        // Reset alert flag when date changes
        const lastAlertDate = localStorage.getItem('lastSpendingAlertDate')
        const todayStr = getBusinessDayDateString()
        if (lastAlertDate !== todayStr) {
          localStorage.setItem('lastSpendingAlertDate', todayStr)
          setAlertShownToday(false)
        }
        
        // Get low stock count
        const lowStockCount = inventory.filter(item => 
          item.quantity <= item.reorderLevel
        ).length
        
        // Get expired and expiring soon counts
        const expiredCount = inventory.filter(item => 
          item.expiryDate && isExpired(item.expiryDate)
        ).length
        
        const expiringSoonCount = inventory.filter(item => 
          item.expiryDate && isExpiringSoon(item.expiryDate) && !isExpired(item.expiryDate)
        ).length
        
        // Format recent transactions for selected date (last 5)
        // But pass ALL transactions to RecentTransactions for time filters to work
        const allFormattedTransactions = transactions
          .sort((a, b) => {
            const bTime = new Date(getTransactionTimestamp(b) || 0).getTime()
            const aTime = new Date(getTransactionTimestamp(a) || 0).getTime()
            return bTime - aTime
          })
          .map(t => {
            const transactionTimestamp = getTransactionTimestamp(t)
            const transactionTime = new Date(transactionTimestamp || 0).getTime()
            if (Number.isNaN(transactionTime)) {
              return {
                id: t.id,
                type: t.paymentMethod === 'mpesa' ? 'M-Pesa' : 
                      t.paymentMethod === 'credit' ? 'Credit' :
                      t.paymentMethod === 'split' ? 'Split Payment' : 'Cash',
                amount: t.total,
                time: 'Unknown time',
                items: t.itemCount,
                cashier: t.cashier || 'System',
                cashierId: t.cashierId
              }
            }
            const timeDiff = Date.now() - transactionTime
            const minutes = Math.floor(timeDiff / 60000)
            const hours = Math.floor(minutes / 60)
            const days = Math.floor(hours / 24)
            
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
              amount: t.total,
              time: timeAgo,
              items: t.itemCount,
              cashier: t.cashier || 'System', // System for transactions without assigned cashier
              cashierId: t.cashierId
            }
          })
        
        setDashboardData({
          cashCollected,
          mpesaCollected,
          expectedTotal,
          salesCount: filteredDateTransactions.length,
          lowStockAlerts: lowStockCount,
          expiredItems: expiredCount,
          expiringSoonItems: expiringSoonCount,
          recentTransactions: allFormattedTransactions, // ALL transactions for time filters
          fullTransactions: transactions, // ALL full transactions for click details
          totalExpenses,
          profit,
          spendingLimitPercentage,
          isOverSpendingLimit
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
      
      // Filter by branch if branch filter is active
      if (selectedBranchId && transaction.branchId && transaction.branchId !== selectedBranchId) return
      
      console.log('🚀 AdminDashboard: INSTANT transaction update received', transaction.id?.substring(0, 8))
      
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
        
        // Only add to cash totals if NOT credit (credit is accounts receivable, not revenue)
        const newCashTotal = !isCredit && (transaction.paymentMethod === 'cash' || transaction.paymentMethod === 'split')
          ? prevData.cashCollected + (transaction.splitPayment?.cashAmount || transaction.total || 0)
          : prevData.cashCollected
        const newMpesaTotal = !isCredit && (transaction.paymentMethod === 'mpesa' || transaction.paymentMethod === 'split')
          ? prevData.mpesaCollected + (transaction.splitPayment?.mpesaAmount || (transaction.paymentMethod === 'mpesa' ? transaction.total : 0))
          : prevData.mpesaCollected
        
        // Expected total = revenue collected (excludes credit)
        const newExpectedTotal = isCredit ? prevData.expectedTotal : prevData.expectedTotal + transactionAmount
        
        const newCount = prevData.salesCount + 1
        
        return {
          ...prevData,
          cashCollected: newCashTotal,
          mpesaCollected: newMpesaTotal,
          expectedTotal: newExpectedTotal,
          salesCount: newCount,
          recentTransactions: [newFormattedTxn, ...(prevData.recentTransactions || [])].slice(0, 10),
          fullTransactions: [transaction, ...(prevData.fullTransactions || [])]
        }
      })
    }
    window.addEventListener('newTransaction', handleNewTransaction)
    
    // Real-time listeners for instant dashboard updates (Supabase)
    const unsubscribeInventory = addChangeListener('inventory', () => {
      console.log('📊 AdminDashboard: inventory update from Supabase')
      loadDashboardData()
    })
    
    const unsubscribeTransactions = addChangeListener('transactions', () => {
      console.log('📊 AdminDashboard: transaction update from Supabase')
      loadDashboardData()
    })
    
    const unsubscribeExpenses = addChangeListener('expenses', () => {
      console.log('📊 AdminDashboard: expense update from Supabase')
      loadDashboardData()
    })
    
    // FALLBACK: Listen for local storage updates (IndexedDB writes)
    // ONLY react to user-initiated writes (source: 'local'), NOT background cache updates
    const handleStorageRefresh = (event) => {
      const { storeName, source } = event.detail || {}
      // Ignore background cache updates to prevent infinite reload loops
      if (source === 'background-cache') return
      if (['transactions', 'inventory', 'expenses'].includes(storeName)) {
        console.log(`📊 AdminDashboard: ${storeName} local storage update`)
        loadDashboardData()
      }
    }
    window.addEventListener('storageRefresh', handleStorageRefresh)
    
    // Listen for Supabase sync completion for data consistency
    const handleSupabaseSyncComplete = (event) => {
      const { stores } = event.detail || {}
      if (stores?.some(s => ['transactions', 'inventory', 'expenses'].includes(s))) {
        console.log('☁️ AdminDashboard: Supabase sync complete, refreshing...')
        loadDashboardData()
      }
    }
    window.addEventListener('supabaseSyncComplete', handleSupabaseSyncComplete)
    
    // Fallback refresh every 60 seconds (only for edge cases)
    const interval = setInterval(loadDashboardData, 60000)
    
    return () => {
      window.removeEventListener('newTransaction', handleNewTransaction)
      unsubscribeInventory()
      unsubscribeTransactions()
      unsubscribeExpenses()
      window.removeEventListener('storageRefresh', handleStorageRefresh)
      window.removeEventListener('supabaseSyncComplete', handleSupabaseSyncComplete)
      clearInterval(interval)
    }
  }, [currentUser, filterDate, isToday, selectedBranchId])

  // Load recent shifts for accountability
  useEffect(() => {
    const loadRecentShifts = async () => {
      if (!currentUser) return
      try {
        const adminId = getAdminIdForStorage(currentUser)
        if (!adminId) return
        
        // Get all shifts
        const allShifts = await getCashierShifts(adminId, {})
        
        // Get shifts since 6 AM today
        const cutoffTime = getBusinessDayCutoff()
        const recentShiftsData = (allShifts || [])
          .filter(shift => new Date(shift.sessionStartTime).getTime() > cutoffTime)
          .sort((a, b) => new Date(b.sessionStartTime) - new Date(a.sessionStartTime))
          .slice(0, 10) // Show last 10 shifts
        
        // Get transactions to calculate shift totals
        const sharedData = await readSharedData(adminId)
        const transactions = sharedData.transactions || []
        
        // Calculate totals for each shift using centralized utility
        const shiftsWithTotals = recentShiftsData.map(shift => {
          const shiftTransactions = filterByShift(transactions, shift)
          const shiftMetrics = calculatePaymentMethodTotals(shiftTransactions, false)
          
          return {
            ...shift,
            totalSales: shiftMetrics.total,
            cashSales: shiftMetrics.cashTotal,
            mpesaSales: shiftMetrics.mpesaTotal,
            transactionCount: shiftTransactions.length,
            isActive: !shift.sessionEndTime
          }
        })
        
        setRecentShifts(shiftsWithTotals)
      } catch (error) {
        console.error('Error loading shifts:', error)
      }
    }
    
    loadRecentShifts()
    const interval = setInterval(loadRecentShifts, 30000)
    return () => clearInterval(interval)
  }, [currentUser])

  const dismissNotification = (type) => {
    try {
      const today = getBusinessDayDateString()
      const newDismissed = { ...dismissedNotifications, [type]: today }
      setDismissedNotifications(newDismissed)
      localStorage.setItem('dismissedDashboardNotifications', JSON.stringify(newDismissed))
    } catch (error) {
      console.error('Error saving dismissed notification:', error)
    }
  }

  const isNotificationDismissed = (type) => {
    const today = getBusinessDayDateString()
    return dismissedNotifications[type] === today
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Admin Dashboard" subtitle="Overview of daily operations and wines & spirits earnings" />

      <div className="p-3 sm:p-6 flex-1">
        {/* Branch Filter for Admin */}
        <div className="mb-4">
          <BranchFilterHeader
            title={selectedBranchId 
              ? `Viewing: ${branches.find(b => b.id === selectedBranchId)?.name || 'Unknown Branch'}`
              : 'All Branches'
            }
            description={selectedBranchId 
              ? 'Showing data for the selected branch only'
              : 'Showing aggregated data across all branches'
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-6 mb-6 sm:mb-8">
          <DashboardCard
            title="Total Earnings"
            value={`${BUSINESS_INFO.currency} ${(dashboardData.expectedTotal || 0).toLocaleString()}`}
            icon="💰"
            variant="success"
            subtitle="Since 6 AM"
            onClick={() => {
              setAccountabilityType('sales')
              setShowAccountabilityModal(true)
            }}
          />
          <DashboardCard
            title="Cash Collected"
            value={`${BUSINESS_INFO.currency} ${(dashboardData.cashCollected || 0).toLocaleString()}`}
            icon="💵"
            variant="primary"
            subtitle="Cash (Today)"
            onClick={() => {
              setAccountabilityType('cash')
              setShowAccountabilityModal(true)
            }}
          />
          <DashboardCard
            title="M-Pesa Collected"
            value={`${BUSINESS_INFO.currency} ${(dashboardData.mpesaCollected || 0).toLocaleString()}`}
            icon="📱"
            variant="secondary"
            subtitle="M-Pesa (Today)"
            onClick={() => {
              setAccountabilityType('mpesa')
              setShowAccountabilityModal(true)
            }}
          />
          <DashboardCard
            title="Total Expenses"
            value={`${BUSINESS_INFO.currency} ${(dashboardData.totalExpenses || 0).toLocaleString()}`}
            icon="💸"
            variant={dashboardData.isOverSpendingLimit ? "destructive" : "warning"}
            subtitle={dashboardData.isOverSpendingLimit ? `Over ${dashboardData.spendingLimitPercentage}% limit!` : "Today"}
            onClick={() => {
              setAccountabilityType('expenses')
              setShowAccountabilityModal(true)
            }}
          />
          <DashboardCard
            title="Net Profit"
            value={`${BUSINESS_INFO.currency} ${(dashboardData.profit || 0).toLocaleString()}`}
            icon={(dashboardData.profit || 0) >= 0 ? "📈" : "📉"}
            variant={(dashboardData.profit || 0) >= 0 ? "success" : "destructive"}
            subtitle="Earnings - Expenses"
            onClick={() => {
              setAccountabilityType('profit')
              setShowAccountabilityModal(true)
            }}
          />
        </div>

        {/* Alerts Section - Full Width */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {dashboardData.isOverSpendingLimit && !isNotificationDismissed('spending') && (
            <div className="bg-destructive/10 border-2 border-destructive/50 rounded-lg p-4 animate-pulse hover:scale-[1.02] transition-transform relative">
              <button
                onClick={() => dismissNotification('spending')}
                className="absolute top-2 right-2 p-1 hover:bg-destructive/20 rounded-full transition-colors"
                title="Dismiss for today"
              >
                <X className="w-4 h-4 text-destructive" />
              </button>
              <div className="flex items-start gap-3">
                <div className="text-2xl">⚠️</div>
                <div className="flex-1">
                  <p className="text-sm font-bold text-destructive mb-1">Spending Limit Alert</p>
                  <p className="text-xs text-muted-foreground">
                    Expenses exceed {dashboardData.spendingLimitPercentage}% of earnings
                  </p>
                  <p className="text-xs text-destructive font-semibold mt-2">
                    {BUSINESS_INFO.currency} {(dashboardData.totalExpenses || 0).toLocaleString()} / {(((dashboardData.expectedTotal || 0) * (dashboardData.spendingLimitPercentage || 0)) / 100).toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          )}
          {dashboardData.lowStockAlerts > 0 && !isNotificationDismissed('lowstock') && (
            <div className="bg-warning/10 border-2 border-warning/50 rounded-lg p-4 hover:scale-[1.02] transition-transform cursor-pointer relative" onClick={() => onPageChange && onPageChange('inventory')}>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  dismissNotification('lowstock')
                }}
                className="absolute top-2 right-2 p-1 hover:bg-warning/20 rounded-full transition-colors"
                title="Dismiss for today"
              >
                <X className="w-4 h-4 text-warning" />
              </button>
              <div className="flex items-start gap-3">
                <div className="text-2xl">⚠️</div>
                <div className="flex-1">
                  <p className="text-sm font-bold text-warning mb-1">Low Stock Alert</p>
                  <p className="text-xs text-muted-foreground">
                    {dashboardData.lowStockAlerts} products below reorder level
                  </p>
                  <p className="text-xs text-warning font-semibold mt-2">Click to view inventory →</p>
                </div>
              </div>
            </div>
          )}
          {dashboardData.expiredItems > 0 && !isNotificationDismissed('expired') && (
            <div className="bg-red-50 dark:bg-red-900/20 border-2 border-red-500 rounded-lg p-4 hover:scale-[1.02] transition-transform cursor-pointer relative" onClick={() => onPageChange && onPageChange('inventory')}>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  dismissNotification('expired')
                }}
                className="absolute top-2 right-2 p-1 hover:bg-red-500/20 rounded-full transition-colors"
                title="Dismiss for today"
              >
                <X className="w-4 h-4 text-red-700 dark:text-red-300" />
              </button>
              <div className="flex items-start gap-3">
                <div className="text-2xl">⛔</div>
                <div className="flex-1">
                  <p className="text-sm font-bold text-red-700 dark:text-red-300 mb-1">Expired Products</p>
                  <p className="text-xs text-muted-foreground">
                    {dashboardData.expiredItems} products have expired
                  </p>
                  <p className="text-xs text-red-700 dark:text-red-300 font-semibold mt-2">Click to view inventory →</p>
                </div>
              </div>
            </div>
          )}
          {dashboardData.expiringSoonItems > 0 && !isNotificationDismissed('expiringsoon') && (
            <div className="bg-orange-50 dark:bg-orange-900/20 border-2 border-orange-500 rounded-lg p-4 hover:scale-[1.02] transition-transform cursor-pointer relative" onClick={() => onPageChange && onPageChange('inventory')}>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  dismissNotification('expiringsoon')
                }}
                className="absolute top-2 right-2 p-1 hover:bg-orange-500/20 rounded-full transition-colors"
                title="Dismiss for today"
              >
                <X className="w-4 h-4 text-orange-700 dark:text-orange-300" />
              </button>
              <div className="flex items-start gap-3">
                <div className="text-2xl">⏰</div>
                <div className="flex-1">
                  <p className="text-sm font-bold text-orange-700 dark:text-orange-300 mb-1">Expiring Soon</p>
                  <p className="text-xs text-muted-foreground">
                    {dashboardData.expiringSoonItems} products expiring within 7 days
                  </p>
                  <p className="text-xs text-orange-700 dark:text-orange-300 font-semibold mt-2">Click to view inventory →</p>
                </div>
              </div>
            </div>
          )}
          {dashboardData.lowStockAlerts === 0 && (
            <div className="bg-success/10 border-2 border-success/50 rounded-lg p-4 hover:scale-[1.02] transition-transform">
              <div className="flex items-start gap-3">
                <div className="text-2xl">✓</div>
                <div className="flex-1">
                  <p className="text-sm font-bold text-success mb-1">Inventory Status</p>
                  <p className="text-xs text-muted-foreground">
                    All products are well stocked
                  </p>
                </div>
              </div>
            </div>
          )}
          <div className="bg-primary/10 border-2 border-primary/50 rounded-lg p-4 hover:scale-[1.02] transition-transform">
            <div className="flex items-start gap-3">
              <div className="text-2xl">📊</div>
              <div className="flex-1">
                <p className="text-sm font-bold text-primary mb-1">Sales (24h)</p>
                <p className="text-2xl font-bold text-primary mt-1">
                  {dashboardData.salesCount}
                </p>
                <p className="text-xs text-muted-foreground">transactions completed</p>
              </div>
            </div>
          </div>
        </div>

        {/* Recent notifications (cancellation requests, etc.) */}
        <div className="mb-6">
          <AdminNotificationsPanel
            adminId={getAdminIdForStorage(currentUser)}
            onNavigateToTransactions={(transactionId) => {
              if (transactionId) {
                // Store transaction ID to open it automatically
                if (typeof sessionStorage !== 'undefined') {
                  sessionStorage.setItem('openTransactionId', transactionId)
                }
              }
              onPageChange && onPageChange('transactions-history')
            }}
          />
        </div>

        {/* Quick Actions - Full Width */}
        <div className="mb-6">
          <h3 className="text-base font-bold text-foreground mb-3 flex items-center gap-2">
            <span>⚡</span>
            <span>Quick Actions</span>
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              onClick={() => onPageChange && onPageChange('pos')}
              className="bg-linear-to-br from-blue-500/10 to-blue-600/5 hover:from-blue-500/20 hover:to-blue-600/10 border-2 border-blue-500/30 rounded-xl p-4 transition-all hover:scale-[1.02] active:scale-95 hover:shadow-lg"
            >
              <div className="text-3xl mb-2">🛒</div>
              <div className="text-sm font-bold text-blue-700 dark:text-blue-400">New Sale</div>
              <div className="text-xs text-muted-foreground mt-1">Start transaction</div>
            </button>
            <button
              onClick={() => onPageChange && onPageChange('inventory')}
              className="bg-linear-to-br from-purple-500/10 to-purple-600/5 hover:from-purple-500/20 hover:to-purple-600/10 border-2 border-purple-500/30 rounded-xl p-4 transition-all hover:scale-[1.02] active:scale-95 hover:shadow-lg"
            >
              <div className="text-3xl mb-2">📦</div>
              <div className="text-sm font-bold text-purple-700 dark:text-purple-400">Inventory</div>
              <div className="text-xs text-muted-foreground mt-1">Manage stock</div>
            </button>
            <button
              onClick={() => onPageChange && onPageChange('reports')}
              className="bg-linear-to-br from-green-500/10 to-green-600/5 hover:from-green-500/20 hover:to-green-600/10 border-2 border-green-500/30 rounded-xl p-4 transition-all hover:scale-[1.02] active:scale-95 hover:shadow-lg"
            >
              <div className="text-3xl mb-2">📊</div>
              <div className="text-sm font-bold text-green-700 dark:text-green-400">Reports</div>
              <div className="text-xs text-muted-foreground mt-1">View analytics</div>
            </button>
            <button
              onClick={() => onPageChange && onPageChange('expenses')}
              className="bg-linear-to-br from-orange-500/10 to-orange-600/5 hover:from-orange-500/20 hover:to-orange-600/10 border-2 border-orange-500/30 rounded-xl p-4 transition-all hover:scale-[1.02] active:scale-95 hover:shadow-lg"
            >
              <div className="text-3xl mb-2">💸</div>
              <div className="text-sm font-bold text-orange-700 dark:text-orange-400">Expenses</div>
              <div className="text-xs text-muted-foreground mt-1">Track spending</div>
            </button>
          </div>
        </div>

        {/* Shift Accountability Summary */}
        {recentShifts.length > 0 && (
          <div className="bg-card border-2 border-amber-500/30 rounded-xl p-5 mb-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <span className="text-2xl">⏰</span>
                <h2 className="text-lg font-bold text-foreground">Shift Accountability</h2>
              </div>
              <span className="text-xs text-muted-foreground">Since 6 AM today</span>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Shows actual cashier shift totals - useful for overnight shifts that cross midnight
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-2 px-3 font-semibold text-muted-foreground">Cashier</th>
                    <th className="text-left py-2 px-3 font-semibold text-muted-foreground">Shift Time</th>
                    <th className="text-right py-2 px-3 font-semibold text-muted-foreground">Sales</th>
                    <th className="text-right py-2 px-3 font-semibold text-green-600">Cash</th>
                    <th className="text-right py-2 px-3 font-semibold text-blue-600">M-Pesa</th>
                    <th className="text-center py-2 px-3 font-semibold text-muted-foreground">Txns</th>
                    <th className="text-center py-2 px-3 font-semibold text-muted-foreground">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recentShifts.map(shift => {
                    const startDate = new Date(shift.sessionStartTime)
                    const endDate = shift.sessionEndTime ? new Date(shift.sessionEndTime) : null
                    const startDay = startDate.toLocaleDateString('en-KE', { month: 'short', day: 'numeric' })
                    const startTime = startDate.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })
                    const endDay = endDate?.toLocaleDateString('en-KE', { month: 'short', day: 'numeric' })
                    const endTime = endDate?.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })
                    const isOvernight = endDate && startDay !== endDay
                    
                    return (
                      <tr key={shift.id} className={`border-b border-border/50 ${shift.isActive ? 'bg-green-500/5' : ''}`}>
                        <td className="py-3 px-3 font-medium text-foreground">
                          {shift.cashierName || 'Unknown'}
                        </td>
                        <td className="py-3 px-3 text-muted-foreground">
                          <div className="flex flex-col">
                            <span className="font-medium">{startDay} {startTime}</span>
                            <span className="text-xs">
                              → {shift.isActive ? (
                                <span className="text-green-600 font-semibold">Active now</span>
                              ) : (
                                <span>{isOvernight && <span className="text-amber-600 font-medium">{endDay} </span>}{endTime}</span>
                              )}
                            </span>
                            {isOvernight && !shift.isActive && (
                              <span className="text-xs text-amber-600 font-medium">⚠️ Overnight shift</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-foreground">
                          {BUSINESS_INFO.currency} {shift.totalSales.toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-green-600">
                          {shift.cashSales.toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-blue-600">
                          {shift.mpesaSales.toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {shift.transactionCount}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {shift.isActive ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-green-500/20 text-green-700 dark:text-green-400 rounded-full text-xs font-semibold">
                              <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
                              Active
                            </span>
                          ) : (
                            <span className="inline-flex px-2 py-1 bg-muted text-muted-foreground rounded-full text-xs font-medium">
                              Ended
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 pt-4 border-t border-border flex flex-wrap gap-6 text-sm">
              <div>
                <span className="text-muted-foreground">Total (all shifts): </span>
                <span className="font-bold text-foreground">
                  {BUSINESS_INFO.currency} {recentShifts.reduce((sum, s) => sum + s.totalSales, 0).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Cash: </span>
                <span className="font-bold text-green-600">
                  {BUSINESS_INFO.currency} {recentShifts.reduce((sum, s) => sum + s.cashSales, 0).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">M-Pesa: </span>
                <span className="font-bold text-blue-600">
                  {BUSINESS_INFO.currency} {recentShifts.reduce((sum, s) => sum + s.mpesaSales, 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Two Column Layout: Recent Transactions + Activity Feed */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <RecentTransactions 
            transactions={dashboardData.recentTransactions} 
            fullTransactions={dashboardData.fullTransactions}
          />
          <ActivityFeed currentUser={currentUser} limit={8} />
        </div>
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
    </div>
  )
}
