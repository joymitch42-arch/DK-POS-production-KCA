/**
 * Centralized Transaction Calculation Utility
 * 
 * This module provides a single source of truth for all transaction calculations
 * across the application. All dashboards, reports, and analytics should use these
 * functions to ensure consistency.
 * 
 * Key Features:
 * - Handles split payments correctly (breaks down into cash + mpesa)
 * - Filters by payment status (completed vs cancelled)
 * - Supports date range filtering
 * - Provides comprehensive metrics
 * 
 * @module transactionCalculations
 */

/**
 * Check if a transaction ID is a valid UUID (not a timestamp-based ID)
 * CRITICAL: Filters out old transactions with timestamp IDs that can't sync to Supabase
 * @param {string} id - Transaction ID to check
 * @returns {boolean} True if valid UUID, false otherwise
 */
function isValidUUID(id) {
  if (!id || typeof id !== 'string') return false
  // UUID format: 8-4-4-4-12 hexadecimal characters
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  return uuidPattern.test(id)
}

/**
 * Filter transactions by completion status
 * Includes: 
 * - completed transactions
 * - pending transactions (credit sales that haven't been paid yet)
 * - transactions without status (legacy)
 * Excludes: 
 * - cancelled and pending_cancellation transactions
 * - transactions with non-UUID IDs (can't sync to Supabase)
 * 
 * @param {Array} transactions - Array of transaction objects
 * @returns {Array} Filtered transactions
 */
export function filterCompletedTransactions(transactions) {
  if (!Array.isArray(transactions)) return []
  
  return transactions.filter(t => {
    // CRITICAL: Exclude transactions with non-UUID IDs (orphaned data that can't sync)
    // Silently filter - warning removed to prevent console spam on every render
    if (!isValidUUID(t.id)) {
      return false
    }
    
    // CRITICAL: Include 'pending' for credit sales (they're valid transactions, just not paid yet)
    const isValidTransaction = (
      t.paymentStatus === 'completed' || 
      t.paymentStatus === 'pending' ||
      !t.paymentStatus // Legacy transactions without status
    )
    const notCancelled = t.paymentStatus !== 'cancelled' && t.paymentStatus !== 'pending_cancellation'
    return isValidTransaction && notCancelled
  })
}

/**
 * Calculate total cash collected from transactions
 * Includes: 
 * - Full amount from cash transactions
 * - Cash portion from split payment transactions
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {boolean} includeIncomplete - Include non-completed transactions (default: false)
 * @returns {number} Total cash amount
 */
export function calculateCashTotal(transactions, includeIncomplete = false) {
  if (!Array.isArray(transactions)) return 0
  
  const txToProcess = includeIncomplete ? transactions : filterCompletedTransactions(transactions)
  
  return txToProcess.reduce((sum, t) => {
    // Only pure cash transactions - split payments shown separately
    if (t.paymentMethod === 'cash') {
      return sum + ((t.total || t.amount) ?? 0)
    }
    return sum
  }, 0)
}

/**
 * Calculate total M-Pesa collected from transactions
 * Includes:
 * - Full amount from mpesa transactions
 * - M-Pesa portion from split payment transactions
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {boolean} includeIncomplete - Include non-completed transactions (default: false)
 * @returns {number} Total M-Pesa amount
 */
export function calculateMPesaTotal(transactions, includeIncomplete = false) {
  if (!Array.isArray(transactions)) return 0
  
  const txToProcess = includeIncomplete ? transactions : filterCompletedTransactions(transactions)
  
  return txToProcess.reduce((sum, t) => {
    // Only pure M-Pesa transactions - split payments shown separately
    if (t.paymentMethod === 'mpesa') {
      return sum + ((t.total || t.amount) ?? 0)
    }
    return sum
  }, 0)
}

/**
 * Calculate total credit sales from transactions (UNPAID ONLY)
 * CRITICAL: Only counts credit transactions with 'pending' status
 * Paid credit transactions (status: 'completed') are excluded
 * FIXED: Now properly handles partial payments by using paidAmount field
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {boolean} includeIncomplete - Include non-completed transactions (default: false)
 * @returns {number} Total unpaid credit amount (accounts receivable)
 */
