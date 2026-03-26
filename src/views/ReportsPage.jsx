"use client"

import { useState, useEffect, useRef, useMemo } from "react"
import TopBar from "../components/TopBar"
import ReportsChart from "../components/ReportsChart"
import { readData, readSharedData, invalidateCache } from "../utils/storage"
import { getAdminIdForStorage, getAllUsers } from "../utils/auth"
import { convertToCSV, downloadCSV } from "../utils/csvExport"
import { getCashierShifts } from "../utils/cashierSessions"
import { getBusinessDayDateString, getYesterdayBusinessDayDateString, getDateRangeStart, getDateRangeEnd, isInBusinessDay, getBusinessDayForTimestamp } from "../utils/businessDay"
import { useBranchContext } from "../contexts/BranchContext"
import { BranchSelector } from "../components/BranchSelector"
import { calculatePaymentMethodTotals, calculateProfitMetrics, filterCompletedTransactions } from "../utils/transactionCalculations"
import { DEFAULT_COST_MARGIN, DEFAULT_BUSINESS_START_TIME, DEFAULT_BUSINESS_END_TIME } from '../lib/constants'
import { BUSINESS_INFO } from '../lib/settings'

export default function ReportsPage({ currentUser }) {
  const { branches, selectedBranchId, isAdmin } = useBranchContext()
  const getTransactionTimestamp = (transaction) => (
    transaction?.timestamp || transaction?.createdAt || transaction?.created_at || null
  )
  const [refreshTrigger, setRefreshTrigger] = useState(0) // Increment to force refresh
  const [reportData, setReportData] = useState({
    paymentMethodData: [],
    dailySalesData: [],
    topProductsData: [],
    productProfitData: [], // NEW: Products with profit info
    productRankingData: [], // Product velocity ranking for purchasing decisions
    salesSummary: {
      totalSales: 0,
      totalTransactions: 0,
      averageTransaction: 0,
      cashSales: 0,
      mpesaSales: 0,
      splitSales: 0
    },
    profitSummary: { // NEW: Profit summary
      totalRevenue: 0,
      totalCost: 0,
      totalProfit: 0,
      profitMargin: 0
    }
  })
  const [rankingView, setRankingView] = useState('all') // 'all', 'fast', 'slow', 'no-sales'
  const [dateRange, setDateRange] = useState('all')
  const [paymentMethod, setPaymentMethod] = useState('all')
  const [productSortBy, setProductSortBy] = useState('revenue') // 'revenue' or 'quantity'
  const [cashierFilter, setCashierFilter] = useState('all') // 'all' or cashier userId
  const [filterDate, setFilterDate] = useState(getBusinessDayDateString()) // Default to today (business day)
  const [shiftStartTime, setShiftStartTime] = useState('') // HH:MM format
  const [shiftEndTime, setShiftEndTime] = useState('') // HH:MM format
  const [cashiers, setCashiers] = useState([]) // List of all cashiers
  const [customStartDate, setCustomStartDate] = useState('')
  const [customEndDate, setCustomEndDate] = useState('')
  
  // Shift filter states
  const [cashierShifts, setCashierShifts] = useState([]) // List of shifts
  const [selectedShiftId, setSelectedShiftId] = useState('all') // 'all' or specific shift ID
  const [allShifts, setAllShifts] = useState([]) // All shifts for admin (from all cashiers)
  
  // Time filter states (optional)
  const [useTimeFilter, setUseTimeFilter] = useState(false)
  const [startTime, setStartTime] = useState(DEFAULT_BUSINESS_START_TIME)
  const [endTime, setEndTime] = useState(DEFAULT_BUSINESS_END_TIME)
  
  // Date picker dropdown state for cashiers
  const [showDatePicker, setShowDatePicker] = useState(false)
  const datePickerRef = useRef(null)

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

  // Filter cashiers by selected branch
  const filteredCashiers = useMemo(() => {
    if (currentUser?.role === 'manager') return cashiers
    if (isAdmin && selectedBranchId) {
      return cashiers.filter(c => c.branchId === selectedBranchId)
    }
    return cashiers
  }, [cashiers, selectedBranchId, isAdmin, currentUser])

  // Reset cashier filter when branch changes and selected cashier is not in filtered list
  useEffect(() => {
    if (cashierFilter !== 'all') {
      const isCashierInList = filteredCashiers.some(c => String(c.id) === String(cashierFilter))
      if (!isCashierInList) {
        setCashierFilter('all')
      }
    }
  }, [selectedBranchId, filteredCashiers, cashierFilter])

  // Get selected cashier name
  const getSelectedCashierName = () => {
    if (cashierFilter === 'all') return null
    const cashier = cashiers.find(c => String(c.id) === String(cashierFilter))
    return cashier?.name || 'Unknown'
  }

  // Format date for display (for cashier filter)
  const formatFilterDate = (dateStr) => {
    if (!dateStr) return 'All Time'
    const today = getBusinessDayDateString()
    const yesterday = getYesterdayBusinessDayDateString()
    
    if (dateStr === today) return 'Today'
    if (dateStr === yesterday) return 'Yesterday'
    
    return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    })
  }

  // Reset all filters
  const resetFilters = () => {
    setCashierFilter('all')
    setFilterDate(getBusinessDayDateString()) // Default back to today (business day)
    setShiftStartTime('')
    setShiftEndTime('')
    setDateRange('all')
    setPaymentMethod('all')
    setCustomStartDate('')
    setCustomEndDate('')
    setUseTimeFilter(false)
    setStartTime(DEFAULT_BUSINESS_START_TIME)
    setEndTime(DEFAULT_BUSINESS_END_TIME)
    setSelectedShiftId('all')
  }

  // Load shifts - cashiers only see their own, admin sees all
  const loadAllShifts = async () => {
    if (!currentUser) return
    try {
      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) return
      
      if (currentUser.role === 'cashier') {
        // Cashier: fetch only their own shifts directly
        const ownShifts = await getCashierShifts(adminId, { cashierId: currentUser.id })
        setCashierShifts(ownShifts || [])
      } else if (currentUser.role === 'admin') {
        // Admin sees all shifts
        const shifts = await getCashierShifts(adminId, {})
        setAllShifts(shifts || [])
      }
    } catch (error) {
      console.error('Error loading shifts:', error)
    }
  }

  // Get shifts filtered by date and optionally by cashier
  const getFilteredShifts = () => {
    const shiftsToFilter = currentUser?.role === 'admin' ? allShifts : cashierShifts
    
    return shiftsToFilter.filter(shift => {
      // Classify shift by its START time's business day only
      if (filterDate) {
        const shiftBusinessDay = getBusinessDayForTimestamp(shift.sessionStartTime)
        if (shiftBusinessDay !== filterDate) return false
      }
      
      // Admin & Manager: filter by selected cashier
      if ((currentUser?.role === 'admin' || currentUser?.role === 'manager') && cashierFilter !== 'all') {
        if (String(shift.userId) !== String(cashierFilter)) return false
      }
      
      return true
    })
  }

  // Format shift time for display (show date on overnight shifts)
  const formatShiftDisplay = (shift) => {
    if (!shift) return ''
    const start = new Date(shift.sessionStartTime)
    const startTime = start.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })
    if (shift.sessionEndTime) {
      const end = new Date(shift.sessionEndTime)
      const sameDay = start.getFullYear() === end.getFullYear() &&
                      start.getMonth() === end.getMonth() &&
                      start.getDate() === end.getDate()
      const endStr = sameDay
        ? end.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })
        : end.toLocaleString('en-KE', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      return `${startTime} - ${endStr}`
    }
    return `${startTime} - Active`
  }

  useEffect(() => {
    loadAllShifts()
    if (currentUser?.role === 'admin' || currentUser?.role === 'manager') {
      loadCashiers()
    }
    
    // Subscribe to storage refresh events to reload reports when data changes
    // ONLY react to user-initiated writes (source: 'local'), NOT background cache updates
    const handleStorageRefresh = (event) => {
      const { storeName, source } = event.detail || {}
      // Ignore background cache updates to prevent infinite reload loops
      if (source === 'background-cache') return
      if (storeName === 'transactions' || !storeName) {
        console.log('🔄 ReportsPage: Refreshing due to data change')
        invalidateCache()
        setRefreshTrigger(prev => prev + 1)
      }
    }
    
    window.addEventListener('storageRefresh', handleStorageRefresh)
    
    return () => {
      window.removeEventListener('storageRefresh', handleStorageRefresh)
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

  // Reset selected shift when date or cashier filter changes
  useEffect(() => {
    setSelectedShiftId('all')
  }, [filterDate, cashierFilter])

  const loadCashiers = async () => {
    try {
      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) return
      const users = await getAllUsers(adminId)
      const cashierUsers = users.filter(u => u.role === 'cashier' && u.isActive)
      setCashiers(cashierUsers)
    } catch (error) {
      console.error('Error loading cashiers:', error)
    }
  }

  useEffect(() => {
    const loadReportData = async () => {
      try {
        // Early return if no user is logged in
        if (!currentUser || !currentUser.id) {
          console.warn('⚠️ ReportsPage: No user logged in yet')
          return
        }
        
        const userId = currentUser.id
        
        // Read from admin-specific storage for transactions and inventory
        const adminId = getAdminIdForStorage(currentUser)
        if (!adminId) {
          console.error('❌ ReportsPage: Invalid adminId, cannot load reports')
          return
        }
        const sharedData = await readSharedData(adminId)
        const transactions = sharedData.transactions || []
        const inventory = sharedData.inventory || []
        
        // DEBUG: Log transaction data for troubleshooting
        console.log('📊 ReportsPage Loaded Data:', {
          role: currentUser.role,
          userName: currentUser.name,
          userBranchId: currentUser.branchId,
          totalTransactions: transactions.length,
          transactionsWithBranchId: transactions.filter(t => t.branchId).length,
          transactionsWithoutBranchId: transactions.filter(t => !t.branchId).length,
          sampleTransactions: transactions.slice(0, 3).map(t => ({
            id: t.id,
            total: t.total,
            branchId: t.branchId,
            userId: t.userId,
            cashierId: t.cashierId,
            timestamp: t.timestamp
          }))
        })
        
        // Filter transactions by date range (using business day boundaries)
        const now = new Date()
        let startDate = getDateRangeStart(dateRange, customStartDate)
        
        let endDate = getDateRangeEnd(dateRange === 'custom' ? customEndDate : null)
        
        // CRITICAL FIX: Use centralized filtering to exclude cancelled transactions
        // This ensures consistency with TransactionsHistoryPage and CashierDashboard
        const completedTransactions = filterCompletedTransactions(transactions)
        
        const filteredTransactions = completedTransactions.filter(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          const transDate = new Date(transactionTimestamp)
          if (!transactionTimestamp || Number.isNaN(transDate.getTime())) return false
          // Date range check (completed status already filtered by centralized utility)
          let dateMatch = transDate >= startDate && transDate <= endDate
          
          // SECURITY: Cashiers can ONLY see their own transactions
          if (currentUser?.role === 'cashier') {
            const isOwn = String(t.userId) === String(currentUser.id) || String(t.cashierId) === String(currentUser.id)
            if (!isOwn) return false
          }
          
          // Branch filter (admin only - when branch is selected)
          if (isAdmin && selectedBranchId) {
            if (t.branchId !== selectedBranchId) return false
          }
          
          // SECURITY: Managers can ONLY see their own branch's transactions
          if (currentUser?.role === 'manager') {
            if (t.branchId !== currentUser.branchId) return false
          }
          
          // Apply cashier filter (admin and manager)
          if (cashierFilter !== 'all' && (currentUser?.role === 'admin' || currentUser?.role === 'manager')) {
            // CRITICAL FIX: Check userId, cashierId, AND createdBy (newer transactions use createdBy)
            const matchesCashier = String(t.userId) === String(cashierFilter) || 
                                   String(t.cashierId) === String(cashierFilter) ||
                                   String(t.createdBy) === String(cashierFilter)
            dateMatch = dateMatch && matchesCashier
          }
          
          // Apply simple date filter using business day boundary (if set)
          if (filterDate) {
            if (!isInBusinessDay(transactionTimestamp, filterDate)) {
              dateMatch = false
            }
          }
          
          // Apply time filter (only if enabled AND date is selected)
          if (useTimeFilter && filterDate && startTime && endTime) {
            const transTime = String(transDate.getHours()).padStart(2, '0') + ':' + String(transDate.getMinutes()).padStart(2, '0')
            if (transTime < startTime || transTime > endTime) {
              dateMatch = false
            }
          }
          
          // Apply shift filter (filter by specific shift — supports overnight shifts)
          if (selectedShiftId !== 'all') {
            // Find the selected shift
            const shiftsToSearch = currentUser?.role === 'admin' ? allShifts : cashierShifts
            const selectedShift = shiftsToSearch.find(s => s.id === selectedShiftId)
            
            if (selectedShift) {
              // Primary: match by shiftId on the transaction itself
              const matchesByShiftId = t.shiftId === selectedShift.id
              // Secondary: match by transactionIds array on the shift
              const shiftTxIds = selectedShift.transactionIds || []
              const matchesByTxList = shiftTxIds.includes(t.id)
              
              if (!matchesByShiftId && !matchesByTxList) {
                // Fallback: timestamp range + cashier match
                const shiftStart = new Date(selectedShift.sessionStartTime)
                const shiftEnd = selectedShift.sessionEndTime 
                  ? new Date(selectedShift.sessionEndTime) 
                  : new Date() // If shift is still active, use current time
                
                if (transDate < shiftStart || transDate > shiftEnd) {
                  dateMatch = false
                }
                
                // Also filter by cashier if admin or manager
                if ((currentUser?.role === 'admin' || currentUser?.role === 'manager') && selectedShift.userId) {
                  if (String(t.userId) !== String(selectedShift.userId) && String(t.cashierId) !== String(selectedShift.userId)) {
                    dateMatch = false
                  }
                }
              }
              // If matched by shiftId or txList, dateMatch stays true (shift takes priority)
            }
          }

          
          // Apply payment method filter
          if (paymentMethod !== 'all') {
            return dateMatch && t.paymentMethod === paymentMethod
          }
          
          return dateMatch
        })
        
        // Calculate sales summary using centralized utility
        const paymentTotals = calculatePaymentMethodTotals(filteredTransactions, false)
        const totalSales = paymentTotals.total
        const totalTransactions = filteredTransactions.length
        const averageTransaction = totalTransactions > 0 ? totalSales / totalTransactions : 0
        const cashSales = paymentTotals.cashTotal
        const mpesaSales = paymentTotals.mpesaTotal
        const splitSales = paymentTotals.splitTotal
        
        // Calculate payment method distribution
        const paymentMethodMap = {}
        filteredTransactions.forEach(t => {
          let method = 'Cash'
          if (t.paymentMethod === 'mpesa') method = 'M-Pesa'
          else if (t.paymentMethod === 'split') method = 'Split Payment'
          else if (t.paymentMethod === 'credit') method = 'Credit'
          paymentMethodMap[method] = (paymentMethodMap[method] || 0) + (t.total ?? 0)
        })
        
        const paymentMethodData = Object.entries(paymentMethodMap).map(([name, value]) => ({
          name,
          value: Math.round(value)
        }))
        
        // Calculate top selling products WITH PROFIT using centralized calculation
        const profitMetrics = calculateProfitMetrics(filteredTransactions, inventory, DEFAULT_COST_MARGIN)
        const { totalRevenue, totalCost, totalProfit, profitMargin, productBreakdown } = profitMetrics

        // Build legacy productSalesMap reference from centralized breakdown
        const productSalesMap = productBreakdown
        
        const topProductsData = Object.entries(productSalesMap)
          .map(([name, data]) => ({
            name,
            quantity: data.quantity,
            revenue: Math.round(data.revenue)
          }))
          .sort((a, b) => b.revenue - a.revenue)
        
        // Product profit data with full details
        const productProfitData = Object.entries(productSalesMap)
          .map(([name, data]) => ({
            name,
            quantity: data.quantity,
            sellingPrice: Math.round(data.sellingPrice),
            costPrice: Math.round(data.costPrice),
            revenue: Math.round(data.revenue),
            cost: Math.round(data.cost),
            profit: Math.round(data.profit),
            margin: data.revenue > 0 ? Math.round((data.profit / data.revenue) * 100) : 0
          }))
          .sort((a, b) => b.profit - a.profit)
        
        // Calculate daily sales for last 7 business days
        const dailySalesMap = {}
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
        
        for (let i = 6; i >= 0; i--) {
          const date = new Date()
          date.setDate(date.getDate() - i)
          const dayName = days[date.getDay()]
          dailySalesMap[dayName] = 0
        }
        
        filteredTransactions.forEach(t => {
          const transactionTimestamp = getTransactionTimestamp(t)
          const date = new Date(transactionTimestamp)
          if (!transactionTimestamp || Number.isNaN(date.getTime())) return
          if (date >= new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)) {
            // Use the business day's calendar date for grouping
            const businessDay = getBusinessDayForTimestamp(transactionTimestamp)
            const [y, m, d] = businessDay.split('-').map(Number)
            const businessDate = new Date(y, m - 1, d)
            const dayName = days[businessDate.getDay()]
            dailySalesMap[dayName] += t.total
          }
        })
        
        const dailySalesData = Object.entries(dailySalesMap).map(([date, sales]) => ({
          date,
          sales: Math.round(sales)
        }))

        // ─── Product Ranking: velocity + stock insights ───
        // Determine the date span of the filtered transactions
        const txDates = filteredTransactions
          .map(t => {
            const transactionTimestamp = getTransactionTimestamp(t)
            if (!transactionTimestamp) return NaN
            return new Date(transactionTimestamp).getTime()
          })
          .filter(timeValue => Number.isFinite(timeValue))
        const periodDays = txDates.length >= 2
          ? Math.max(1, Math.ceil((Math.max(...txDates) - Math.min(...txDates)) / (1000 * 60 * 60 * 24)))
          : 1

        const productRankingData = inventory
          .filter(p => !p.deletedAt)
          .map(p => {
            const salesInfo = productSalesMap[p.name] || { quantity: 0, revenue: 0, profit: 0 }
            const qtySold = salesInfo.quantity
            const dailyVelocity = qtySold / periodDays
            const currentStock = p.quantity ?? 0
            const reorderLevel = p.reorderLevel ?? 0
            const daysOfStock = dailyVelocity > 0 ? Math.round(currentStock / dailyVelocity) : (currentStock > 0 ? 999 : 0)
            // Classify: fast (>= 1/day), moderate (>0 but <1/day), slow (sold but very little), no-sales
            let velocity = 'no-sales'
            if (dailyVelocity >= 1) velocity = 'fast'
            else if (dailyVelocity >= 0.3) velocity = 'moderate'
            else if (qtySold > 0) velocity = 'slow'
            return {
              name: p.name,
              sku: p.sku,
              category: p.category || 'Other',
              currentStock,
              reorderLevel,
              qtySold,
              revenue: Math.round(salesInfo.revenue),
              profit: Math.round(salesInfo.profit),
              dailyVelocity: Math.round(dailyVelocity * 100) / 100,
              daysOfStock,
              velocity,
              needsReorder: currentStock <= reorderLevel,
              costPrice: p.costPrice || 0,
              sellingPrice: p.sellingPrice || p.price || 0
            }
          })
          .sort((a, b) => b.qtySold - a.qtySold)

        setReportData({
          paymentMethodData,
          dailySalesData,
          topProductsData,
          productProfitData,
          productRankingData,
          salesSummary: {
            totalSales: Math.round(totalSales),
            totalTransactions,
            averageTransaction: Math.round(averageTransaction),
            cashSales: Math.round(cashSales),
            mpesaSales: Math.round(mpesaSales),
            splitSales: Math.round(splitSales)
          },
          profitSummary: {
            totalRevenue: Math.round(totalRevenue),
            totalCost: Math.round(totalCost),
            totalProfit: Math.round(totalProfit),
            profitMargin
          }
        })
      } catch (error) {
        console.error('Error loading report data:', error)
      }
    }
    
    loadReportData()
  }, [dateRange, paymentMethod, cashierFilter, filterDate, customStartDate, customEndDate, currentUser, useTimeFilter, startTime, endTime, selectedShiftId, cashierShifts, allShifts, isAdmin, selectedBranchId, refreshTrigger])

  // Export functions for reports
  const exportSalesReport = () => {
    const dateLabel = filterDate || 
                      (dateRange === 'today' ? 'Today' : 
                      dateRange === 'week' ? 'Last-7-Days' : 
                      dateRange === 'month' ? 'Last-30-Days' :
                      dateRange === 'custom' ? 'Custom-Range' :
                      'All')
    const paymentLabel = paymentMethod === 'all' ? 'All-Methods' :
                         paymentMethod === 'cash' ? 'Cash-Only' :
                         'MPesa-Only'
    
    // Add shift info to filename if specific shift selected
    let shiftLabel = ''
    if (selectedShiftId !== 'all') {
      const shiftsToSearch = currentUser?.role === 'admin' ? allShifts : cashierShifts
      const shift = shiftsToSearch.find(s => s.id === selectedShiftId)
      if (shift) {
        const startTime = new Date(shift.sessionStartTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }).replace(':', '')
        const endTime = shift.sessionEndTime 
          ? new Date(shift.sessionEndTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }).replace(':', '')
          : 'Active'
        shiftLabel = `-shift-${startTime}-${endTime}`
      }
    }
    
    const filename = `sales-report-${dateLabel}${shiftLabel}-${paymentLabel}-${new Date().toISOString().split('T')[0]}.csv`
    
    const reportSummary = [
      { metric: 'Total Sales', value: `${BUSINESS_INFO.currency} ${reportData.salesSummary.totalSales.toLocaleString()}` },
      { metric: 'Total Transactions', value: reportData.salesSummary.totalTransactions },
      { metric: 'Average Transaction', value: `${BUSINESS_INFO.currency} ${reportData.salesSummary.averageTransaction.toLocaleString()}` },
      { metric: 'Cash Sales', value: `${BUSINESS_INFO.currency} ${reportData.salesSummary.cashSales.toLocaleString()}` },
      { metric: 'M-Pesa Sales', value: `${BUSINESS_INFO.currency} ${reportData.salesSummary.mpesaSales.toLocaleString()}` },
      { metric: 'Split Sales', value: `${BUSINESS_INFO.currency} ${(reportData.salesSummary.splitSales || 0).toLocaleString()}` },
    ]
    
    const headers = [
      { key: 'metric', label: 'Metric' },
      { key: 'value', label: 'Value' }
    ]
    
    const csv = convertToCSV(reportSummary, headers)
    downloadCSV(csv, filename)
  }

  const exportTopProducts = () => {
    const dateLabel = filterDate ||
                      (dateRange === 'today' ? 'Today' : 
                      dateRange === 'week' ? 'Last-7-Days' : 
                      dateRange === 'month' ? 'Last-30-Days' :
                      dateRange === 'custom' ? 'Custom-Range' :
                      'All')
    
    // Add shift info to filename if specific shift selected
    let shiftLabel = ''
    if (selectedShiftId !== 'all') {
      const shiftsToSearch = currentUser?.role === 'admin' ? allShifts : cashierShifts
      const shift = shiftsToSearch.find(s => s.id === selectedShiftId)
      if (shift) {
        const startTime = new Date(shift.sessionStartTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }).replace(':', '')
        const endTime = shift.sessionEndTime 
          ? new Date(shift.sessionEndTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }).replace(':', '')
          : 'Active'
        shiftLabel = `-shift-${startTime}-${endTime}`
      }
    }
    
    const filename = `top-products-${dateLabel}${shiftLabel}-${new Date().toISOString().split('T')[0]}.csv`
    
    const headers = [
      { key: 'name', label: 'Product Name' },
      { key: 'quantity', label: 'Units Sold' },
      { key: 'revenue', label: `Revenue (${BUSINESS_INFO.currency})` },
      { key: 'avgPrice', label: `Avg Price per Unit (${BUSINESS_INFO.currency})` }
    ]
    
    const formattedData = reportData.topProductsData.map(product => ({
      name: product.name,
      quantity: product.quantity,
      revenue: product.revenue,
      avgPrice: product.quantity > 0 ? (product.revenue / product.quantity).toFixed(2) : '0.00'
    }))
    
    const csv = convertToCSV(formattedData, headers)
    downloadCSV(csv, filename)
  }

  // Export Profit Report
  const exportProfitReport = () => {
    const dateLabel = filterDate || 
                      (dateRange === 'today' ? 'Today' : 
                      dateRange === 'week' ? 'Last-7-Days' : 
                      dateRange === 'month' ? 'Last-30-Days' :
                      dateRange === 'custom' ? 'Custom-Range' :
                      'All')
    const cashierLabel = cashierFilter !== 'all' ? `-${getSelectedCashierName()?.replace(/\s+/g, '-')}` : ''
    
    // Add shift info to filename if specific shift selected
    let shiftLabel = ''
    if (selectedShiftId !== 'all') {
      const shiftsToSearch = currentUser?.role === 'admin' ? allShifts : cashierShifts
      const shift = shiftsToSearch.find(s => s.id === selectedShiftId)
      if (shift) {
        const startTime = new Date(shift.sessionStartTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }).replace(':', '')
        const endTime = shift.sessionEndTime 
          ? new Date(shift.sessionEndTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }).replace(':', '')
          : 'Active'
        shiftLabel = `-shift-${startTime}-${endTime}`
      }
    }
    
    const filename = `profit-report-${dateLabel}${cashierLabel}${shiftLabel}-${new Date().toISOString().split('T')[0]}.csv`
    
    const headers = [
      { key: 'name', label: 'Product' },
      { key: 'quantity', label: 'Qty Sold' },
      { key: 'sellingPrice', label: `Selling Price (${BUSINESS_INFO.currency})` },
      { key: 'buyingPrice', label: `Buying Price (${BUSINESS_INFO.currency})` },
      { key: 'revenue', label: `Total Revenue (${BUSINESS_INFO.currency})` },
      { key: 'cost', label: `Total Cost (${BUSINESS_INFO.currency})` },
      { key: 'profit', label: `Profit (${BUSINESS_INFO.currency})` },
      { key: 'margin', label: 'Margin (%)' }
    ]
    
    const formattedData = reportData.productProfitData.map(item => ({
      name: item.name,
      quantity: item.quantity,
      sellingPrice: item.sellingPrice,
      buyingPrice: item.costPrice,
      revenue: item.revenue,
      cost: item.cost,
      profit: item.profit,
      margin: item.margin
    }))
    
    // Add totals row
    formattedData.push({
      name: 'TOTAL',
      quantity: reportData.productProfitData.reduce((sum, i) => sum + i.quantity, 0),
      sellingPrice: '-',
      buyingPrice: '-',
      revenue: reportData.profitSummary?.totalRevenue || 0,
      cost: reportData.profitSummary?.totalCost || 0,
      profit: reportData.profitSummary?.totalProfit || 0,
      margin: reportData.profitSummary?.profitMargin || 0
    })
    
    const csv = convertToCSV(formattedData, headers)
    downloadCSV(csv, filename)
  }

  const handleCustomDateRangeChange = (startDate, endDate) => {
    setCustomStartDate(startDate)
    setCustomEndDate(endDate)
    setDateRange('custom')
    setFilterDate('')
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar 
        title="Reports & Analytics" 
        subtitle="Sales trends and inventory insights"
        actions={[]}
      />

      <div className="p-6 flex-1 overflow-auto">
        <div className="mb-6 space-y-4">
          {/* Branch Filter for Admin */}
          {isAdmin && branches.length > 0 && (
            <div className="flex items-center justify-between p-3 bg-card border border-border rounded-lg">
              <div className="text-sm text-muted-foreground">
                {selectedBranchId 
                  ? `Showing reports for: ${branches.find(b => b.id === selectedBranchId)?.name || 'Selected Branch'}`
                  : 'Showing reports from all branches'}
              </div>
              <BranchSelector />
            </div>
          )}
          
          <div className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center">
            <div className="flex gap-2 flex-wrap">
            <button
              onClick={exportSalesReport}
              className="px-4 py-2 bg-[#2C1810] hover:bg-[#3D2318] text-white font-semibold rounded-lg transition-colors flex items-center gap-2"
              title="Export Sales Summary Report"
            >
              <span>📊</span>
              <span>Export Summary</span>
            </button>
            <button
              onClick={exportTopProducts}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg transition-colors flex items-center gap-2"
              title="Export Top Products Report"
            >
              <span>📦</span>
              <span>Export Products</span>
            </button>
            <button
              onClick={exportProfitReport}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg transition-colors flex items-center gap-2"
              title="Export Profit Report"
            >
              <span>💰</span>
              <span>Export Profit Report</span>
            </button>
          </div>
          </div>

          {/* Simple Admin & Manager Filters */}
          {(currentUser?.role === 'admin' || currentUser?.role === 'manager') && (
            <div className="bg-card border-2 border-primary/30 rounded-xl p-4 shadow-lg">
              {/* Filter Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-4 border-b border-border">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-muted-foreground">Showing:</span>
                  <span className="px-3 py-1 bg-[#2C1810]/20 text-[#2C1810] dark:text-[#D4AF37] rounded-full text-sm font-bold">
                    {filterDate ? formatFilterDate(filterDate) : 'Today'}
                  </span>
                  {cashierFilter !== 'all' && (
                    <span className="px-3 py-1 bg-blue-500/20 text-blue-700 dark:text-blue-300 rounded-full text-sm font-bold">
                      {getSelectedCashierName()}
                    </span>
                  )}
                  {selectedShiftId !== 'all' && (
                    <span className="px-3 py-1 bg-orange-500/20 text-orange-700 dark:text-orange-300 rounded-full text-sm font-bold">
                      Shift Selected
                    </span>
                  )}
                </div>
                <button
                  onClick={resetFilters}
                  className="px-3 py-1.5 bg-primary text-primary-foreground text-sm font-bold rounded-lg hover:bg-primary/90 transition-colors"
                >
                  Show All
                </button>
              </div>
              
              {/* Simple Filter Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Cashier */}
                <div>
                  <label className="block text-sm font-semibold text-muted-foreground mb-2">👤 Cashier</label>
                  <select
                    value={cashierFilter}
                    onChange={(e) => setCashierFilter(e.target.value)}
                    className="w-full px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                  >
                    <option value="all">All Cashiers{isAdmin && selectedBranchId ? ` in ${branches.find(b => b.id === selectedBranchId)?.name || 'Branch'}` : ''} ({filteredCashiers.length})</option>
                    {filteredCashiers.map(cashier => (
                      <option key={cashier.id} value={cashier.id}>{cashier.name}</option>
                    ))}
                  </select>
                </div>
                
                {/* Date */}
                <div>
                  <label className="block text-sm font-semibold text-muted-foreground mb-2">📅 Date</label>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setFilterDate(getBusinessDayDateString())}
                      className={`flex-1 px-3 py-2 rounded-lg font-medium transition-colors ${
                        filterDate === getBusinessDayDateString()
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted hover:bg-muted/80 text-foreground'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      onClick={() => setFilterDate(getYesterdayBusinessDayDateString())}
                      className={`flex-1 px-3 py-2 rounded-lg font-medium transition-colors ${
                        filterDate === getYesterdayBusinessDayDateString()
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted hover:bg-muted/80 text-foreground'
                      }`}
                    >
                      Yesterday
                    </button>
                  </div>
                  <input
                    type="date"
                    value={filterDate}
                    onChange={(e) => setFilterDate(e.target.value)}
                    className="w-full mt-2 px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                  />
                </div>
                
                {/* Shift */}
                <div>
                  <label className="block text-sm font-semibold text-muted-foreground mb-2">⏰ Shift</label>
                  {(() => {
                    const filteredShifts = getFilteredShifts()
                    return filteredShifts.length > 0 ? (
                      <select
                        value={selectedShiftId}
                        onChange={(e) => setSelectedShiftId(e.target.value)}
                        className="w-full px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                      >
                        <option value="all">All Shifts ({filteredShifts.length})</option>
                        {filteredShifts.map(shift => {
                          const shiftLabel = formatShiftDisplay(shift)
                          return (
                            <option key={shift.id} value={shift.id}>
                              {shift.cashierName}: {shiftLabel}
                            </option>
                          )
                        })}
                      </select>
                    ) : (
                      <div className="px-3 py-2 bg-muted rounded-lg text-sm text-muted-foreground">
                        No shifts for this date{cashierFilter !== 'all' ? '/cashier' : ''}
                      </div>
                    )
                  })()}
                </div>
                
                {/* Quick Actions */}
                <div>
                  <label className="block text-sm font-semibold text-muted-foreground mb-2">📆 Quick Range</label>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setFilterDate('')
                        setDateRange('week')
                      }}
                      className={`flex-1 px-3 py-2 rounded-lg font-medium transition-colors ${
                        dateRange === 'week' && !filterDate
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted hover:bg-muted/80 text-foreground'
                      }`}
                    >
                      7 Days
                    </button>
                    <button
                      onClick={() => {
                        setFilterDate('')
                        setDateRange('month')
                      }}
                      className={`flex-1 px-3 py-2 rounded-lg font-medium transition-colors ${
                        dateRange === 'month' && !filterDate
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted hover:bg-muted/80 text-foreground'
                      }`}
                    >
                      30 Days
                    </button>
                    <button
                      onClick={() => {
                        setFilterDate('')
                        setDateRange('custom')
                      }}
                      className={`flex-1 px-3 py-2 rounded-lg font-medium transition-colors ${
                        dateRange === 'custom'
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted hover:bg-muted/80 text-foreground'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {dateRange === 'custom' && (
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">From</label>
                        <input
                          type="date"
                          value={customStartDate}
                          onChange={(e) => handleCustomDateRangeChange(e.target.value, customEndDate)}
                          className="w-full px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">To</label>
                        <input
                          type="date"
                          value={customEndDate}
                          onChange={(e) => handleCustomDateRangeChange(customStartDate, e.target.value)}
                          className="w-full px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Cashier Simple Filter - Clean UI */}
          {currentUser?.role !== 'admin' && (
            <div className="bg-card border-2 border-primary/30 rounded-xl p-4 shadow-lg">
              {/* Simple Date Buttons */}
              <div className="flex flex-wrap items-center gap-3 mb-4">
                <span className="text-sm font-semibold text-muted-foreground">📅 Date:</span>
                <button
                  onClick={() => {
                    setFilterDate(getBusinessDayDateString())
                    setSelectedShiftId('all')
                  }}
                  className={`px-4 py-2 rounded-lg font-bold transition-all ${
                    filterDate === getBusinessDayDateString()
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted hover:bg-muted/80 text-foreground'
                  }`}
                >
                  Today
                </button>
                <button
                  onClick={() => {
                    setFilterDate(getYesterdayBusinessDayDateString())
                    setSelectedShiftId('all')
                  }}
                  className={`px-4 py-2 rounded-lg font-bold transition-all ${
                    filterDate === getYesterdayBusinessDayDateString()
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted hover:bg-muted/80 text-foreground'
                  }`}
                >
                  Yesterday
                </button>
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => {
                    setFilterDate(e.target.value)
                    setDateRange('all')
                    setSelectedShiftId('all')
                  }}
                  max={getBusinessDayDateString()}
                  className="px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                />
                <button
                  onClick={() => {
                    setFilterDate('')
                    setDateRange('custom')
                    setSelectedShiftId('all')
                  }}
                  className={`px-4 py-2 rounded-lg font-bold transition-all ${
                    dateRange === 'custom'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted hover:bg-muted/80 text-foreground'
                  }`}
                >
                  Custom Range
                </button>
              </div>
              {dateRange === 'custom' && (
                <div className="flex flex-wrap items-center gap-3 mb-4">
                  <span className="text-sm font-semibold text-muted-foreground">📆 Range:</span>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => handleCustomDateRangeChange(e.target.value, customEndDate)}
                    className="px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                  />
                  <span className="text-sm font-semibold text-muted-foreground">to</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => handleCustomDateRangeChange(customStartDate, e.target.value)}
                    className="px-3 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
                  />
                </div>
              )}
              
              {/* Shift Selection */}
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-semibold text-muted-foreground">⏰ Shift:</span>
                {(() => {
                  const filteredShifts = getFilteredShifts()
                  return filteredShifts.length > 0 ? (
                    <>
                      <button
                        onClick={() => setSelectedShiftId('all')}
                        className={`px-4 py-2 rounded-lg font-bold transition-all ${
                          selectedShiftId === 'all'
                            ? 'bg-orange-500 text-white'
                            : 'bg-orange-500/20 text-orange-700 dark:text-orange-300 hover:bg-orange-500/30'
                        }`}
                      >
                        All Shifts ({filteredShifts.length})
                      </button>
                      {filteredShifts.map(shift => {
                        const shiftLabel = formatShiftDisplay(shift)
                        return (
                          <button
                            key={shift.id}
                            onClick={() => setSelectedShiftId(shift.id)}
                            className={`px-4 py-2 rounded-lg font-bold transition-all ${
                              selectedShiftId === shift.id
                                ? 'bg-orange-500 text-white'
                                : 'bg-orange-500/20 text-orange-700 dark:text-orange-300 hover:bg-orange-500/30'
                            }`}
                          >
                            {shiftLabel}
                          </button>
                        )
                      })}
                    </>
                  ) : (
                    <span className="text-sm text-muted-foreground italic">No shifts for this date</span>
                  )
                })()}
              </div>
              
              {/* Current Filter Summary */}
              <div className="mt-3 pt-3 border-t border-border">
                <p className="text-sm text-muted-foreground">
                  Showing: <span className="font-bold text-foreground">{formatFilterDate(filterDate)}</span>
                  {selectedShiftId !== 'all' && (
                    <span> • <span className="font-bold text-orange-600">{(() => {
                      const shift = cashierShifts.find(s => s.id === selectedShiftId)
                      if (!shift) return ''
                      const st = new Date(shift.sessionStartTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })
                      const et = shift.sessionEndTime 
                        ? new Date(shift.sessionEndTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })
                        : 'Active'
                      return `${st} - ${et}`
                    })()}</span> shift</span>
                  )}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Sales Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
          <div className="bg-linear-to-br from-blue-500 to-blue-600 text-white rounded-xl p-5 shadow-lg">
            <div className="text-sm opacity-90 mb-1">Total Sales</div>
            <div className="text-3xl font-bold">{BUSINESS_INFO.currency} {(reportData.salesSummary.totalSales || 0).toLocaleString()}</div>
          </div>
          <div className="bg-linear-to-br from-green-500 to-green-600 text-white rounded-xl p-5 shadow-lg">
            <div className="text-sm opacity-90 mb-1">Transactions</div>
            <div className="text-3xl font-bold">{reportData.salesSummary.totalTransactions || 0}</div>
          </div>
          <div className="bg-linear-to-br from-purple-500 to-purple-600 text-white rounded-xl p-5 shadow-lg">
            <div className="text-sm opacity-90 mb-1">Avg. Transaction</div>
            <div className="text-3xl font-bold">{BUSINESS_INFO.currency} {(reportData.salesSummary.averageTransaction || 0).toLocaleString()}</div>
          </div>
          <div className="bg-linear-to-br from-yellow-500 to-yellow-600 text-white rounded-xl p-5 shadow-lg">
            <div className="text-sm opacity-90 mb-1">Cash Sales</div>
            <div className="text-3xl font-bold">{BUSINESS_INFO.currency} {(reportData.salesSummary.cashSales || 0).toLocaleString()}</div>
          </div>
          <div className="bg-linear-to-br from-indigo-500 to-indigo-600 text-white rounded-xl p-5 shadow-lg">
            <div className="text-sm opacity-90 mb-1">M-Pesa Sales</div>
            <div className="text-3xl font-bold">{BUSINESS_INFO.currency} {(reportData.salesSummary.mpesaSales || 0).toLocaleString()}</div>
          </div>
          <div className="bg-linear-to-br from-pink-500 to-pink-600 text-white rounded-xl p-5 shadow-lg">
            <div className="text-sm opacity-90 mb-1">Split Sales</div>
            <div className="text-3xl font-bold">{BUSINESS_INFO.currency} {(reportData.salesSummary.splitSales || 0).toLocaleString()}</div>
          </div>
        </div>

        {/* 💰 PROFIT SUMMARY - Simple Cards */}
        <div className="mb-6">
          <h3 className="text-xl font-bold text-foreground mb-4 flex items-center gap-2">
            <span className="text-2xl">💰</span> Profit Summary
            {(cashierFilter !== 'all' || filterDate) && (
              <span className="text-sm font-normal text-muted-foreground ml-2">
                (Filtered view)
              </span>
            )}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-card border-2 border-blue-500/30 rounded-xl p-5 shadow-lg">
              <div className="text-sm text-muted-foreground mb-1">💵 Total Revenue</div>
              <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                {BUSINESS_INFO.currency} {(reportData.profitSummary?.totalRevenue || 0).toLocaleString()}
              </div>
              <div className="text-xs text-muted-foreground mt-1">Money received from sales</div>
            </div>
            <div className="bg-card border-2 border-red-500/30 rounded-xl p-5 shadow-lg">
              <div className="text-sm text-muted-foreground mb-1">📦 Total Cost</div>
              <div className="text-2xl font-bold text-red-600 dark:text-red-400">
                {BUSINESS_INFO.currency} {(reportData.profitSummary?.totalCost || 0).toLocaleString()}
              </div>
              <div className="text-xs text-muted-foreground mt-1">Cost of items sold</div>
            </div>
            <div className="bg-card border-2 border-green-500/30 rounded-xl p-5 shadow-lg">
              <div className="text-sm text-muted-foreground mb-1">✨ Total Profit</div>
              <div className={`text-2xl font-bold ${(reportData.profitSummary?.totalProfit || 0) >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                {BUSINESS_INFO.currency} {(reportData.profitSummary?.totalProfit || 0).toLocaleString()}
              </div>
              <div className="text-xs text-muted-foreground mt-1">Revenue minus cost</div>
            </div>
            <div className="bg-card border-2 border-purple-500/30 rounded-xl p-5 shadow-lg">
              <div className="text-sm text-muted-foreground mb-1">📊 Profit Margin</div>
              <div className={`text-2xl font-bold ${(reportData.profitSummary?.profitMargin || 0) >= 20 ? 'text-green-600 dark:text-green-400' : 'text-orange-600 dark:text-orange-400'}`}>
                {reportData.profitSummary?.profitMargin || 0}%
              </div>
              <div className="text-xs text-muted-foreground mt-1">Profit ÷ Revenue × 100</div>
            </div>
          </div>
        </div>

        {/* 📋 PROFIT PER ITEM TABLE - Simple View */}
        <div className="bg-card border-2 border-border rounded-xl p-5 shadow-lg mb-6">
          <h3 className="text-xl font-bold text-foreground mb-4 flex items-center gap-2">
            <span className="text-2xl">📋</span> Profit Per Item
            <span className="text-sm font-normal text-muted-foreground ml-2">
              ({reportData.productProfitData?.length || 0} products)
            </span>
          </h3>
          
          {reportData.productProfitData && reportData.productProfitData.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b-2 border-border bg-muted/50">
                    <th className="px-4 py-3 text-left font-bold">Product</th>
                    <th className="px-4 py-3 text-right font-bold">Qty Sold</th>
                    <th className="px-4 py-3 text-right font-bold">Selling Price</th>
                    <th className="px-4 py-3 text-right font-bold">Buying Price</th>
                    <th className="px-4 py-3 text-right font-bold">Total Revenue</th>
                    <th className="px-4 py-3 text-right font-bold">Total Cost</th>
                    <th className="px-4 py-3 text-right font-bold text-green-600 dark:text-green-400">Profit</th>
                    <th className="px-4 py-3 text-right font-bold">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {reportData.productProfitData.map((item, idx) => (
                    <tr key={idx} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">{item.name}</td>
                      <td className="px-4 py-3 text-right">{item.quantity}</td>
                      <td className="px-4 py-3 text-right">{BUSINESS_INFO.currency} {item.sellingPrice?.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right text-muted-foreground">{BUSINESS_INFO.currency} {item.costPrice?.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right">{BUSINESS_INFO.currency} {item.revenue?.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right text-muted-foreground">{BUSINESS_INFO.currency} {item.cost?.toLocaleString()}</td>
                      <td className={`px-4 py-3 text-right font-bold ${item.profit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                        {BUSINESS_INFO.currency} {item.profit?.toLocaleString()}
                      </td>
                      <td className={`px-4 py-3 text-right font-semibold ${item.margin >= 20 ? 'text-green-600 dark:text-green-400' : 'text-orange-600 dark:text-orange-400'}`}>
                        {item.margin}%
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-muted/50 border-t-2 border-border">
                  <tr className="font-bold">
                    <td className="px-4 py-3">TOTAL</td>
                    <td className="px-4 py-3 text-right">
                      {reportData.productProfitData.reduce((sum, i) => sum + i.quantity, 0)}
                    </td>
                    <td className="px-4 py-3 text-right">-</td>
                    <td className="px-4 py-3 text-right">-</td>
                    <td className="px-4 py-3 text-right">
                      {BUSINESS_INFO.currency} {reportData.profitSummary?.totalRevenue?.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {BUSINESS_INFO.currency} {reportData.profitSummary?.totalCost?.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-green-600 dark:text-green-400">
                      {BUSINESS_INFO.currency} {reportData.profitSummary?.totalProfit?.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-purple-600 dark:text-purple-400">
                      {reportData.profitSummary?.profitMargin}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              <span className="text-4xl block mb-2">📦</span>
              No sales data for the selected period
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          <ReportsChart title="Sales by Payment Method" type="pie" data={reportData.paymentMethodData} />
          <ReportsChart title="Daily Sales Trend" type="line" data={reportData.dailySalesData} />
        </div>

        {/* Product Sales Ranking - Full Width */}
        <div className="bg-card border-2 border-border rounded-lg p-6 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
            <div>
              <h3 className="text-2xl font-bold text-foreground">Product Sales Ranking</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Products ranked from highest to lowest by {productSortBy === 'revenue' ? 'revenue' : 'quantity sold'}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setProductSortBy('revenue')}
                className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                  productSortBy === 'revenue'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary text-secondary-foreground hover:bg-secondary/80'
                }`}
              >
                By Revenue
              </button>
              <button
                onClick={() => setProductSortBy('quantity')}
                className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                  productSortBy === 'quantity'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary text-secondary-foreground hover:bg-secondary/80'
                }`}
              >
                By Quantity
              </button>
            </div>
          </div>
          
          {reportData.topProductsData.length > 0 ? (
            <div className="space-y-2">
              {reportData.topProductsData
                .sort((a, b) => productSortBy === 'revenue' ? b.revenue - a.revenue : b.quantity - a.quantity)
                .map((product, index) => (
                  <div key={index} className="flex items-center justify-between p-4 bg-accent/30 rounded-lg hover:bg-accent/50 transition-colors">
                    <div className="flex items-center gap-4 flex-1">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-lg ${
                        index === 0 ? 'bg-yellow-500 text-white' :
                        index === 1 ? 'bg-gray-400 text-white' :
                        index === 2 ? 'bg-orange-600 text-white' :
                        'bg-primary text-primary-foreground'
                      }`}>
                        {index + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-foreground text-lg truncate">{product.name}</div>
                        <div className="text-sm text-muted-foreground">
                          {product.quantity} units sold
                        </div>
                      </div>
                    </div>
                    <div className="text-right ml-4">
                      <div className="font-bold text-success text-lg">{BUSINESS_INFO.currency} {(product.revenue || 0).toLocaleString()}</div>
                      <div className="text-xs text-muted-foreground">
                        {BUSINESS_INFO.currency} {product.quantity > 0 ? ((product.revenue || 0) / product.quantity).toFixed(2) : '0.00'}/unit
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          ) : (
            <p className="text-center text-muted-foreground py-12">No sales data available for the selected period</p>
          )}
        </div>

      </div>
    </div>
  )
}
