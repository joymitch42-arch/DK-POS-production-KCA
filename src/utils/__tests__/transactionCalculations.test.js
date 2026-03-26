/**
 * Unit Tests for Transaction Calculations Utility
 * 
 * Tests the centralized calculation functions to ensure consistency
 * across all dashboards and reports.
 */

import {
  filterCompletedTransactions,
  calculateCashTotal,
  calculateMPesaTotal,
  calculateCreditTotal,
  calculateTotalSales,
  calculatePaymentMethodTotals,
  calculateTransactionMetrics,
  filterByPaymentMethod,
  filterByDateRange,
  filterByUser,
  filterByShift,
  calculateShiftMetrics,
  groupTransactionsBy,
  calculateGroupMetrics,
  calculateDailySales
} from '../transactionCalculations'

// UUID constants for test fixtures — filterCompletedTransactions requires valid UUIDs
const TEST_IDS = {
  tx1:      'aaaaaaaa-0000-0000-0000-000000000001',
  tx2:      'aaaaaaaa-0000-0000-0000-000000000002',
  tx3:      'aaaaaaaa-0000-0000-0000-000000000003',
  tx4:      'aaaaaaaa-0000-0000-0000-000000000004',
  tx5:      'aaaaaaaa-0000-0000-0000-000000000005',
  tx6:      'aaaaaaaa-0000-0000-0000-000000000006',
  tx7:      'aaaaaaaa-0000-0000-0000-000000000007',
  txSplit:  'aaaaaaaa-0000-0000-0000-000000000010',
  badSplit: 'aaaaaaaa-0000-0000-0000-000000000011',
  txTest:   'aaaaaaaa-0000-0000-0000-000000000012',
  txUnknown:'aaaaaaaa-0000-0000-0000-000000000013',
}

// Test Data
const mockTransactions = [
  // Cash transaction
  {
    id: TEST_IDS.tx1,
    total: 500,
    amount: 500,
    paymentMethod: 'cash',
    paymentStatus: 'completed',
    timestamp: '2026-03-01T10:00:00Z',
    userId: 'user1',
    items: [{ name: 'Product A', quantity: 2, price: 250 }]
  },
  // M-Pesa transaction
  {
    id: TEST_IDS.tx2,
    total: 800,
    amount: 800,
    paymentMethod: 'mpesa',
    paymentStatus: 'completed',
    timestamp: '2026-03-01T11:00:00Z',
    userId: 'user1',
    items: [{ name: 'Product B', quantity: 1, price: 800 }]
  },
  // Split payment transaction - CRITICAL TEST CASE
  {
    id: TEST_IDS.tx3,
    total: 1000,
    amount: 1000,
    paymentMethod: 'split',
    paymentStatus: 'completed',
    splitPayment: {
      cashAmount: 600,
      mpesaAmount: 400
    },
    timestamp: '2026-03-01T12:00:00Z',
    userId: 'user2',
    items: [{ name: 'Product C', quantity: 1, price: 1000 }]
  },
  // Credit transaction
  {
    id: TEST_IDS.tx4,
    total: 300,
    amount: 300,
    paymentMethod: 'credit',
    paymentStatus: 'completed',
    timestamp: '2026-03-01T13:00:00Z',
    userId: 'user2',
    items: [{ name: 'Product D', quantity: 3, price: 100 }]
  },
  // Cancelled transaction - should be excluded
  {
    id: TEST_IDS.tx5,
    total: 2000,
    amount: 2000,
    paymentMethod: 'cash',
    paymentStatus: 'cancelled',
    timestamp: '2026-03-01T14:00:00Z',
    userId: 'user1',
    items: [{ name: 'Product E', quantity: 1, price: 2000 }]
  },
  // Pending cancellation - should be excluded
  {
    id: TEST_IDS.tx6,
    total: 1500,
    amount: 1500,
    paymentMethod: 'mpesa',
    paymentStatus: 'pending_cancellation',
    timestamp: '2026-03-01T15:00:00Z',
    userId: 'user2',
    items: [{ name: 'Product F', quantity: 1, price: 1500 }]
  },
  // Transaction without status (legacy) - should be included
  {
    id: TEST_IDS.tx7,
    total: 200,
    amount: 200,
    paymentMethod: 'cash',
    timestamp: '2026-03-01T16:00:00Z',
    userId: 'user1',
    items: [{ name: 'Product G', quantity: 2, price: 100 }]
  }
]