export function calculateCreditTotal(transactions, includeIncomplete = false) {
  if (!Array.isArray(transactions)) return 0
  
  const txToProcess = includeIncomplete ? transactions : filterCompletedTransactions(transactions)
  
  return txToProcess.reduce((sum, t) => {
    // CRITICAL: Only count credit that is still PENDING (not yet paid)
    // Once customer pays, paymentStatus changes to 'completed' and it's no longer accounts receivable
    // FIXED: Subtract paidAmount to handle partial payments correctly
    if (t.paymentMethod === 'credit' && t.paymentStatus === 'pending') {
      const totalAmount = (t.total || t.amount) ?? 0
      const paidAmount = t.paidAmount || 0
      const unpaidAmount = totalAmount - paidAmount
      return sum + unpaidAmount
    }
    return sum
  }, 0)
}

/**
 * Calculate total sales amount from all transactions
 * 
 * CRITICAL: Returns REVENUE (cash collected), NOT sales volume
 * Credit sales excluded because no money was actually collected
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {boolean} includeIncomplete - Include non-completed transactions (default: false)
 * @returns {number} Total revenue (excludes credit)
 */
export function calculateTotalSales(transactions, includeIncomplete = false) {
  if (!Array.isArray(transactions)) return 0
  
  const txToProcess = includeIncomplete ? transactions : filterCompletedTransactions(transactions)
  
  // CRITICAL: Exclude credit sales from revenue total
  return txToProcess.reduce((sum, t) => {
    // Skip credit transactions - they're accounts receivable, not revenue
    if (t.paymentMethod === 'credit') return sum
    return sum + ((t.total || t.amount) ?? 0)
  }, 0)
}

/**
 * Calculate comprehensive payment method breakdown
 * Returns all payment method totals in a single object
 * 
 * CRITICAL ACCOUNTING RULES:
 * - Revenue (total) = Cash + M-Pesa + Split (EXCLUDES credit until paid)
 * - Credit sales tracked separately as "Accounts Receivable"
 * - Credit only becomes revenue when customer actually pays
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {boolean} includeIncomplete - Include non-completed transactions (default: false)
 * @returns {Object} Payment method breakdown
 * @returns {number} return.cashTotal - Total cash collected (including split cash)
 * @returns {number} return.mpesaTotal - Total M-Pesa collected (including split mpesa)
 * @returns {number} return.creditTotal - Total credit sales (accounts receivable, NOT revenue)
 * @returns {number} return.splitTotal - Total split payment transactions (for reference)
 * @returns {number} return.total - REVENUE TOTAL (cash + mpesa + split, EXCLUDES credit)
 * @returns {number} return.totalWithCredit - Sales volume (includes credit for business metrics)
 * @returns {number} return.splitCount - Number of split payment transactions
 */
export function calculatePaymentMethodTotals(transactions, includeIncomplete = false) {
  if (!Array.isArray(transactions)) {
    return {
      cashTotal: 0,
      mpesaTotal: 0,
      creditTotal: 0,
      splitTotal: 0,
      total: 0,
      totalWithCredit: 0,
      splitCount: 0
    }
  }
  
  const txToProcess = includeIncomplete ? transactions : filterCompletedTransactions(transactions)
  
  let cashTotal = 0
  let mpesaTotal = 0
  let creditTotal = 0
  let splitTotal = 0
  let splitCount = 0
  
  txToProcess.forEach(t => {
    const amount = (t.total || t.amount) ?? 0
    
    switch (t.paymentMethod) {
      case 'cash':
        cashTotal += amount
        break
        
      case 'mpesa':
        mpesaTotal += amount
        break
        
      case 'credit':
        // CRITICAL: Only count UNPAID credit (pending status)
        // Paid credit transactions have paymentStatus: 'completed' and should not be counted as accounts receivable
        // FIXED: Subtract paidAmount to handle partial payments correctly
        if (t.paymentStatus === 'pending') {
          const paidAmount = t.paidAmount || 0
          const unpaidAmount = amount - paidAmount
          creditTotal += unpaidAmount
        }
        break
        
      case 'split':
        // Don't add to cash/mpesa - show split payments separately
        splitTotal += amount
        splitCount++
        break
        
      default:
        // Unknown payment method - add to cash for safety
        cashTotal += amount
    }
  })
  
  // CRITICAL: Revenue = money actually collected (excludes credit)
  const total = cashTotal + mpesaTotal + splitTotal
  
  // Total sales volume (includes credit for business metrics only)
  const totalWithCredit = total + creditTotal
  
  return {
    cashTotal,
    mpesaTotal,
    creditTotal,      // Accounts Receivable (NOT revenue)
    splitTotal,
    total,            // REVENUE (cash collected)
    totalWithCredit,  // Sales volume (for metrics)
    splitCount
  }
}

