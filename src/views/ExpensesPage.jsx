"use client"

import { useState, useEffect } from "react"
import { toast } from "sonner"
import TopBar from "../components/TopBar"
import AccountabilityModal from "../components/AccountabilityModal"
import { readData, writeData, readSharedData, writeSharedData } from "../utils/storage"
import { getAdminIdForStorage } from "../utils/auth"
import { exportExpensesToCSV } from "../utils/csvExport"
import { getDateRangeStart } from "../utils/businessDay"
import { calculatePaymentMethodTotals, filterCompletedTransactions } from "../utils/transactionCalculations"
import { useBranchContext } from "../contexts/BranchContext"
import { canEditModule, hasPermission, canViewModule, isAdmin as checkIsAdmin, isManager as checkIsManager } from "../utils/branchUtils"
import { BranchBadge, BranchSelector } from "../components/BranchSelector"
import { 
  EXPENSE_CATEGORIES, 
  DEFAULT_SPENDING_LIMIT_PERCENTAGE,
  DEFAULT_ENABLE_SPENDING_ALERTS,
  EXPENSE_DATE_RANGES 
} from '../lib/constants'
import { BUSINESS_INFO } from '../lib/settings'

export default function ExpensesPage({ currentUser }) {
  const { selectedBranchId, branches } = useBranchContext()
  const isAdmin = checkIsAdmin(currentUser)
  const isManager = checkIsManager(currentUser)
  const canViewExpenses = canViewModule(currentUser, 'expenses') || hasPermission(currentUser, 'can_view_expenses')
  const canEditExpenses = canEditModule(currentUser, 'expenses') // Admin or Manager only
  
  // Check if user is authorized to access expenses
  // Cashiers need can_view_expenses permission
  if (currentUser?.role === 'cashier' && !canViewExpenses) {
    return (
      <div className="flex flex-col h-screen bg-background">
        <TopBar title="Expense Tracker" />
        
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-md w-full bg-card rounded-xl shadow-xl border-2 border-border p-8 text-center">
            <div className="w-20 h-20 mx-auto mb-6 bg-destructive/10 rounded-full flex items-center justify-center">
              <svg className="w-10 h-10 text-destructive" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-foreground mb-4">Access Restricted</h2>
            <p className="text-muted-foreground mb-6">
              You do not have permission to access expense tracking. This feature is only available to administrators.
            </p>
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <p className="text-sm text-blue-900 dark:text-blue-200 font-semibold mb-2">💡 Available to You:</p>
              <ul className="text-sm text-blue-700 dark:text-blue-300 text-left space-y-1">
                <li>• <strong>POS System</strong> - Process sales and transactions</li>
                <li>• <strong>Dashboard</strong> - View your sales performance</li>
                <li>• <strong>Customers</strong> - Look up customer information</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    )
  }
  
  const [expenses, setExpenses] = useState([])
  const [settings, setSettings] = useState({
    spendingLimitPercentage: DEFAULT_SPENDING_LIMIT_PERCENTAGE,
    enableSpendingAlerts: DEFAULT_ENABLE_SPENDING_ALERTS,
  })
  const [searchTerm, setSearchTerm] = useState("")
  const [showAddModal, setShowAddModal] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [selectedExpense, setSelectedExpense] = useState(null)
  const [showEditModal, setShowEditModal] = useState(false)
  const [dateRange, setDateRange] = useState('month') // today, week, month, all
  const [showAccountabilityModal, setShowAccountabilityModal] = useState(false)
  const [accountabilityType, setAccountabilityType] = useState(null)

  // Load expenses on mount
  useEffect(() => {
    const loadExpenses = async () => {
      try {
        const userId = currentUser?.id
        if (!userId) return

        const data = await readData(userId)
        setExpenses(data.expenses || [])
        setSettings({
          spendingLimitPercentage: data.settings?.spendingLimitPercentage || 50,
          enableSpendingAlerts: data.settings?.enableSpendingAlerts !== false
        })
      } catch (error) {
        console.error('Error loading expenses:', error)
      }
    }

    loadExpenses()
  }, [currentUser])

  const [metrics, setMetrics] = useState({
    income: 0,
    expenses: 0,
    cashIncome: 0,
    mpesaIncome: 0,
    supplierPayments: 0,
    salaryPayments: 0,
    salesCount: 0,
  })
  const [combinedEntries, setCombinedEntries] = useState([])

  useEffect(() => {
    const loadMetrics = async () => {
      try {
        // Calculate metrics inline to avoid stale closure issues
        const userId = currentUser?.id
        if (!userId) {
          setMetrics({
            income: 0,
            expenses: 0,
            cashIncome: 0,
            mpesaIncome: 0,
            supplierPayments: 0,
            salaryPayments: 0,
            salesCount: 0,
          })
          setCombinedEntries([])
          return
        }

        const adminId = getAdminIdForStorage(currentUser)
        const sharedData = await readSharedData(adminId)
        const transactions = sharedData.transactions || []
        const supplierPayments = sharedData.supplierPayments || []
        const sharedExpenses = sharedData.expenses || []
        const suppliers = sharedData.suppliers || []
        
        // Calculate start date based on dateRange (using business day boundaries)
        let startDate = getDateRangeStart(dateRange)

        // Filter transactions by date and status using centralized utility
        const dateFilteredTransactions = transactions.filter(t => {
          const transactionDate = new Date(t.timestamp || t.businessDayDate || t.business_day_date || t.createdAt || t.created_at)
          const isInDateRange = !Number.isNaN(transactionDate.getTime()) && transactionDate >= startDate
          const matchesBranch = !selectedBranchId || t.branchId === selectedBranchId || t.branch_id === selectedBranchId
          return isInDateRange && matchesBranch
        })
        const completedTransactions = filterCompletedTransactions(dateFilteredTransactions)
        
        // Calculate income from sales using centralized calculations (handles split payments correctly)
        const salesTotals = calculatePaymentMethodTotals(completedTransactions, false)
        const salesIncome = salesTotals.total
        const salesCashIncome = salesTotals.cashTotal // Includes cash portion of split payments
        const salesMpesaIncome = salesTotals.mpesaTotal // Includes mpesa portion of split payments
        const salesCount = completedTransactions.length

        // Add loan repayments to income (money received from customers, exclude soft-deleted)
        const loanRepayments = expenses
          .filter(e => {
            if (e.deletedAt) return false
            if (e.type !== 'income') return false
            const entryDate = new Date(e.date || e.expenseDate || e.expense_date || e.createdAt || e.created_at)
            if (Number.isNaN(entryDate.getTime()) || entryDate < startDate) return false
            return !selectedBranchId || e.branchId === selectedBranchId || e.branch_id === selectedBranchId
          })
          .reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)
        
        // Break down loan repayments by payment method (exclude soft-deleted)
        const loanCashIncome = expenses
          .filter(e => {
            if (e.deletedAt) return false
            if (e.type !== 'income') return false
            if (!(e.paymentMethod === 'Cash' || e.paymentMethod === 'cash')) return false
            const entryDate = new Date(e.date || e.expenseDate || e.expense_date || e.createdAt || e.created_at)
            if (Number.isNaN(entryDate.getTime()) || entryDate < startDate) return false
            return !selectedBranchId || e.branchId === selectedBranchId || e.branch_id === selectedBranchId
          })
          .reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)
        
        const loanMpesaIncome = expenses
          .filter(e => {
            if (e.deletedAt) return false
            if (e.type !== 'income') return false
            if (!(e.paymentMethod === 'M-Pesa' || e.paymentMethod === 'mpesa')) return false
            const entryDate = new Date(e.date || e.expenseDate || e.expense_date || e.createdAt || e.created_at)
            if (Number.isNaN(entryDate.getTime()) || entryDate < startDate) return false
            return !selectedBranchId || e.branchId === selectedBranchId || e.branch_id === selectedBranchId
          })
          .reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)
        
        const income = salesIncome + loanRepayments
        const cashIncome = salesCashIncome + loanCashIncome
        const mpesaIncome = salesMpesaIncome + loanMpesaIncome

        // Calculate expenses (exclude income entries like loan repayments and soft-deleted items)
        const expensesTotal = expenses
          .filter(e => {
            if (e.deletedAt) return false
            if (e.type === 'income') return false
            const entryDate = new Date(e.date || e.expenseDate || e.expense_date || e.createdAt || e.created_at)
            if (Number.isNaN(entryDate.getTime()) || entryDate < startDate) return false
            return !selectedBranchId || e.branchId === selectedBranchId || e.branch_id === selectedBranchId
          })
          .reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)

        const supplierPaymentsTotal = supplierPayments
          .filter(sp => {
            if (sp.deletedAt || sp.deleted_at) return false
            const paymentDate = new Date(sp.paymentDate || sp.payment_date || sp.date || sp.createdAt || sp.created_at)
            if (Number.isNaN(paymentDate.getTime()) || paymentDate < startDate) return false
            return !selectedBranchId || sp.branchId === selectedBranchId || sp.branch_id === selectedBranchId
          })
          .reduce((sum, sp) => sum + (parseFloat(sp.amount) || 0), 0)

        const salaryAndOtherEntries = sharedExpenses.filter(e => {
          if (e.deletedAt || e.deleted_at) return false
          const paymentCategory = (e.paymentCategory || e.payment_category || '').toLowerCase()
          if (!(paymentCategory === 'salary' || paymentCategory === 'other')) return false
          const entryDate = new Date(e.expenseDate || e.expense_date || e.date || e.createdAt || e.created_at)
          if (Number.isNaN(entryDate.getTime()) || entryDate < startDate) return false
          return !selectedBranchId || e.branchId === selectedBranchId || e.branch_id === selectedBranchId
        })

        const salaryPaymentsTotal = salaryAndOtherEntries
          .reduce((sum, entry) => sum + (parseFloat(entry.amount) || 0), 0)

        setMetrics({
          income,
          expenses: expensesTotal,
          cashIncome,
          mpesaIncome,
          supplierPayments: supplierPaymentsTotal,
          salaryPayments: salaryPaymentsTotal,
          salesCount,
        })

        const supplierNameMap = new Map(suppliers.map(s => [s.id, s.name]))

        const trackerEntries = expenses
          .filter(exp => {
            if (exp.deletedAt) return false
            if (exp.type === 'income') return false
            const expDate = new Date(exp.date || exp.expenseDate || exp.expense_date || exp.createdAt || exp.created_at)
            if (Number.isNaN(expDate.getTime()) || expDate < startDate) return false
            return !selectedBranchId || exp.branchId === selectedBranchId || exp.branch_id === selectedBranchId
          })
          .map(exp => ({
            ...exp,
            _source: 'tracker',
            _editable: true,
            _displayDate: exp.date || exp.expenseDate || exp.expense_date || exp.createdAt || exp.created_at,
            _description: exp.description || 'Expense',
            _category: exp.category || 'Operations',
            _amount: parseFloat(exp.amount) || 0,
          }))

        const supplierEntries = supplierPayments
          .filter(sp => {
            if (sp.deletedAt || sp.deleted_at) return false
            const paymentDate = new Date(sp.paymentDate || sp.payment_date || sp.date || sp.createdAt || sp.created_at)
            if (Number.isNaN(paymentDate.getTime()) || paymentDate < startDate) return false
            return !selectedBranchId || sp.branchId === selectedBranchId || sp.branch_id === selectedBranchId
          })
          .map(sp => {
            const supplierName = supplierNameMap.get(sp.supplierId || sp.supplier_id) || 'Supplier'
            return {
              ...sp,
              _source: 'supplier',
              _editable: false,
              _displayDate: sp.paymentDate || sp.payment_date || sp.date || sp.createdAt || sp.created_at,
              _description: `Payment to ${supplierName}`,
              _category: 'Supplier Payment',
              _amount: parseFloat(sp.amount) || 0,
            }
          })

        const salaryEntries = salaryAndOtherEntries.map(entry => ({
          ...entry,
          _source: 'shared',
          _editable: false,
          _displayDate: entry.expenseDate || entry.expense_date || entry.date || entry.createdAt || entry.created_at,
          _description: entry.description || entry.vendorName || entry.vendor_name || 'Salary / General Payment',
          _category: entry.category || 'Salaries',
          _amount: parseFloat(entry.amount) || 0,
        }))

        const normalizedSearch = searchTerm.trim().toLowerCase()
        const allEntries = [...trackerEntries, ...supplierEntries, ...salaryEntries]
          .filter(entry => {
            if (!normalizedSearch) return true
            const description = String(entry._description || '').toLowerCase()
            const category = String(entry._category || '').toLowerCase()
            return description.includes(normalizedSearch) || category.includes(normalizedSearch)
          })
          .sort((a, b) => new Date(b._displayDate) - new Date(a._displayDate))

        setCombinedEntries(allEntries)
      } catch (error) {
        console.error('Error loading metrics:', error)
        setMetrics({
          income: 0,
          expenses: 0,
          cashIncome: 0,
          mpesaIncome: 0,
          supplierPayments: 0,
          salaryPayments: 0,
          salesCount: 0,
        })
        setCombinedEntries([])
      }
    }
    loadMetrics()
  }, [expenses, dateRange, currentUser, searchTerm, selectedBranchId])

  const totalOut = metrics.expenses + metrics.supplierPayments + metrics.salaryPayments
  const netProfit = metrics.income - totalOut
  const isProfit = netProfit >= 0
  const expensePercentage = metrics.income > 0 ? (totalOut / metrics.income) * 100 : 0
  const incomeCoverage = totalOut > 0 ? (metrics.income / totalOut) * 100 : 100
  const isOverLimit = settings.enableSpendingAlerts && expensePercentage > settings.spendingLimitPercentage

  const handleAddExpense = async (newExpense) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        alert('User not authenticated')
        return
      }

      const data = await readData(userId)
      
      const expenseToAdd = {
        ...newExpense,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        branchId: currentUser?.branchId || selectedBranchId || null,
        createdBy: currentUser?.id
      }

      const updatedExpenses = [...(data.expenses || []), expenseToAdd]
      
      await writeData({
        ...data,
        expenses: updatedExpenses
      }, userId)

      setExpenses(updatedExpenses)
      setShowAddModal(false)
      toast.success('Expense added successfully!')
    } catch (error) {
      console.error('Error adding expense:', error)
      toast.error('Failed to add expense')
    }
  }

  const handleEditExpense = async (updatedExpense) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        alert('User not authenticated')
        return
      }

      const data = await readData(userId)
      const updatedExpenses = expenses.map(e => 
        e.id === updatedExpense.id ? updatedExpense : e
      )

      await writeData({
        ...data,
        expenses: updatedExpenses
      }, userId)

      setExpenses(updatedExpenses)
      setShowEditModal(false)
      toast.success('Expense updated successfully!')
    } catch (error) {
      console.error('Error updating expense:', error)
      toast.error('Failed to update expense')
    }
  }

  const handleDeleteExpense = async (expenseId) => {
    if (!confirm('Are you sure you want to delete this expense?')) return

    try {
      const userId = currentUser?.id
      if (!userId) {
        alert('User not authenticated')
        return
      }

      const data = await readData(userId)
      // Soft delete: mark as deleted instead of removing
      const updatedExpenses = expenses.map(e => 
        e.id === expenseId
          ? { ...e, deletedAt: new Date().toISOString(), deletedBy: userId }
          : e
      )

      await writeData({
        ...data,
        expenses: updatedExpenses
      }, userId)

      setExpenses(updatedExpenses)
      toast.success('Expense deleted successfully!')
    } catch (error) {
      console.error('Error deleting expense:', error)
      toast.error('Failed to delete expense')
    }
  }

  const handleUpdateSettings = async (newSettings) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        alert('User not authenticated')
        return
      }

      const data = await readData(userId)
      
      await writeData({
        ...data,
        settings: {
          ...data.settings,
          spendingLimitPercentage: newSettings.spendingLimitPercentage,
          enableSpendingAlerts: newSettings.enableSpendingAlerts
        }
      }, userId)

      setSettings(newSettings)
      setShowSettingsModal(false)
      toast.success('Settings updated successfully!')
    } catch (error) {
      console.error('Error updating settings:', error)
      toast.error('Failed to update settings')
    }
  }

  const handleExportCSV = () => {
    const dateRangeText = dateRange === 'today' ? 'today' :
                         dateRange === 'week' ? 'week' :
                         dateRange === 'month' ? 'month' : 'all'
    const filename = `expenses_${dateRangeText}_${new Date().toISOString().split('T')[0]}.csv`
    const exportRows = combinedEntries.map(entry => ({
      date: entry._displayDate,
      category: `${entry._category} (${entry._source})`,
      description: entry._description,
      amount: entry._amount,
    }))
    exportExpensesToCSV(exportRows, filename)
    toast.success(`Exported ${combinedEntries.length} entry(s) to ${filename}`)
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar
        title="Expense Tracker"
        subtitle="Track business expenses and monitor spending limits"
        actions={[
          <button
            key="export"
            onClick={handleExportCSV}
            className="px-4 py-2.5 bg-success hover:bg-success/90 text-white rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg mr-2"
            disabled={combinedEntries.length === 0}
          >
            📥 Export CSV
          </button>,
          <button
            key="settings"
            onClick={() => setShowSettingsModal(true)}
            className="px-4 py-2.5 bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg mr-2"
          >
            ⚙️ Settings
          </button>,
          ...(canEditExpenses ? [
            <button
              key="add"
              onClick={() => setShowAddModal(true)}
              className="px-6 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg"
            >
              + Add Expense
            </button>,
          ] : []),
        ]}
      />

      <div className="p-6 flex-1 overflow-auto">
        {/* Branch Filter for Admin */}
        {isAdmin && branches.length > 0 && (
          <div className="mb-4 flex items-center justify-between p-3 bg-card border border-border rounded-lg">
            <div className="text-sm text-muted-foreground">
              {selectedBranchId 
                ? `Showing expenses for: ${branches.find(b => b.id === selectedBranchId)?.name || 'Selected Branch'}`
                : 'Showing expenses from all branches'}
            </div>
            <BranchSelector />
          </div>
        )}
        
        {/* Spending Limit Alert */}
        {isOverLimit && (
          <div className="mb-4 bg-linear-to-r from-destructive/10 via-destructive/5 to-destructive/10 border-2 border-destructive rounded-xl p-5 shadow-lg animate-pulse-slow">
            <h3 className="font-bold text-destructive mb-2 flex items-center gap-3 text-xl">
              <span className="text-3xl">⚠️</span>
              <span>Spending Limit Exceeded!</span>
            </h3>
            <p className="text-foreground text-base">
              Your total costs are at <span className="font-bold text-destructive text-lg">{expensePercentage.toFixed(1)}%</span> of income,
              exceeding your limit of <span className="font-bold text-destructive text-lg">{settings.spendingLimitPercentage}%</span>.
              <br/>
              <span className="text-sm text-muted-foreground mt-1 block">
                Consider reducing expenses or reviewing your spending limit settings.
              </span>
            </p>
          </div>
        )}

        {/* Date Range Filter */}
        <div className="mb-4 flex flex-wrap gap-2">
          {EXPENSE_DATE_RANGES.map(range => (
            <button
              key={range}
              onClick={() => setDateRange(range)}
              className={`px-4 py-2 rounded-lg font-semibold transition-all ${
                dateRange === range
                  ? 'bg-primary text-primary-foreground shadow-lg scale-105'
                  : 'bg-card text-foreground border border-border hover:bg-muted hover:scale-105'
              }`}
            >
              {range.charAt(0).toUpperCase() + range.slice(1)}
            </button>
          ))}
        </div>

        <div className="mb-6 bg-card border border-border rounded-xl p-5 shadow-sm">
          <div className="text-lg font-bold text-foreground mb-4">Profit & Loss Summary</div>
          <div className="space-y-2 text-sm md:text-base">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">(+) Sales Revenue</span>
              <span className="font-semibold text-green-600 dark:text-green-400">{BUSINESS_INFO.currency} {metrics.income.toLocaleString()}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">(-) Operating Expenses</span>
              <span className="font-semibold text-destructive">{BUSINESS_INFO.currency} {metrics.expenses.toLocaleString()}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">(-) Stock Purchases (Suppliers)</span>
              <span className="font-semibold text-destructive">{BUSINESS_INFO.currency} {metrics.supplierPayments.toLocaleString()}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">(-) Salaries & General Payments</span>
              <span className="font-semibold text-destructive">{BUSINESS_INFO.currency} {metrics.salaryPayments.toLocaleString()}</span>
            </div>
            <div className="h-px bg-border my-3"></div>
            <div className="flex justify-between gap-4 text-base md:text-lg">
              <span className="font-bold text-foreground">{isProfit ? 'NET PROFIT' : 'NET LOSS'}</span>
              <span className={`font-bold ${isProfit ? 'text-green-600 dark:text-green-400' : 'text-destructive'}`}>
                {BUSINESS_INFO.currency} {Math.abs(netProfit).toLocaleString()} {isProfit ? '✅' : '❌'}
              </span>
            </div>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <div 
            className="bg-linear-to-br from-green-500 to-green-600 text-white rounded-xl p-6 shadow-lg hover:shadow-xl transition-all hover:scale-[1.02] cursor-pointer"
            onClick={() => {
              setAccountabilityType('sales')
              setShowAccountabilityModal(true)
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setAccountabilityType('sales')
                setShowAccountabilityModal(true)
              }
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm opacity-90 font-medium">💰 Sales Revenue</div>
              <div className="bg-white/20 rounded-lg px-3 py-1 text-xs font-bold">
                {dateRange.toUpperCase()}
              </div>
            </div>
            <div className="text-4xl font-bold mb-2">{BUSINESS_INFO.currency} {metrics.income.toLocaleString()}</div>
            <div className="text-sm opacity-90 space-y-1">
              <div className="flex justify-between">
                <span>💵 Cash:</span>
                <span className="font-semibold">{BUSINESS_INFO.currency} {metrics.cashIncome.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>📱 M-Pesa:</span>
                <span className="font-semibold">{BUSINESS_INFO.currency} {metrics.mpesaIncome.toLocaleString()}</span>
              </div>
              <div className="text-xs opacity-90 pt-1">
                {metrics.salesCount} completed sale{metrics.salesCount !== 1 ? 's' : ''}
              </div>
            </div>
          </div>
          <div 
            className="bg-linear-to-br from-red-500 to-red-600 text-white rounded-xl p-6 shadow-lg hover:shadow-xl transition-all hover:scale-[1.02] cursor-pointer"
            onClick={() => {
              setAccountabilityType('expenses')
              setShowAccountabilityModal(true)
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setAccountabilityType('expenses')
                setShowAccountabilityModal(true)
              }
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm opacity-90 font-medium">💸 Total Costs</div>
              <div className="bg-white/20 rounded-lg px-3 py-1 text-xs font-bold">
                {dateRange.toUpperCase()}
              </div>
            </div>
            <div className="text-4xl font-bold mb-2">{BUSINESS_INFO.currency} {totalOut.toLocaleString()}</div>
            <div className="text-sm opacity-90 space-y-1">
              <div className="flex justify-between">
                <span>🏪 Operating:</span>
                <span className="font-semibold">{BUSINESS_INFO.currency} {metrics.expenses.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>📦 Stock:</span>
                <span className="font-semibold">{BUSINESS_INFO.currency} {metrics.supplierPayments.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>👥 Salaries/Other:</span>
                <span className="font-semibold">{BUSINESS_INFO.currency} {metrics.salaryPayments.toLocaleString()}</span>
              </div>
            </div>
          </div>
          <div className={`text-white rounded-xl p-6 shadow-lg hover:shadow-xl transition-all hover:scale-[1.02] ${isProfit ? 'bg-linear-to-br from-emerald-500 to-emerald-700' : 'bg-linear-to-br from-rose-500 to-rose-700'}`}>
            <div className="text-sm opacity-90 mb-3 font-medium">{isProfit ? '✅ PROFIT' : '❌ LOSS'}</div>
            <div className={`text-4xl font-bold mb-2`}>
              {BUSINESS_INFO.currency} {Math.abs(netProfit).toLocaleString()}
            </div>
            <div className="text-sm opacity-90">
              {isProfit ? 'Business is currently profitable for this period.' : 'Business is currently running at a loss for this period.'}
            </div>
            <div className="text-xs opacity-80 mt-2">
              Income covers {incomeCoverage.toFixed(1)}% of total costs
            </div>
          </div>
        </div>

        {/* Search Bar */}
        <div className="mb-6">
          <input
            type="text"
            placeholder="Search expenses by description or category..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
          />
        </div>

        {/* Expenses Table */}
        <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
          <table className="w-full">
            <thead className="bg-muted/50 border-b border-border">
              <tr>
                <th className="px-6 py-3 text-left text-sm font-semibold text-foreground">Date</th>
                <th className="px-6 py-3 text-left text-sm font-semibold text-foreground">Type</th>
                <th className="px-6 py-3 text-left text-sm font-semibold text-foreground">Category</th>
                <th className="px-6 py-3 text-left text-sm font-semibold text-foreground">Description</th>
                <th className="px-6 py-3 text-right text-sm font-semibold text-foreground">Amount</th>
                <th className="px-6 py-3 text-center text-sm font-semibold text-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {combinedEntries.length > 0 ? (
                combinedEntries.map((entry, idx) => (
                  <tr key={`${entry._source}-${entry.id || idx}`} className={idx % 2 === 0 ? "bg-card" : "bg-muted/20 hover:bg-muted/40 transition-colors"}>
                    <td className="px-6 py-4 text-sm">
                      <div className="font-medium text-foreground">
                        {new Date(entry._displayDate).toLocaleDateString()}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(entry._displayDate).toLocaleTimeString()}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm">
                      <span className={`px-2 py-1 rounded-lg text-xs font-semibold ${
                        entry._source === 'tracker'
                          ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                          : entry._source === 'supplier'
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            : 'bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400'
                      }`}>
                        {entry._source === 'tracker' ? 'Expense' : entry._source === 'supplier' ? 'Stock' : 'Salary/Other'}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm">
                      <span className="px-2 py-1 bg-primary/10 text-primary rounded-lg text-xs font-semibold">
                        {entry._category}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm text-foreground">
                      {entry._description}
                    </td>
                    <td className="px-6 py-4 text-right text-sm">
                      <span className="font-semibold text-destructive">
                        {BUSINESS_INFO.currency} {entry._amount.toLocaleString()}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center text-sm">
                      <div className="flex gap-2 justify-center">
                        {canEditExpenses && entry._editable && (
                          <button
                            onClick={() => {
                              setSelectedExpense(entry)
                              setShowEditModal(true)
                            }}
                            className="px-3 py-1 bg-secondary/10 hover:bg-secondary/20 text-secondary rounded-lg transition-colors text-xs font-semibold"
                          >
                            Edit
                          </button>
                        )}
                        {canEditExpenses && entry._editable && (
                          <button
                            onClick={() => handleDeleteExpense(entry.id)}
                            className="px-3 py-1 bg-destructive/10 hover:bg-destructive/20 text-destructive rounded-lg transition-colors text-xs font-semibold"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">
                    {searchTerm ? 'No entries found matching your search' : 'No cost entries yet for this period.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      {showAddModal && (
        <AddExpenseModal onAdd={handleAddExpense} onClose={() => setShowAddModal(false)} />
      )}

      {showEditModal && selectedExpense && (
        <EditExpenseModal
          expense={selectedExpense}
          onSave={handleEditExpense}
          onClose={() => setShowEditModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          settings={settings}
          onSave={handleUpdateSettings}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {/* Accountability Modal */}
      {showAccountabilityModal && (
        <AccountabilityModal
          type={accountabilityType}
          onClose={() => setShowAccountabilityModal(false)}
          dateRange={dateRange}
          currentUser={currentUser}
        />
      )}
    </div>
  )
}

// Add Expense Modal Component
function AddExpenseModal({ onAdd, onClose }) {
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    category: "Operations",
    description: "",
    amount: 0,
  })

  // Use centralized expense categories
  const categories = EXPENSE_CATEGORIES

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData({
      ...formData,
      [name]: name === 'amount' ? parseFloat(value) || 0 : value,
    })
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!formData.description) {
      toast.error("Description is required")
      return
    }
    if (formData.amount <= 0) {
      toast.error("Amount must be greater than 0")
      return
    }
    onAdd(formData)
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
      <div className="bg-card rounded-lg shadow-2xl max-w-md w-full border-2 border-border">
        <div className="p-6 border-b border-border">
          <h2 className="text-2xl font-bold text-foreground">Add New Expense</h2>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Date *</label>
            <input
              type="date"
              name="date"
              value={formData.date}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Category *</label>
            <input
              type="text"
              name="category"
              value={formData.category}
              onChange={handleChange}
              list="expense-categories-add"
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              placeholder="e.g., Operations, Used to buy chairs"
              required
            />
            <datalist id="expense-categories-add">
              {categories.map(cat => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
            <p className="text-xs text-muted-foreground mt-1">
              Select from suggestions or type your own custom category
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Description *</label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground resize-none"
              rows="3"
              placeholder="What was this expense for?"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Amount ({BUSINESS_INFO.currency}) *</label>
            <input
              type="number"
              name="amount"
              value={formData.amount}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              min="0"
              step="0.01"
              placeholder="0.00"
              required
            />
          </div>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors"
            >
              Add Expense
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// Edit Expense Modal Component
function EditExpenseModal({ expense, onSave, onClose }) {
  const [formData, setFormData] = useState({
    date: expense.date.split('T')[0],
    category: expense.category,
    description: expense.description,
    amount: expense.amount,
  })

  // Use centralized expense categories
  const categories = EXPENSE_CATEGORIES

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData({
      ...formData,
      [name]: name === 'amount' ? parseFloat(value) || 0 : value,
    })
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!formData.description) {
      toast.error("Description is required")
      return
    }
    if (formData.amount <= 0) {
      toast.error("Amount must be greater than 0")
      return
    }
    onSave({ ...expense, ...formData })
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
      <div className="bg-card rounded-lg shadow-2xl max-w-md w-full border-2 border-border">
        <div className="p-6 border-b border-border">
          <h2 className="text-2xl font-bold text-foreground">Edit Expense</h2>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Date *</label>
            <input
              type="date"
              name="date"
              value={formData.date}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Category *</label>
            <input
              type="text"
              name="category"
              value={formData.category}
              onChange={handleChange}
              list="expense-categories-edit"
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              placeholder="e.g., Operations, Used to buy chairs"
              required
            />
            <datalist id="expense-categories-edit">
              {categories.map(cat => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
            <p className="text-xs text-muted-foreground mt-1">
              Select from suggestions or type your own custom category
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Description *</label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground resize-none"
              rows="3"
              placeholder="What was this expense for?"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Amount ({BUSINESS_INFO.currency}) *</label>
            <input
              type="number"
              name="amount"
              value={formData.amount}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              min="0"
              step="0.01"
              placeholder="0.00"
              required
            />
          </div>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors"
            >
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// Settings Modal Component
function SettingsModal({ settings, onSave, onClose }) {
  const [formData, setFormData] = useState({
    spendingLimitPercentage: settings.spendingLimitPercentage,
    enableSpendingAlerts: settings.enableSpendingAlerts,
  })

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData({
      ...formData,
      [name]: type === 'checkbox' ? checked : parseFloat(value) || 0,
    })
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (formData.spendingLimitPercentage < 0 || formData.spendingLimitPercentage > 100) {
      alert("Spending limit must be between 0 and 100")
      return
    }
    onSave(formData)
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
      <div className="bg-card rounded-lg shadow-2xl max-w-md w-full border-2 border-border">
        <div className="p-6 border-b border-border">
          <h2 className="text-2xl font-bold text-foreground">Spending Limit Settings</h2>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              Spending Limit (% of Income)
            </label>
            <input
              type="number"
              name="spendingLimitPercentage"
              value={formData.spendingLimitPercentage}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              min="0"
              max="100"
              step="1"
              required
            />
            <p className="text-xs text-muted-foreground mt-1">
              You'll be alerted when expenses exceed this percentage of your income
            </p>
          </div>

          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              name="enableSpendingAlerts"
              checked={formData.enableSpendingAlerts}
              onChange={handleChange}
              className="w-5 h-5 rounded border-2 border-border"
            />
            <label className="text-sm font-medium text-foreground">
              Enable spending limit alerts
            </label>
          </div>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