describe('Transaction Calculations - Filter Functions', () => {
  test('filterCompletedTransactions should exclude cancelled and pending_cancellation', () => {
    const completed = filterCompletedTransactions(mockTransactions)
    
    expect(completed.length).toBe(5)
    expect(completed.find(t => t.id === TEST_IDS.tx5)).toBeUndefined() // cancelled
    expect(completed.find(t => t.id === TEST_IDS.tx6)).toBeUndefined() // pending_cancellation
    expect(completed.find(t => t.id === TEST_IDS.tx7)).toBeDefined() // no status (legacy)
  })

  test('filterCompletedTransactions should handle empty array', () => {
    const completed = filterCompletedTransactions([])
    expect(completed).toEqual([])
  })

  test('filterCompletedTransactions should handle null/undefined', () => {
    expect(filterCompletedTransactions(null)).toEqual([])
    expect(filterCompletedTransactions(undefined)).toEqual([])
  })
})

describe('Transaction Calculations - Cash Totals', () => {
  test('calculateCashTotal should sum pure cash transactions', () => {
    const cashTx = mockTransactions.filter(t => t.paymentMethod === 'cash' && t.paymentStatus === 'completed')
    const total = calculateCashTotal(cashTx)
    
    expect(total).toBe(500) // Only tx1
  })

  test('calculateCashTotal should include cash portion of split payments', () => {
    const total = calculateCashTotal(mockTransactions)
    
    // tx1 (500) + tx3 split cash (600) + tx7 (200) = 1300
    expect(total).toBe(1300)
  })

  test('calculateCashTotal should exclude cancelled transactions by default', () => {
    const total = calculateCashTotal(mockTransactions, false)
    
    // Should NOT include tx5 (cancelled, 2000)
    expect(total).toBe(1300)
  })

  test('calculateCashTotal should include cancelled if specified', () => {
    const total = calculateCashTotal(mockTransactions, true)
    
    // Should include tx5 (cancelled, 2000): 1300 + 2000 = 3300
    expect(total).toBe(3300)
  })

  test('calculateCashTotal should handle empty array', () => {
    expect(calculateCashTotal([])).toBe(0)
  })
})

describe('Transaction Calculations - M-Pesa Totals', () => {
  test('calculateMPesaTotal should sum mpesa and split mpesa portions', () => {
    const total = calculateMPesaTotal(mockTransactions)
    
    // tx2 (800) + tx3 split mpesa (400) = 1200, tx6 is cancelled
    expect(total).toBe(1200)
  })

  test('calculateMPesaTotal should include mpesa portion of split payments', () => {
    const total = calculateMPesaTotal(mockTransactions)
    
    // tx2 (800) + tx3 split mpesa (400) = 1200
    expect(total).toBe(1200)
  })

  test('calculateMPesaTotal should exclude cancelled transactions', () => {
    const total = calculateMPesaTotal(mockTransactions, false)
    
    // Should NOT include tx6 (pending_cancellation, 1500)
    expect(total).toBe(1200)
  })
})

describe('Transaction Calculations - Credit Totals', () => {
  test('calculateCreditTotal should sum credit transactions', () => {
    const total = calculateCreditTotal(mockTransactions)
    
    expect(total).toBe(300) // tx4
  })
})

describe('Transaction Calculations - Total Sales', () => {
  test('calculateTotalSales should sum all completed transactions', () => {
    const total = calculateTotalSales(mockTransactions)
    
    // tx1 (500) + tx2 (800) + tx3 (1000) + tx4 (300) + tx7 (200) = 2800
    expect(total).toBe(2800)
  })

  test('calculateTotalSales should exclude cancelled transactions', () => {
    const total = calculateTotalSales(mockTransactions, false)
    
    // Should NOT include tx5 (2000) and tx6 (1500)
    expect(total).toBe(2800)
  })
})