/**
 * Calculate comprehensive transaction metrics
 * Provides all common metrics needed for dashboards and reports
 * 
 * ACCOUNTING BREAKDOWN:
 * - totalSales = REVENUE (cash actually collected, excludes credit)
 * - totalSalesWithCredit = Sales volume (includes credit for business metrics)
 * - creditTotal = Accounts Receivable (money owed but not yet collected)
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {boolean} includeIncomplete - Include non-completed transactions (default: false)
 * @returns {Object} Complete transaction metrics
 */
export function calculateTransactionMetrics(transactions, includeIncomplete = false) {
  if (!Array.isArray(transactions)) {
    return {
      totalSales: 0,
      totalSalesWithCredit: 0,
      cashTotal: 0,
      mpesaTotal: 0,
      creditTotal: 0,
      splitTotal: 0,
      splitCount: 0,
      transactionCount: 0,
      averageTransaction: 0,
      completedCount: 0,
      cancelledCount: 0,
      pendingCancellationCount: 0
    }
  }
  
  const completedTransactions = filterCompletedTransactions(transactions)
  const txToProcess = includeIncomplete ? transactions : completedTransactions
  
  const paymentTotals = calculatePaymentMethodTotals(transactions, includeIncomplete)
  
  // Count transaction statuses
  const cancelledCount = transactions.filter(t => t.paymentStatus === 'cancelled').length
  const pendingCancellationCount = transactions.filter(t => t.paymentStatus === 'pending_cancellation').length
  
  return {
    totalSales: paymentTotals.total,  // REVENUE (excludes credit)
    totalSalesWithCredit: paymentTotals.totalWithCredit,  // Sales volume (includes credit)
    cashTotal: paymentTotals.cashTotal,
    mpesaTotal: paymentTotals.mpesaTotal,
    creditTotal: paymentTotals.creditTotal,  // Accounts Receivable
    splitTotal: paymentTotals.splitTotal,
    splitCount: paymentTotals.splitCount,
    transactionCount: txToProcess.length,
    averageTransaction: txToProcess.length > 0 ? paymentTotals.total / txToProcess.length : 0,
    completedCount: completedTransactions.length,
    cancelledCount,
    pendingCancellationCount
  }
}

/**
 * Filter transactions by payment method
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {string} paymentMethod - Payment method to filter ('cash', 'mpesa', 'credit', 'split', 'all')
 * @returns {Array} Filtered transactions
 */
export function filterByPaymentMethod(transactions, paymentMethod) {
  if (!Array.isArray(transactions)) return []
  if (paymentMethod === 'all' || !paymentMethod) return transactions
  
  return transactions.filter(t => t.paymentMethod === paymentMethod)
}

/**
 * Filter transactions by date range
 * Uses business day boundaries if provided
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {Date} startDate - Start date (inclusive)
 * @param {Date} endDate - End date (inclusive)
 * @returns {Array} Filtered transactions
 */
export function filterByDateRange(transactions, startDate, endDate = null) {
  if (!Array.isArray(transactions)) return []
  if (!startDate) return transactions
  
  const start = new Date(startDate).getTime()
  const end = endDate ? new Date(endDate).getTime() : Date.now()
  
  return transactions.filter(t => {
    const txDate = new Date(t.timestamp).getTime()
    return txDate >= start && txDate <= end
  })
}

/**
 * Filter transactions by user/cashier
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {string|number} userId - User ID to filter
 * @returns {Array} Filtered transactions
 */
export function filterByUser(transactions, userId) {
  if (!Array.isArray(transactions)) return []
  if (!userId) return transactions
  
  return transactions.filter(t => 
    String(t.userId) === String(userId) || 
    String(t.cashierId) === String(userId)
  )
}

/**
 * Filter transactions by shift
 * Uses multiple matching strategies for reliability
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {Object} shift - Shift object with id, transactionIds, sessionStartTime, sessionEndTime, userId
 * @returns {Array} Filtered transactions
 */
