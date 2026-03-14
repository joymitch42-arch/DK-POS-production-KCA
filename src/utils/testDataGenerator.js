/**
 * Test Data Generator
 * 
 * Generates realistic transaction data for testing the system
 * Can be used in browser console or test scripts
 */

/**
 * Generate a random transaction ID
 */
export function generateTransactionId() {
  return `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
}

/**
 * Generate a random timestamp within a date range
 * @param {Date} startDate - Start of range
 * @param {Date} endDate - End of range
 * @returns {string} ISO timestamp
 */
export function generateTimestamp(startDate, endDate) {
  const start = startDate.getTime()
  const end = endDate.getTime()
  const randomTime = start + Math.random() * (end - start)
  return new Date(randomTime).toISOString()
}

/**
 * Product catalog for realistic transactions
 */
export const PRODUCT_CATALOG = [
  { name: 'Tusker Beer', price: 250, category: 'beer' },
  { name: 'Guinness', price: 280, category: 'beer' },
  { name: 'White Cap', price: 230, category: 'beer' },
  { name: 'Pilsner', price: 220, category: 'beer' },
  { name: 'Johnnie Walker Red', price: 1200, category: 'whiskey' },
  { name: 'Johnnie Walker Black', price: 2500, category: 'whiskey' },
  { name: 'Jameson', price: 1800, category: 'whiskey' },
  { name: 'Jack Daniels', price: 2200, category: 'whiskey' },
  { name: 'Smirnoff Vodka', price: 1400, category: 'vodka' },
  { name: 'Absolut Vodka', price: 1600, category: 'vodka' },
  { name: 'Kenya Cane', price: 600, category: 'spirits' },
  { name: 'Red Wine', price: 800, category: 'wine' },
  { name: 'White Wine', price: 900, category: 'wine' },
  { name: 'Coca Cola', price: 80, category: 'soda' },
  { name: 'Fanta Orange', price: 80, category: 'soda' },
  { name: 'Sprite', price: 80, category: 'soda' },
  { name: 'Water 500ml', price: 50, category: 'water' },
  { name: 'Chips', price: 150, category: 'snacks' },
  { name: 'Chicken', price: 300, category: 'food' },
  { name: 'Nyama Choma', price: 500, category: 'food' }
]

/**
 * Generate random transaction items
 * @param {number} minItems - Minimum number of items
 * @param {number} maxItems - Maximum number of items
 * @returns {Array} Transaction items
 */
export function generateTransactionItems(minItems = 1, maxItems = 5) {
  const itemCount = Math.floor(Math.random() * (maxItems - minItems + 1)) + minItems
  const items = []
  
  for (let i = 0; i < itemCount; i++) {
    const product = PRODUCT_CATALOG[Math.floor(Math.random() * PRODUCT_CATALOG.length)]
    const quantity = Math.floor(Math.random() * 5) + 1
    
    items.push({
      id: `item-${i + 1}`,
      name: product.name,
      price: product.price,
      quantity: quantity,
      category: product.category
    })
  }
  
  return items
}

/**
 * Calculate total from items
 */
export function calculateItemsTotal(items) {
  return items.reduce((sum, item) => sum + (item.price * item.quantity), 0)
}

/**
 * Generate a split payment breakdown
 * @param {number} total - Transaction total
 * @param {number} cashPercentage - Percentage to pay in cash (0-100)
 * @returns {Object} Split payment object
 */
export function generateSplitPayment(total, cashPercentage = null) {
  // If no percentage specified, use random between 30-70%
  const cashPercent = cashPercentage !== null ? cashPercentage : (Math.random() * 40 + 30)
  const cashAmount = Math.round(total * (cashPercent / 100))
  const mpesaAmount = total - cashAmount
  
  return {
    cashAmount,
    mpesaAmount
  }
}

/**
 * Generate a single transaction
 * @param {Object} options - Transaction options
 * @returns {Object} Transaction object
 */
export function generateTransaction(options = {}) {
  const {
    userId = 'cashier1',
    cashierId = 'cashier1',
    paymentMethod = null, // Auto-select if null
    paymentStatus = 'completed',
    timestamp = null,
    shiftId = null,
    items = null
  } = options
  
  // Generate items if not provided
  const txItems = items || generateTransactionItems()
  const total = calculateItemsTotal(txItems)
  
  // Auto-select payment method if not specified
  let selectedPaymentMethod = paymentMethod
  if (!selectedPaymentMethod) {
    const rand = Math.random()
    if (rand < 0.4) selectedPaymentMethod = 'cash'
    else if (rand < 0.7) selectedPaymentMethod = 'mpesa'
    else if (rand < 0.95) selectedPaymentMethod = 'split'
    else selectedPaymentMethod = 'credit'
  }
  
  const transaction = {
    id: generateTransactionId(),
    total,
    amount: total,
    paymentMethod: selectedPaymentMethod,
    paymentStatus,
    timestamp: timestamp || new Date().toISOString(),
    userId,
    cashierId,
    items: txItems,
    itemCount: txItems.length
  }
  
  // Add split payment details if needed
  if (selectedPaymentMethod === 'split') {
    transaction.splitPayment = generateSplitPayment(total)
  }
  
  // Add shift ID if provided
  if (shiftId) {
    transaction.shiftId = shiftId
  }
  
  return transaction
}

/**
 * Generate multiple transactions for a cashier shift
 * @param {Object} options - Shift options
 * @returns {Array} Array of transactions
 */
export function generateShiftTransactions(options = {}) {
  const {
    userId = 'cashier1',
    cashierId = 'cashier1',
    shiftId = `shift-${Date.now()}`,
    transactionCount = 10,
    startTime = new Date(),
    durationHours = 8
  } = options
  
  const transactions = []
  const endTime = new Date(startTime.getTime() + (durationHours * 60 * 60 * 1000))
  
  for (let i = 0; i < transactionCount; i++) {
    const timestamp = generateTimestamp(startTime, endTime)
    
    transactions.push(generateTransaction({
      userId,
      cashierId,
      shiftId,
      timestamp
    }))
  }
  
  return transactions
}

/**
 * Generate a full business day of transactions with multiple cashiers
 * @param {Object} options - Business day options
 * @returns {Object} Object with shifts and transactions
 */
export function generateBusinessDay(options = {}) {
  const {
    date = new Date(),
    cashiers = [
      { id: 'cashier1', name: 'Jane Doe', startHour: 7, endHour: 15 },
      { id: 'cashier2', name: 'John Smith', startHour: 15, endHour: 23 }
    ],
    transactionsPerShift = 15
  } = options
  
  const allTransactions = []
  const shifts = []
  
  cashiers.forEach(cashier => {
    const shiftId = `shift-${cashier.id}-${date.toISOString().split('T')[0]}`
    const startTime = new Date(date)
    startTime.setHours(cashier.startHour, 0, 0, 0)
    const durationHours = cashier.endHour - cashier.startHour
    
    const shiftTransactions = generateShiftTransactions({
      userId: cashier.id,
      cashierId: cashier.id,
      shiftId,
      transactionCount: transactionsPerShift,
      startTime,
      durationHours
    })
    
    allTransactions.push(...shiftTransactions)
    
    shifts.push({
      id: shiftId,
      userId: cashier.id,
      cashierName: cashier.name,
      sessionStartTime: startTime.toISOString(),
      sessionEndTime: new Date(startTime.getTime() + (durationHours * 60 * 60 * 1000)).toISOString(),
      transactionIds: shiftTransactions.map(t => t.id)
    })
  })
  
  return {
    date: date.toISOString().split('T')[0],
    shifts,
    transactions: allTransactions
  }
}

/**
 * Generate test scenario with specific payment method distribution
 * @param {Object} options - Scenario options
 * @returns {Array} Array of transactions
 */
export function generateScenarioTransactions(options = {}) {
  const {
    totalTransactions = 20,
    cashPercentage = 40,
    mpesaPercentage = 30,
    splitPercentage = 25,
    creditPercentage = 5,
    userId = 'cashier1'
  } = options
  
  const transactions = []
  const counts = {
    cash: Math.round(totalTransactions * (cashPercentage / 100)),
    mpesa: Math.round(totalTransactions * (mpesaPercentage / 100)),
    split: Math.round(totalTransactions * (splitPercentage / 100)),
    credit: Math.round(totalTransactions * (creditPercentage / 100))
  }
  
  // Ensure we have exactly totalTransactions
  const diff = totalTransactions - (counts.cash + counts.mpesa + counts.split + counts.credit)
  if (diff > 0) counts.cash += diff
  else if (diff < 0) counts.cash += diff
  
  // Generate cash transactions
  for (let i = 0; i < counts.cash; i++) {
    transactions.push(generateTransaction({ userId, paymentMethod: 'cash' }))
  }
  
  // Generate mpesa transactions
  for (let i = 0; i < counts.mpesa; i++) {
    transactions.push(generateTransaction({ userId, paymentMethod: 'mpesa' }))
  }
  
  // Generate split transactions
  for (let i = 0; i < counts.split; i++) {
    transactions.push(generateTransaction({ userId, paymentMethod: 'split' }))
  }
  
  // Generate credit transactions
  for (let i = 0; i < counts.credit; i++) {
    transactions.push(generateTransaction({ userId, paymentMethod: 'credit' }))
  }
  
  return transactions
}

/**
 * Generate test transactions with cancelled/pending cancellation
 * @param {number} count - Number of transactions
 * @returns {Array} Transactions with various statuses
 */
export function generateTransactionsWithCancellations(count = 20) {
  const transactions = []
  
  for (let i = 0; i < count; i++) {
    let status = 'completed'
    
    // 10% cancelled, 5% pending cancellation
    const rand = Math.random()
    if (rand < 0.1) status = 'cancelled'
    else if (rand < 0.15) status = 'pending_cancellation'
    
    transactions.push(generateTransaction({ paymentStatus: status }))
  }
  
  return transactions
}

/**
 * Export as JSON for import into system
 * @param {Array} transactions - Transactions to export
 * @returns {string} JSON string
 */
export function exportTransactionsJSON(transactions) {
  return JSON.stringify(transactions, null, 2)
}

/**
 * Browser console helper - generates and logs test data
 */
export function generateTestDataForConsole() {
  console.log('=== Generating Test Data ===\n')
  
  // Generate a business day
  const businessDay = generateBusinessDay({
    transactionsPerShift: 10
  })
  
  console.log('Business Day Summary:')
  console.log('- Date:', businessDay.date)
  console.log('- Shifts:', businessDay.shifts.length)
  console.log('- Total Transactions:', businessDay.transactions.length)
  console.log('\n')
  
  // Calculate totals using our functions
  const { calculatePaymentMethodTotals } = require('./transactionCalculations')
  const totals = calculatePaymentMethodTotals(businessDay.transactions, false)
  
  console.log('Payment Method Breakdown:')
  console.log('- Cash Total: KES', totals.cashTotal.toLocaleString())
  console.log('- M-Pesa Total: KES', totals.mpesaTotal.toLocaleString())
  console.log('- Credit Total: KES', totals.creditTotal.toLocaleString())
  console.log('- Split Transactions:', totals.splitCount)
  console.log('- Grand Total: KES', totals.total.toLocaleString())
  console.log('\n')
  
  console.log('Shifts:')
  businessDay.shifts.forEach((shift, index) => {
    console.log(`\nShift ${index + 1}: ${shift.cashierName}`)
    console.log('- Start:', new Date(shift.sessionStartTime).toLocaleTimeString())
    console.log('- End:', new Date(shift.sessionEndTime).toLocaleTimeString())
    console.log('- Transactions:', shift.transactionIds.length)
  })
  
  console.log('\n=== Copy JSON Below ===\n')
  console.log(exportTransactionsJSON(businessDay.transactions))
  
  return businessDay
}

// Default export
export default {
  generateTransactionId,
  generateTimestamp,
  generateTransactionItems,
  calculateItemsTotal,
  generateSplitPayment,
  generateTransaction,
  generateShiftTransactions,
  generateBusinessDay,
  generateScenarioTransactions,
  generateTransactionsWithCancellations,
  exportTransactionsJSON,
  generateTestDataForConsole,
  PRODUCT_CATALOG
}