describe('Transaction Calculations - Payment Method Breakdown (CRITICAL)', () => {
  test('calculatePaymentMethodTotals should correctly break down all payment methods', () => {
    const totals = calculatePaymentMethodTotals(mockTransactions, false)
    
    // CRITICAL TEST: Verify split payment breakdown
    expect(totals.cashTotal).toBe(1300)      // 500 + 600 (split) + 200
    expect(totals.mpesaTotal).toBe(1200)     // 800 + 400 (split)
    expect(totals.creditTotal).toBe(300)     // 300
    expect(totals.splitTotal).toBe(1000)     // For reference
    expect(totals.splitCount).toBe(1)        // 1 split transaction
    expect(totals.total).toBe(2800)          // All completed sales
  })

  test('calculatePaymentMethodTotals should handle empty array', () => {
    const totals = calculatePaymentMethodTotals([])
    
    expect(totals.cashTotal).toBe(0)
    expect(totals.mpesaTotal).toBe(0)
    expect(totals.creditTotal).toBe(0)
    expect(totals.splitTotal).toBe(0)
    expect(totals.total).toBe(0)
    expect(totals.splitCount).toBe(0)
  })

  test('calculatePaymentMethodTotals split payment verification', () => {
    // Create isolated split payment test
    const splitOnly = [{
      id: TEST_IDS.txSplit,
      total: 1000,
      paymentMethod: 'split',
      paymentStatus: 'completed',
      splitPayment: {
        cashAmount: 600,
        mpesaAmount: 400
      }
    }]
    
    const totals = calculatePaymentMethodTotals(splitOnly)
    
    expect(totals.cashTotal).toBe(600)
    expect(totals.mpesaTotal).toBe(400)
    expect(totals.total).toBe(1000)
    expect(totals.splitCount).toBe(1)
  })
})

describe('Transaction Calculations - Comprehensive Metrics', () => {
  test('calculateTransactionMetrics should provide all metrics', () => {
    const metrics = calculateTransactionMetrics(mockTransactions, false)
    
    expect(metrics.totalSales).toBe(2800)
    expect(metrics.cashTotal).toBe(1300)
    expect(metrics.mpesaTotal).toBe(1200)
    expect(metrics.creditTotal).toBe(300)
    expect(metrics.transactionCount).toBe(5)
    expect(metrics.averageTransaction).toBe(560) // 2800 / 5
    expect(metrics.completedCount).toBe(5)
    expect(metrics.cancelledCount).toBe(1)
    expect(metrics.pendingCancellationCount).toBe(1)
  })

  test('calculateTransactionMetrics with includeIncomplete', () => {
    const metrics = calculateTransactionMetrics(mockTransactions, true)
    
    // Should include all 7 transactions
    expect(metrics.transactionCount).toBe(7)
    expect(metrics.totalSales).toBe(6300) // Includes cancelled
  })
})

describe('Transaction Calculations - Filter by Payment Method', () => {
  test('filterByPaymentMethod should filter cash transactions', () => {
    const cashTx = filterByPaymentMethod(mockTransactions, 'cash')
    
    expect(cashTx.length).toBe(3) // tx1, tx5, tx7
    expect(cashTx.every(t => t.paymentMethod === 'cash')).toBe(true)
  })

  test('filterByPaymentMethod with "all" should return all', () => {
    const allTx = filterByPaymentMethod(mockTransactions, 'all')
    
    expect(allTx.length).toBe(mockTransactions.length)
  })
})

describe('Transaction Calculations - Filter by Date Range', () => {
  test('filterByDateRange should filter by start date', () => {
    const startDate = new Date('2026-03-01T12:00:00Z')
    const endDate = new Date('2026-03-01T23:59:59Z')
    const filtered = filterByDateRange(mockTransactions, startDate, endDate)
    
    // tx3, tx4, tx5, tx6, tx7 (5 transactions after 12:00)
    expect(filtered.length).toBe(5)
  })

  test('filterByDateRange should filter by start and end date', () => {
    const startDate = new Date('2026-03-01T11:00:00Z')
    const endDate = new Date('2026-03-01T13:00:00Z')
    const filtered = filterByDateRange(mockTransactions, startDate, endDate)
    
    // tx2, tx3, tx4 (3 transactions between 11:00 and 13:00)
    expect(filtered.length).toBe(3)
  })
})