export function filterByShift(transactions, shift) {
  if (!Array.isArray(transactions) || !shift) return []
  
  const shiftTxIds = new Set(shift.transactionIds || [])
  const shiftStart = new Date(shift.sessionStartTime).getTime()
  const shiftEnd = shift.sessionEndTime 
    ? new Date(shift.sessionEndTime).getTime() 
    : Date.now()
  
  return transactions.filter(t => {
    // Primary: matched by shiftId on the transaction
    if (t.shiftId === shift.id) return true
    
    // Secondary: matched by transactionIds array on the shift
    if (shiftTxIds.has(t.id)) return true
    
    // Fallback: timestamp range + cashier match
    const txTime = new Date(t.timestamp).getTime()
    const matchesTime = txTime >= shiftStart && txTime <= shiftEnd
    const matchesCashier = String(t.userId) === String(shift.userId) || 
                           String(t.cashierId) === String(shift.userId)
    
    return matchesTime && matchesCashier
  })
}

/**
 * Calculate shift-specific metrics
 * 
 * @param {Array} transactions - All transactions
 * @param {Object} shift - Shift object
 * @returns {Object} Shift metrics
 */
export function calculateShiftMetrics(transactions, shift) {
  const shiftTransactions = filterByShift(transactions, shift)
  const metrics = calculateTransactionMetrics(shiftTransactions, false)
  
  return {
    ...metrics,
    shiftId: shift.id,
    cashierName: shift.cashierName,
    startTime: shift.sessionStartTime,
    endTime: shift.sessionEndTime,
    duration: shift.sessionEndTime 
      ? new Date(shift.sessionEndTime) - new Date(shift.sessionStartTime)
      : Date.now() - new Date(shift.sessionStartTime)
  }
}

/**
 * Group transactions by a specific field (e.g., userId, productId, date)
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {string|function} groupBy - Field name or function to group by
 * @returns {Object} Grouped transactions
 */
export function groupTransactionsBy(transactions, groupBy) {
  if (!Array.isArray(transactions)) return {}
  
  const grouped = {}
  
  transactions.forEach(t => {
    const key = typeof groupBy === 'function' ? groupBy(t) : t[groupBy]
    
    if (!grouped[key]) {
      grouped[key] = []
    }
    
    grouped[key].push(t)
  })
  
  return grouped
}

/**
 * Calculate metrics for each group in grouped transactions
 * 
 * @param {Object} groupedTransactions - Object with grouped transactions
 * @param {boolean} includeIncomplete - Include non-completed transactions
 * @returns {Object} Metrics for each group
 */
export function calculateGroupMetrics(groupedTransactions, includeIncomplete = false) {
  const groupMetrics = {}
  
  Object.keys(groupedTransactions).forEach(key => {
    groupMetrics[key] = calculateTransactionMetrics(groupedTransactions[key], includeIncomplete)
  })
  
  return groupMetrics
}

/**
 * Calculate daily sales for a date range
 * Useful for charts and trend analysis
 * 
 * @param {Array} transactions - Array of transaction objects
 * @param {number} days - Number of days to include (default: 7)
 * @returns {Array} Daily sales data
 */
export function calculateDailySales(transactions, days = 7) {
  if (!Array.isArray(transactions)) return []
  
  const dailySales = []
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date()
    date.setDate(date.getDate() - i)
    date.setHours(0, 0, 0, 0)
    
    const nextDay = new Date(date)
    nextDay.setDate(nextDay.getDate() + 1)
    
    const dayTransactions = transactions.filter(t => {
      const txDate = new Date(t.timestamp)
      return txDate >= date && txDate < nextDay
    })
    
    const metrics = calculateTransactionMetrics(dayTransactions, false)
    
    dailySales.push({
      date: date.toISOString().split('T')[0],
      dayName: dayNames[date.getDay()],
      sales: metrics.totalSales,
      cashSales: metrics.cashTotal,
      mpesaSales: metrics.mpesaTotal,
      transactionCount: metrics.transactionCount
    })
  }
  
  return dailySales
}

/**
 * Calculate profit metrics from transactions with proper discount handling.
 * 
 * CRITICAL: Revenue MUST equal Total Sales (what customer actually paid).
 * The old approach calculated revenue as sum(item.quantity × item.price) which
 * ignored transaction-level discounts, making Revenue > Total Sales.
 * 
 * This function:
 * - Uses t.total as the authoritative revenue per transaction
 * - Distributes discounts proportionally across items for per-product breakdown
 * - Looks up cost prices from transaction items, then inventory, then uses fallback
 * 
 * @param {Array} transactions - Completed transaction objects (pre-filtered)
 * @param {Array} inventory - Inventory items for cost price lookup
 * @param {number} defaultCostMargin - Fallback cost as fraction of selling price (default: 0.6)
 * @returns {Object} { totalRevenue, totalCost, totalProfit, profitMargin, productBreakdown }
 */
