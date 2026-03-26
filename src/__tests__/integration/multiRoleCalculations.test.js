/**
 * Multi-Role Integration Tests
 * 
 * These tests simulate real-world scenarios where:
 * - Cashier creates transactions
 * - Manager views inventory and sales analytics
 * - Admin views dashboards, reports, and accountability
 * 
 * Purpose: Ensure all roles see consistent calculation results
 */

import { calculatePaymentMethodTotals, calculateTransactionMetrics, filterByUser } from '../../utils/transactionCalculations'

// UUID constants — filterCompletedTransactions requires valid UUIDs
const T = {
  tx1: 'bbbbbbbb-0000-0000-0000-000000000001',
  tx2: 'bbbbbbbb-0000-0000-0000-000000000002',
  tx3: 'bbbbbbbb-0000-0000-0000-000000000003',
  tx4: 'bbbbbbbb-0000-0000-0000-000000000004',
  tx5: 'bbbbbbbb-0000-0000-0000-000000000005',
  tx6: 'bbbbbbbb-0000-0000-0000-000000000006',
  tx7: 'bbbbbbbb-0000-0000-0000-000000000007',
}

describe('Multi-Role Calculation Consistency', () => {
  // Simulated real-world transaction data
  let cashierTransactions
  let allUsers
  
  beforeEach(() => {
    // Setup: Simulate a business day with multiple cashiers
    allUsers = [
      { id: 'cashier1', name: 'Jane Doe', role: 'cashier', adminId: 'admin1' },
      { id: 'cashier2', name: 'John Smith', role: 'cashier', adminId: 'admin1' },
      { id: 'manager1', name: 'Mary Johnson', role: 'manager', adminId: 'admin1' },
      { id: 'admin1', name: 'Admin User', role: 'admin' }
    ]
    
    cashierTransactions = [
      // Cashier 1 - Morning Shift
      {
        id: T.tx1,
        total: 500,
        paymentMethod: 'cash',
        paymentStatus: 'completed',
        timestamp: '2026-03-01T07:30:00Z',
        userId: 'cashier1',
        cashierId: 'cashier1',
        items: [{ name: 'Beer', quantity: 10, price: 50 }],
        shiftId: 'shift1'
      },
      {
        id: T.tx2,
        total: 1200,
        paymentMethod: 'mpesa',
        paymentStatus: 'completed',
        timestamp: '2026-03-01T08:15:00Z',
        userId: 'cashier1',
        cashierId: 'cashier1',
        items: [{ name: 'Whiskey', quantity: 2, price: 600 }],
        shiftId: 'shift1'
      },
      {
        id: T.tx3,
        total: 2000,
        paymentMethod: 'split',
        paymentStatus: 'completed',
        splitPayment: {
          cashAmount: 1200,
          mpesaAmount: 800
        },
        timestamp: '2026-03-01T09:00:00Z',
        userId: 'cashier1',
        cashierId: 'cashier1',
        items: [{ name: 'Mixed Drinks', quantity: 1, price: 2000 }],
        shiftId: 'shift1'
      },
      
      // Cashier 2 - Afternoon Shift
      {
        id: T.tx4,
        total: 800,
        paymentMethod: 'cash',
        paymentStatus: 'completed',
        timestamp: '2026-03-01T14:00:00Z',
        userId: 'cashier2',
        cashierId: 'cashier2',
        items: [{ name: 'Soda', quantity: 20, price: 40 }],
        shiftId: 'shift2'
      },
      {
        id: T.tx5,
        total: 1500,
        paymentMethod: 'split',
        paymentStatus: 'completed',
        splitPayment: {
          cashAmount: 900,
          mpesaAmount: 600
        },
        timestamp: '2026-03-01T15:30:00Z',
        userId: 'cashier2',
        cashierId: 'cashier2',
        items: [{ name: 'Wine', quantity: 3, price: 500 }],
        shiftId: 'shift2'
      },
      {
        id: T.tx6,
        total: 300,
        paymentMethod: 'credit',
        paymentStatus: 'completed',
        timestamp: '2026-03-01T16:00:00Z',
        userId: 'cashier2',
        cashierId: 'cashier2',
        items: [{ name: 'Snacks', quantity: 6, price: 50 }],
        shiftId: 'shift2'
      },
      
      // Late transaction - cancelled
      {
        id: T.tx7,
        total: 5000,
        paymentMethod: 'cash',
        paymentStatus: 'cancelled',
        timestamp: '2026-03-01T17:00:00Z',
        userId: 'cashier2',
        cashierId: 'cashier2',
        items: [{ name: 'Error Transaction', quantity: 1, price: 5000 }],
        shiftId: 'shift2'
      }
    ]
  })

  describe('Cashier Dashboard View', () => {
    test('Cashier 1 should see only their own transactions', () => {
      const cashier1Transactions = filterByUser(cashierTransactions, 'cashier1')
      
      expect(cashier1Transactions.length).toBe(3)
      expect(cashier1Transactions.every(t => t.userId === 'cashier1')).toBe(true)
    })

    test('Cashier 1 shift totals should be accurate', () => {
      const cashier1Transactions = filterByUser(cashierTransactions, 'cashier1')
      const metrics = calculateTransactionMetrics(cashier1Transactions, false)
      
      // Expected: tx1 (500) + tx2 (1200) + tx3 (2000) = 3700
      expect(metrics.totalSales).toBe(3700)
      
      // Cash: tx1 (500) + tx3 split (1200) = 1700
      expect(metrics.cashTotal).toBe(1700)
      
      // MPesa: tx2 (1200) + tx3 split (800) = 2000
      expect(metrics.mpesaTotal).toBe(2000)
      
      // Verify cash + mpesa = total
      expect(metrics.cashTotal + metrics.mpesaTotal).toBe(metrics.totalSales)
    })

    test('Cashier 2 shift totals should be accurate', () => {
      const cashier2Transactions = filterByUser(cashierTransactions, 'cashier2')
      const metrics = calculateTransactionMetrics(cashier2Transactions, false)
      
      // Expected: tx4 (800) + tx5 (1500) + tx6 (300) = 2600 (excluding cancelled tx7)
      expect(metrics.totalSales).toBe(2600)
      
      // Cash: tx4 (800) + tx5 split (900) = 1700
      expect(metrics.cashTotal).toBe(1700)
      
      // MPesa: tx5 split (600) = 600
      expect(metrics.mpesaTotal).toBe(600)
      
      // Credit: tx6 (300) = 300
      expect(metrics.creditTotal).toBe(300)
      
      // Should NOT include cancelled transaction
      expect(metrics.cancelledCount).toBe(1)
    })
  })

  describe('Manager Dashboard View', () => {
    test('Manager should see all transactions (all cashiers)', () => {
      const metrics = calculateTransactionMetrics(cashierTransactions, false)
      
      // Total from all cashiers (excluding cancelled)
      // 3700 (cashier1) + 2600 (cashier2) = 6300
      expect(metrics.totalSales).toBe(6300)
      expect(metrics.transactionCount).toBe(6)
    })

    test('Manager should see accurate payment method breakdown', () => {
      const totals = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // Cash: cashier1 (1700) + cashier2 (1700) = 3400
      expect(totals.cashTotal).toBe(3400)
      
      // MPesa: cashier1 (2000) + cashier2 (600) = 2600
      expect(totals.mpesaTotal).toBe(2600)
      
      // Credit: cashier2 (300) = 300
      expect(totals.creditTotal).toBe(300)
      
      // Total
      expect(totals.total).toBe(6300)
      
      // Split transactions count
      expect(totals.splitCount).toBe(2) // tx3 and tx5
    })
  })

  describe('Admin Dashboard View', () => {
    test('Admin should see same totals as Manager', () => {
      // Admin and Manager should see identical numbers for same data
      const adminMetrics = calculateTransactionMetrics(cashierTransactions, false)
      const managerMetrics = calculateTransactionMetrics(cashierTransactions, false)
      
      expect(adminMetrics.totalSales).toBe(managerMetrics.totalSales)
      expect(adminMetrics.cashTotal).toBe(managerMetrics.cashTotal)
      expect(adminMetrics.mpesaTotal).toBe(managerMetrics.mpesaTotal)
      expect(adminMetrics.creditTotal).toBe(managerMetrics.creditTotal)
    })

    test('Admin accountability breakdown by cashier', () => {
      // Group by cashier and calculate totals
      const cashier1Tx = filterByUser(cashierTransactions, 'cashier1')
      const cashier2Tx = filterByUser(cashierTransactions, 'cashier2')
      
      const cashier1Metrics = calculateTransactionMetrics(cashier1Tx, false)
      const cashier2Metrics = calculateTransactionMetrics(cashier2Tx, false)
      
      // Sum of individual cashiers should equal total
      const totalFromCashiers = cashier1Metrics.totalSales + cashier2Metrics.totalSales
      const overallTotal = calculateTransactionMetrics(cashierTransactions, false).totalSales
      
      expect(totalFromCashiers).toBe(overallTotal)
      expect(totalFromCashiers).toBe(6300)
    })
  })

  describe('Cross-Page Consistency', () => {
    test('Dashboard, Reports, and TransactionHistory should show same totals', () => {
      // Simulate calculations from different pages
      const dashboardTotals = calculatePaymentMethodTotals(cashierTransactions, false)
      const reportsTotals = calculatePaymentMethodTotals(cashierTransactions, false)
      const historyMetrics = calculateTransactionMetrics(cashierTransactions, false)
      
      // All should match
      expect(dashboardTotals.total).toBe(6300)
      expect(reportsTotals.total).toBe(6300)
      expect(historyMetrics.totalSales).toBe(6300)
      
      // Cash totals should match
      expect(dashboardTotals.cashTotal).toBe(reportsTotals.cashTotal)
      expect(reportsTotals.cashTotal).toBe(historyMetrics.cashTotal)
      expect(dashboardTotals.cashTotal).toBe(3400)
      
      // MPesa totals should match
      expect(dashboardTotals.mpesaTotal).toBe(reportsTotals.mpesaTotal)
      expect(reportsTotals.mpesaTotal).toBe(historyMetrics.mpesaTotal)
      expect(dashboardTotals.mpesaTotal).toBe(2600)
    })

    test('Accountability Modal calculations should match Dashboard', () => {
      // Simulate accountability modal for "sales" type
      const salesTotals = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // Simulate accountability modal for "cash" type
      const cashTotals = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // Simulate accountability modal for "mpesa" type
      const mpesaTotals = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // All should use same underlying calculation
      expect(salesTotals.total).toBe(6300)
      expect(cashTotals.cashTotal).toBe(3400)
      expect(mpesaTotals.mpesaTotal).toBe(2600)
    })
  })

  describe('Split Payment Critical Tests', () => {
    test('Split payments should not appear as separate payment method in totals', () => {
      const totals = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // Cash + MPesa should account for all non-credit sales
      const totalNonCredit = totals.total - totals.creditTotal
      const cashPlusMpesa = totals.cashTotal + totals.mpesaTotal
      
      expect(cashPlusMpesa).toBe(totalNonCredit)
    })

    test('Each split payment should be fully attributed', () => {
      // Find split payments
      const splitTx = cashierTransactions.filter(t => t.paymentMethod === 'split')
      
      splitTx.forEach(tx => {
        if (tx.splitPayment) {
          const cashPortion = tx.splitPayment.cashAmount || 0
          const mpesaPortion = tx.splitPayment.mpesaAmount || 0
          
          // Sum of portions should equal total
          expect(cashPortion + mpesaPortion).toBe(tx.total)
        }
      })
    })

    test('Split payment totals should be consistent across all views', () => {
      // Get split transactions
      const splitTransactions = cashierTransactions.filter(t => t.paymentMethod === 'split' && t.paymentStatus === 'completed')
      
      // Calculate expected cash and mpesa from splits
      const expectedCashFromSplits = splitTransactions.reduce((sum, t) => 
        sum + (t.splitPayment?.cashAmount || 0), 0
      )
      const expectedMpesaFromSplits = splitTransactions.reduce((sum, t) => 
        sum + (t.splitPayment?.mpesaAmount || 0), 0
      )
      
      // tx3 (1200 cash + 800 mpesa) + tx5 (900 cash + 600 mpesa)
      expect(expectedCashFromSplits).toBe(2100) // 1200 + 900
      expect(expectedMpesaFromSplits).toBe(1400) // 800 + 600
      
      // Verify these are included in overall totals
      const overallTotals = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // Cash total should include pure cash + split cash
      // Pure cash: tx1 (500) + tx4 (800) = 1300
      // Split cash: 2100
      // Total cash: 3400
      expect(overallTotals.cashTotal).toBe(3400)
      
      // MPesa total should include pure mpesa + split mpesa
      // Pure mpesa: tx2 (1200) = 1200
      // Split mpesa: 1400
      // Total mpesa: 2600
      expect(overallTotals.mpesaTotal).toBe(2600)
    })
  })

  describe('Cancelled Transaction Handling', () => {
    test('Cancelled transactions should not affect totals', () => {
      const totalsWithCancelled = calculatePaymentMethodTotals(cashierTransactions, true)
      const totalsWithoutCancelled = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // With cancelled should include tx7 (5000)
      expect(totalsWithCancelled.total).toBe(11300) // 6300 + 5000
      
      // Without cancelled should exclude tx7
      expect(totalsWithoutCancelled.total).toBe(6300)
      
      // Difference should be the cancelled amount
      expect(totalsWithCancelled.total - totalsWithoutCancelled.total).toBe(5000)
    })

    test('Cancelled count should be tracked', () => {
      const metrics = calculateTransactionMetrics(cashierTransactions, false)
      
      expect(metrics.cancelledCount).toBe(1)
      expect(metrics.completedCount).toBe(6)
    })
  })

  describe('Real-world Scenario: End of Day Reconciliation', () => {
    test('Admin end-of-day total should match sum of cashier totals', () => {
      // Calculate each cashier's totals
      const cashier1Totals = calculateTransactionMetrics(
        filterByUser(cashierTransactions, 'cashier1'), 
        false
      )
      const cashier2Totals = calculateTransactionMetrics(
        filterByUser(cashierTransactions, 'cashier2'), 
        false
      )
      
      // Calculate admin overall total
      const adminTotals = calculateTransactionMetrics(cashierTransactions, false)
      
      // Sum of cashiers should equal admin total
      const sumOfCashiers = cashier1Totals.totalSales + cashier2Totals.totalSales
      expect(sumOfCashiers).toBe(adminTotals.totalSales)
      expect(sumOfCashiers).toBe(6300)
    })

    test('Cash reconciliation should match physical cash', () => {
      const totals = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // Physical cash expected: cash transactions + cash portions of splits
      // Pure cash: 500 + 800 = 1300
      // Split cash: 1200 + 900 = 2100
      // Total expected cash: 3400
      expect(totals.cashTotal).toBe(3400)
    })

    test('MPesa reconciliation should match MPesa statements', () => {
      const totals = calculatePaymentMethodTotals(cashierTransactions, false)
      
      // MPesa expected: mpesa transactions + mpesa portions of splits
      // Pure mpesa: 1200
      // Split mpesa: 800 + 600 = 1400
      // Total expected mpesa: 2600
      expect(totals.mpesaTotal).toBe(2600)
    })
  })
})