describe('Transaction Calculations - Filter by User', () => {
  test('filterByUser should filter by userId', () => {
    const user1Tx = filterByUser(mockTransactions, 'user1')
    
    expect(user1Tx.length).toBe(4) // tx1, tx2, tx5, tx7
    expect(user1Tx.every(t => t.userId === 'user1')).toBe(true)
  })

  test('filterByUser should handle cashierId', () => {
    const txWithCashierId = [{
      ...mockTransactions[0],
      cashierId: 'cashier1',
      userId: 'user999'
    }]
    
    const filtered = filterByUser(txWithCashierId, 'cashier1')
    
    expect(filtered.length).toBe(1)
  })
})

describe('Transaction Calculations - Filter by Shift', () => {
  const mockShift = {
    id: 'shift1',
    userId: 'user1',
    sessionStartTime: '2026-03-01T10:00:00Z',
    sessionEndTime: '2026-03-01T14:00:00Z',
    transactionIds: [TEST_IDS.tx1, TEST_IDS.tx2]
  }

  test('filterByShift should filter by shiftId on transaction', () => {
    const txWithShiftId = mockTransactions.map(t => ({
      ...t,
      shiftId: t.id === TEST_IDS.tx1 || t.id === TEST_IDS.tx2 ? 'shift1' : null
    }))
    
    const filtered = filterByShift(txWithShiftId, mockShift)
    
    expect(filtered.length).toBeGreaterThanOrEqual(2)
  })

  test('filterByShift should filter by transactionIds array', () => {
    const filtered = filterByShift(mockTransactions, mockShift)
    
    // Should include tx1 and tx2 from transactionIds array
    expect(filtered.some(t => t.id === TEST_IDS.tx1)).toBe(true)
    expect(filtered.some(t => t.id === TEST_IDS.tx2)).toBe(true)
  })

  test('filterByShift should fallback to timestamp + cashier match', () => {
    const shiftNoIds = {
      ...mockShift,
      transactionIds: []
    }
    
    const filtered = filterByShift(mockTransactions, shiftNoIds)
    
    // Should include tx1, tx2, tx5 (user1, within time range)
    expect(filtered.length).toBeGreaterThanOrEqual(2)
  })
})

describe('Transaction Calculations - Shift Metrics', () => {
  test('calculateShiftMetrics should calculate all shift metrics', () => {
    const mockShift = {
      id: 'shift1',
      userId: 'user1',
      cashierName: 'John Doe',
      sessionStartTime: '2026-03-01T10:00:00Z',
      sessionEndTime: '2026-03-01T14:00:00Z',
      transactionIds: [TEST_IDS.tx1, TEST_IDS.tx2]
    }
    
    const metrics = calculateShiftMetrics(mockTransactions, mockShift)
    
    expect(metrics.shiftId).toBe('shift1')
    expect(metrics.cashierName).toBe('John Doe')
    expect(metrics.totalSales).toBeGreaterThan(0)
    expect(metrics.cashTotal).toBeGreaterThanOrEqual(0)
    expect(metrics.mpesaTotal).toBeGreaterThanOrEqual(0)
    expect(metrics.transactionCount).toBeGreaterThanOrEqual(2)
  })
})

describe('Transaction Calculations - Group By', () => {
  test('groupTransactionsBy should group by userId', () => {
    const grouped = groupTransactionsBy(mockTransactions, 'userId')
    
    expect(Object.keys(grouped).length).toBe(2) // user1, user2
    expect(grouped['user1'].length).toBe(4)
    expect(grouped['user2'].length).toBe(3)
  })

  test('groupTransactionsBy should group by custom function', () => {
    const grouped = groupTransactionsBy(mockTransactions, (t) => t.paymentMethod)
    
    expect(Object.keys(grouped).length).toBe(4) // cash, mpesa, split, credit
    expect(grouped['cash'].length).toBe(3)
    expect(grouped['mpesa'].length).toBe(2)
    expect(grouped['split'].length).toBe(1)
    expect(grouped['credit'].length).toBe(1)
  })
})