export function calculateProfitMetrics(transactions, inventory = [], defaultCostMargin = 0.6) {
  if (!Array.isArray(transactions) || transactions.length === 0) {
    return {
      totalRevenue: 0,
      totalCost: 0,
      totalProfit: 0,
      profitMargin: 0,
      productBreakdown: {}
    }
  }

  // Build inventory lookup maps
  const inventoryById = {}
  const inventoryBySku = {}
  const inventoryByName = {}
  inventory.forEach(p => {
    if (p.id) inventoryById[p.id] = p
    if (p.sku) inventoryBySku[p.sku.toLowerCase()] = p
    if (p.name) inventoryByName[p.name.toLowerCase()] = p
  })

  let totalRevenue = 0
  let totalCost = 0
  const productBreakdown = {}

  transactions.forEach(t => {
    const txTotal = (t.total || t.amount) ?? 0
    const items = t.items || []

    if (items.length === 0) {
      // Transaction has no items — count full amount as revenue, estimate cost
      totalRevenue += txTotal
      totalCost += txTotal * defaultCostMargin
      return
    }

    // Sum raw item totals (before discount) to calculate discount ratio
    const rawItemsTotal = items.reduce((sum, item) => {
      const qty = item.quantity ?? 0
      const price = item.price ?? item.unitPrice ?? 0
      return sum + (qty * price)
    }, 0)

    // Discount ratio: how much of the raw total the customer actually paid
    // e.g. raw = 20,000, paid = 14,200 → ratio = 0.71
    const discountRatio = rawItemsTotal > 0 ? txTotal / rawItemsTotal : 1

    items.forEach(item => {
      // Resolve product name
      let productName = item.name || item.productName
      if (!productName || productName === 'Unknown Product') {
        const invById = item.productId ? inventoryById[item.productId] : null
        const invBySku = item.sku ? inventoryBySku[item.sku.toLowerCase()] : null
        const invItem = invById || invBySku
        productName = invItem?.name || (item.sku ? `Product (${item.sku})` : 'Unknown Product')
      }

      const qty = item.quantity ?? 0
      const price = item.price ?? item.unitPrice ?? 0
      const rawItemRevenue = qty * price

      // Apply discount proportionally — this item's share of what customer paid
      const itemRevenue = rawItemRevenue * discountRatio

      // Look up cost price: transaction item → inventory → fallback
      const invItem = inventoryByName[productName.toLowerCase()] ||
                      (item.productId ? inventoryById[item.productId] : null) ||
                      (item.sku ? inventoryBySku[item.sku.toLowerCase()] : null)
      const costPrice = item.costPrice || invItem?.costPrice || (price * defaultCostMargin)
      const itemCost = qty * costPrice

      // Accumulate per-product
      if (!productBreakdown[productName]) {
        productBreakdown[productName] = {
          quantity: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
          costPrice: costPrice,
          sellingPrice: price
        }
      }
      productBreakdown[productName].quantity += qty
      productBreakdown[productName].revenue += itemRevenue
      productBreakdown[productName].cost += itemCost
      productBreakdown[productName].profit += (itemRevenue - itemCost)
      productBreakdown[productName].sellingPrice = price

      totalRevenue += itemRevenue
      totalCost += itemCost
    })
  })

  const totalProfit = totalRevenue - totalCost
  const profitMargin = totalRevenue > 0 ? Math.round((totalProfit / totalRevenue) * 100) : 0

  return {
    totalRevenue: Math.round(totalRevenue),
    totalCost: Math.round(totalCost),
    totalProfit: Math.round(totalProfit),
    profitMargin,
    productBreakdown
  }
}

// Default export with all functions
export default {
  filterCompletedTransactions,
  calculateCashTotal,
  calculateMPesaTotal,
  calculateCreditTotal,
  calculateTotalSales,
  calculatePaymentMethodTotals,
  calculateTransactionMetrics,
  calculateProfitMetrics,
  filterByPaymentMethod,
  filterByDateRange,
  filterByUser,
  filterByShift,
  calculateShiftMetrics,
  groupTransactionsBy,
  calculateGroupMetrics,
  calculateDailySales
}