describe('Transaction Calculations - Group Metrics', () => {
  test('calculateGroupMetrics should calculate metrics for each group', () => {
    const grouped = groupTransactionsBy(mockTransactions, 'userId')
    const groupMetrics = calculateGroupMetrics(grouped, false)
    
    expect(groupMetrics['user1']).toBeDefined()
    expect(groupMetrics['user2']).toBeDefined()
    expect(groupMetrics['user1'].totalSales).toBeGreaterThan(0)
    expect(groupMetrics['user2'].totalSales).toBeGreaterThan(0)
  })
})

describe('Transaction Calculations - Daily Sales', () => {
  test('calculateDailySales should return daily breakdown', () => {
    const dailySales = calculateDailySales(mockTransactions, 7)
    
    expect(dailySales.length).toBe(7)
    expect(dailySales[0]).toHaveProperty('date')
    expect(dailySales[0]).toHaveProperty('dayName')
    expect(dailySales[0]).toHaveProperty('sales')
    expect(dailySales[0]).toHaveProperty('cashSales')
    expect(dailySales[0]).toHaveProperty('mpesaSales')
    expect(dailySales[0]).toHaveProperty('transactionCount')
  })
})

describe('Transaction Calculations - Consistency Tests (CRITICAL)', () => {
  test('Cash + MPesa should equal Total (excluding credit)', () => {
    const totals = calculatePaymentMethodTotals(mockTransactions, false)
    
    const cashPlusMpesa = totals.cashTotal + totals.mpesaTotal
    const totalMinusCredit = totals.total - totals.creditTotal
    
    expect(cashPlusMpesa).toBe(totalMinusCredit)
  })

  test('Split payment should not be double-counted', () => {
    const splitOnly = [{
      id: TEST_IDS.txSplit,
      total: 1000,
      paymentMethod: 'split',
      paymentStatus: 'completed',
      splitPayment: { cashAmount: 600, mpesaAmount: 400 }
    }]
    
    const totals = calculatePaymentMethodTotals(splitOnly)
    
    // Cash + MPesa should equal total
    expect(totals.cashTotal + totals.mpesaTotal).toBe(totals.total)
    
    // Split total is for reference only
    expect(totals.splitTotal).toBe(1000)
  })

  test('Same transactions should yield same results across different functions', () => {
    const testTransactions = mockTransactions.filter(t => 
      t.paymentStatus !== 'cancelled' && t.paymentStatus !== 'pending_cancellation'
    )
    
    const totalFromSum = calculateTotalSales(testTransactions)
    const totalFromBreakdown = calculatePaymentMethodTotals(testTransactions).total
    const totalFromMetrics = calculateTransactionMetrics(testTransactions).totalSales
    
    expect(totalFromSum).toBe(totalFromBreakdown)
    expect(totalFromSum).toBe(totalFromMetrics)
    expect(totalFromBreakdown).toBe(totalFromMetrics)
  })
})

describe('Transaction Calculations - Edge Cases', () => {
  test('should handle missing splitPayment object', () => {
    const txMissingSplit = [{
      id: TEST_IDS.badSplit,
      total: 1000,
      paymentMethod: 'split',
      paymentStatus: 'completed'
      // Missing splitPayment object
    }]
    
    const totals = calculatePaymentMethodTotals(txMissingSplit)
    
    expect(totals.cashTotal).toBe(0)
    expect(totals.mpesaTotal).toBe(0)
    expect(totals.total).toBe(0)
  })

  test('should handle transactions with total but no amount', () => {
    const tx = [{
      id: TEST_IDS.txTest,
      total: 500,
      paymentMethod: 'cash',
      paymentStatus: 'completed'
      // No amount property
    }]
    
    const total = calculateTotalSales(tx)
    expect(total).toBe(500)
  })

  test('should handle transactions with amount but no total', () => {
    const tx = [{
      id: TEST_IDS.txTest,
      amount: 500,
      paymentMethod: 'cash',
      paymentStatus: 'completed'
      // No total property
    }]
    
    const total = calculateTotalSales(tx)
    expect(total).toBe(500)
  })

  test('should handle unknown payment method', () => {
    const tx = [{
      id: TEST_IDS.txUnknown,
      total: 500,
      paymentMethod: 'unknown-method',
      paymentStatus: 'completed'
    }]
    
    const totals = calculatePaymentMethodTotals(tx)
    
    // Unknown methods default to cash for safety
    expect(totals.cashTotal).toBe(500)
  })
})
