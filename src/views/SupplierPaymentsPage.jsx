"use client"

import { useState, useEffect } from "react"
import { toast } from "sonner"
import TopBar from "../components/TopBar"
import { readData, writeData, readSharedData, writeSharedData } from "../utils/storage"
import { getAdminIdForStorage, getAllUsers } from "../utils/auth"
import { BUSINESS_INFO } from "../lib/settings"
import { useBranchContext } from "../contexts/BranchContext"
import { BranchSelector } from "../components/BranchSelector"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

export default function SupplierPaymentsPage({ currentUser }) {
  // Check if user is authorized to access supplier payments
  // Cashiers should only access POS, not supplier payment management
  if (currentUser?.role === 'cashier') {
    return (
      <div className="flex flex-col h-screen bg-background">
        <TopBar title="Supplier Payments" />
        
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-md w-full bg-card rounded-xl shadow-xl border-2 border-border p-8 text-center">
            <div className="w-20 h-20 mx-auto mb-6 bg-destructive/10 rounded-full flex items-center justify-center">
              <svg className="w-10 h-10 text-destructive" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-foreground mb-4">Access Restricted</h2>
            <p className="text-muted-foreground mb-6">
              You do not have permission to access supplier payment management. This feature is only available to administrators and managers.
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
  
  const { branches, selectedBranchId, isAdmin } = useBranchContext()
  const [supplierPayments, setSupplierPayments] = useState([])
  const [generalPayments, setGeneralPayments] = useState([]) // salary/other from expenses
  const [suppliers, setSuppliers] = useState([])
  const [purchaseOrders, setPurchaseOrders] = useState([])
  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [selectedSupplier, setSelectedSupplier] = useState(null)
  const [filterSupplier, setFilterSupplier] = useState("all")
  const [staff, setStaff] = useState([]) // managers + cashiers for salary payments

  // Load data from storage
  useEffect(() => {
    const loadData = async () => {
      try {
        const userId = currentUser?.id
        if (!userId) return

        const adminId = getAdminIdForStorage(currentUser)
        const sharedData = await readSharedData(adminId)
        setSupplierPayments(sharedData.supplierPayments || [])
        setSuppliers(sharedData.suppliers || [])
        setPurchaseOrders(sharedData.purchaseOrders || [])

        // Load general payments (salary/other) stored as expenses
        // Detection: paymentCategory field survives sync now (via payment_category column)
        // Fallback: also detect by category/description pattern for pre-migration data
        const allExpenses = sharedData.expenses || []
        const genPayments = allExpenses
          .filter(e => {
            if (e.deletedAt) return false
            // Primary: paymentCategory field (survives Supabase sync after migration)
            if (e.paymentCategory === 'salary' || e.paymentCategory === 'other') return true
            // Fallback: detect pre-migration salary payments by category + description
            if (e.category === 'Salaries' && e.description && e.description.startsWith('Salary:')) return true
            if (e.description && e.description.startsWith('Payment:')) return true
            return false
          })
          .map(e => ({
            ...e,
            // Reconstruct fields from surviving data for pre-migration records
            paymentCategory: e.paymentCategory || (e.category === 'Salaries' ? 'salary' : 'other'),
            payeeName: e.payeeName || e.vendorName || (e.description || '').replace(/^(Salary|Payment):\s*/, '') || 'Unknown',
            recordedBy: e.recordedBy || '',
            reference: e.reference || e.paymentReference || '',
            paymentDate: e.paymentDate || e.expenseDate || e.date,
            paymentMethod: e.paymentMethod || 'cash'
          }))
        setGeneralPayments(genPayments)

        // Load staff for salary payments
        const users = await getAllUsers(adminId)
        const staffUsers = users.filter(u => (u.role === 'cashier' || u.role === 'manager') && u.isActive)
        setStaff(staffUsers)
      } catch (error) {
        console.error("Error loading data:", error)
      }
    }

    loadData()
  }, [currentUser])

  // Calculate supplier balances
  const calculateSupplierBalance = (supplierId) => {
    // Total from received POs
    const totalPurchases = purchaseOrders
      .filter(po => po.supplierId === supplierId && (po.status === "received" || po.status === "partially_received"))
      .reduce((sum, po) => sum + po.items.reduce((itemSum, item) => itemSum + (item.quantity * item.unitPrice), 0), 0)

    // Total paid
    const totalPaid = supplierPayments
      .filter(p => p.supplierId === supplierId)
      .reduce((sum, p) => sum + p.amount, 0)

    return {
      totalPurchases,
      totalPaid,
      balance: totalPurchases - totalPaid
    }
  }

  // Save payment
  const savePayment = async (newPayment) => {
    try {
      const userId = currentUser?.id
      if (!userId) return

      const adminId = getAdminIdForStorage(currentUser)
      const sharedData = await readSharedData(adminId)
      
      let updatedSuppliers = sharedData.suppliers || []
      let updatedSupplierPayments = sharedData.supplierPayments || []
      let updatedExpenses = sharedData.expenses || []

      if (newPayment.paymentCategory === 'supplier' && newPayment.supplierId) {
        // SUPPLIER payments → go to supplierPayments store (syncs to Supabase supplier_payments)
        const supplierBalance = calculateSupplierBalance(newPayment.supplierId)
        updatedSuppliers = updatedSuppliers.map(s =>
          s.id === newPayment.supplierId
            ? { ...s, outstandingBalance: supplierBalance.balance - newPayment.amount }
            : s
        )
        // Include recordedBy in the supplier payment record (survives sync via recorded_by column)
        const supplierPaymentRecord = {
          ...newPayment,
          recordedBy: newPayment.recordedBy || currentUser?.name || 'Unknown'
        }
        updatedSupplierPayments = [...updatedSupplierPayments, supplierPaymentRecord]
        
        // Also create expense entry for cash flow tracking
        const supplier = updatedSuppliers.find(s => s.id === newPayment.supplierId)
        updatedExpenses = [...updatedExpenses, {
          id: crypto.randomUUID(),
          description: `Payment to ${supplier?.name || 'Unknown Supplier'}`,
          category: 'Supplier Payment',
          amount: newPayment.amount,
          expenseDate: new Date().toISOString().split('T')[0],
          vendorName: supplier?.name || 'Unknown Supplier',
          paymentMethod: newPayment.paymentMethod || 'cash',
          notes: newPayment.notes || '',
          branchId: newPayment.branchId || null,
          paymentCategory: 'supplier',
          recordedBy: newPayment.recordedBy || currentUser?.name || 'Unknown',
          paymentReference: newPayment.reference || null
        }]
      } else {
        // SALARY / OTHER payments → go to shared expenses (syncs to Supabase expenses table)
        // Field mapping (camelCase → snake_case in Supabase):
        //   paymentCategory → payment_category (survives sync)
        //   recordedBy → recorded_by (survives sync)
        //   paymentReference → payment_reference (survives sync)
        //   paymentMethod → payment_method (survives sync)
        //   vendorName → vendor_name (survives sync) — stores payee name
        //   expenseDate → expense_date (NOT NULL, survives sync)
        const expenseEntry = {
          id: newPayment.id,
          description: newPayment.paymentCategory === 'salary'
            ? `Salary: ${newPayment.payeeName || 'Staff'}`
            : `Payment: ${newPayment.payeeName || 'General'}`,
          category: newPayment.paymentCategory === 'salary' ? 'Salaries' : (newPayment.customCategory || 'Other'),
          amount: newPayment.amount,
          expenseDate: (newPayment.paymentDate || new Date().toISOString()).split('T')[0],
          vendorName: newPayment.payeeName || null,
          paymentMethod: newPayment.paymentMethod || 'cash',
          notes: newPayment.notes || '',
          branchId: newPayment.branchId || null,
          // These fields now have matching Supabase columns and survive sync
          paymentCategory: newPayment.paymentCategory,
          recordedBy: newPayment.recordedBy,
          paymentReference: newPayment.reference || null
        }
        updatedExpenses = [...updatedExpenses, expenseEntry]
      }

      // Save all shared data
      await writeSharedData({
        ...sharedData,
        supplierPayments: updatedSupplierPayments,
        suppliers: updatedSuppliers,
        expenses: updatedExpenses
      }, adminId)
      
      setSupplierPayments(updatedSupplierPayments)
      setSuppliers(updatedSuppliers)
      setGeneralPayments(updatedExpenses.filter(e => !e.deletedAt && (e.paymentCategory === 'salary' || e.paymentCategory === 'other'))
        .map(e => ({
          ...e,
          payeeName: e.payeeName || e.vendorName || '',
          reference: e.reference || e.paymentReference || '',
          paymentDate: e.paymentDate || e.expenseDate || e.date
        })))
      toast.success('Payment recorded successfully')
    } catch (error) {
      console.error("Error saving payment:", error)
      toast.error('Failed to record payment')
    }
  }

  const handleRecordPayment = (paymentData) => {
    const now = new Date().toISOString()
    const paymentToAdd = {
      ...paymentData,
      id: crypto.randomUUID(),
      paymentDate: now.split('T')[0], // DATE format for Supabase (payment_date is DATE type)
      recordedBy: currentUser?.name || currentUser?.email || "Unknown"
    }
    savePayment(paymentToAdd)
    setShowPaymentModal(false)
    setSelectedSupplier(null)
  }

  // Combine supplier payments and general payments for unified display
  // ROLE-BASED: Managers/cashiers cannot see salary payments (admin-only)
  const visibleGeneralPayments = isAdmin
    ? generalPayments
    : generalPayments.filter(p => p.paymentCategory !== 'salary')

  const allPayments = [
    ...supplierPayments.map(p => ({ ...p, paymentCategory: p.paymentCategory || 'supplier' })),
    ...visibleGeneralPayments
  ]

  const filteredPayments = allPayments
    .filter(p => {
      if (filterSupplier === 'all') return true
      if (filterSupplier === 'supplier') return p.paymentCategory === 'supplier' || (!p.paymentCategory && p.supplierId)
      if (filterSupplier === 'salary') return p.paymentCategory === 'salary'
      if (filterSupplier === 'other') return p.paymentCategory === 'other'
      // Filter by specific supplier ID
      return p.supplierId === filterSupplier || p.supplierId === parseInt(filterSupplier)
    })
    .filter(p => {
      // Branch filter — strict isolation when a branch is selected
      if (!selectedBranchId) return true
      // For supplier payments: match by the supplier's branch
      if (p.supplierId) {
        const sup = suppliers.find(s => s.id === p.supplierId)
        if (sup?.branchId) return sup.branchId === selectedBranchId
        // Also check if the payment itself has a branchId
        return p.branchId === selectedBranchId
      }
      // For salary/other payments: match by payment branchId
      if (!p.branchId) return false
      return p.branchId === selectedBranchId
    })
    .sort((a, b) => new Date(b.paymentDate || b.date) - new Date(a.paymentDate || a.date))

  const getPayeeName = (payment) => {
    if (payment.payeeName) return payment.payeeName
    if (payment.supplierId) {
      const supplier = suppliers.find(s => s.id === payment.supplierId)
      return supplier?.name || "Unknown Supplier"
    }
    return "Unknown"
  }

  const getCategoryBadge = (payment) => {
    const cat = payment.paymentCategory || (payment.supplierId ? 'supplier' : 'other')
    const badges = {
      supplier: { label: 'Supplier', className: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300' },
      salary: { label: 'Salary', className: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' },
      other: { label: payment.customCategory || 'Other', className: 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300' }
    }
    return badges[cat] || badges.other
  }

  // Calculate totals
  const totalPaid = filteredPayments.reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0)

  // Branch-filtered suppliers for display
  const branchFilteredSuppliers = selectedBranchId
    ? suppliers.filter(s => s.branchId === selectedBranchId)
    : suppliers

  const totalOutstanding = branchFilteredSuppliers.reduce((sum, s) => {
    const balance = calculateSupplierBalance(s.id)
    return sum + balance.balance
  }, 0)

  return (
    <div className="flex flex-col h-full">
      <TopBar
        title="Payments"
        subtitle="Track supplier payments, salaries & expenses"
        actions={[
          <button
            key="payment"
            onClick={() => setShowPaymentModal(true)}
            className="px-6 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg"
          >
            + Record Payment
          </button>
        ]}
      />

      <div className="flex-1 overflow-auto p-6">
        {/* Branch Filter for Admin */}
        {isAdmin && branches.length > 0 && (
          <div className="flex items-center justify-between p-3 bg-card border border-border rounded-lg mb-6">
            <div className="text-sm text-muted-foreground">
              {selectedBranchId 
                ? `Showing payments for: ${branches.find(b => b.id === selectedBranchId)?.name || 'Selected Branch'}`
                : 'Showing payments from all branches'
              }
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">🏢 Branch</span>
              <BranchSelector />
            </div>
          </div>
        )}

        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
          <div className="bg-card border border-border rounded-lg p-6 shadow-sm">
            <h3 className="text-sm font-semibold text-muted-foreground mb-2">Total Paid</h3>
            <p className="text-2xl font-bold text-success">{BUSINESS_INFO.currency} {totalPaid.toLocaleString()}</p>
          </div>
          <div className="bg-card border border-border rounded-lg p-6 shadow-sm">
            <h3 className="text-sm font-semibold text-muted-foreground mb-2">Outstanding Balance</h3>
            <p className="text-2xl font-bold text-destructive">{BUSINESS_INFO.currency} {totalOutstanding.toLocaleString()}</p>
          </div>
          <div className="bg-card border border-border rounded-lg p-6 shadow-sm">
            <h3 className="text-sm font-semibold text-muted-foreground mb-2">Suppliers with Credit</h3>
            <p className="text-2xl font-bold text-foreground">
              {branchFilteredSuppliers.filter(s => calculateSupplierBalance(s.id).balance > 0).length}
            </p>
          </div>
        </div>

        {/* Supplier Balances */}
        <div className="mb-8">
          <h2 className="text-xl font-bold text-foreground mb-4">Supplier Balances</h2>
          {branchFilteredSuppliers.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              {selectedBranchId ? 'No suppliers for this branch' : 'No suppliers added yet'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {branchFilteredSuppliers.map(supplier => {
                const balance = calculateSupplierBalance(supplier.id)
                return (
                  <div key={supplier.id} className="bg-card border border-border rounded-lg p-4 shadow-sm">
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <h3 className="font-bold text-foreground">{supplier.name}</h3>
                        <p className="text-sm text-muted-foreground">{supplier.phone}</p>
                      </div>
                      {balance.balance > 0 && (
                        <button
                          onClick={() => {
                            setSelectedSupplier(supplier)
                            setShowPaymentModal(true)
                          }}
                          className="px-3 py-1 bg-primary hover:bg-primary/90 text-primary-foreground rounded text-xs font-semibold transition-colors"
                        >
                          Pay
                        </button>
                      )}
                    </div>
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Total Purchases:</span>
                        <span className="font-semibold text-foreground">
                          {BUSINESS_INFO.currency} {balance.totalPurchases.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Paid:</span>
                        <span className="font-semibold text-success">
                          {BUSINESS_INFO.currency} {balance.totalPaid.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-border">
                        <span className="text-muted-foreground font-semibold">Balance:</span>
                        <span className={`font-bold ${balance.balance > 0 ? 'text-destructive' : 'text-success'}`}>
                          {BUSINESS_INFO.currency} {balance.balance.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Payment History */}
        <div>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-xl font-bold text-foreground">Payment History</h2>
            <select
              value={filterSupplier}
              onChange={(e) => setFilterSupplier(e.target.value)}
              className="px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="all">All Payments</option>
              <option value="supplier">Supplier Payments</option>
              {isAdmin && <option value="salary">Salary Payments</option>}
              <option value="other">Other Payments</option>
              <optgroup label="By Supplier">
                {branchFilteredSuppliers.map(supplier => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {filteredPayments.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No payment history yet
            </div>
          ) : (
            <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
              <table className="w-full">
                <thead className="bg-accent">
                  <tr>
                    <th className="text-left p-4 font-semibold text-foreground">Date</th>
                    <th className="text-left p-4 font-semibold text-foreground">Category</th>
                    <th className="text-left p-4 font-semibold text-foreground">Pay To</th>
                    <th className="text-left p-4 font-semibold text-foreground">Amount</th>
                    <th className="text-left p-4 font-semibold text-foreground">Method</th>
                    <th className="text-left p-4 font-semibold text-foreground">Reference</th>
                    <th className="text-left p-4 font-semibold text-foreground">Branch</th>
                    <th className="text-left p-4 font-semibold text-foreground">Recorded By</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.map(payment => {
                    const badge = getCategoryBadge(payment)
                    return (
                    <tr key={payment.id} className="border-t border-border hover:bg-accent/50">
                      <td className="p-4 text-foreground">
                        {new Date(payment.paymentDate || payment.date).toLocaleDateString()}
                      </td>
                      <td className="p-4">
                        <span className={`px-2 py-1 rounded text-xs font-semibold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="p-4 text-foreground font-semibold">
                        {getPayeeName(payment)}
                      </td>
                      <td className="p-4 text-foreground font-bold">
                        {BUSINESS_INFO.currency} {payment.amount.toLocaleString()}
                      </td>
                      <td className="p-4">
                        <span className="px-2 py-1 bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 rounded text-xs font-semibold">
                          {payment.paymentMethod}
                        </span>
                      </td>
                      <td className="p-4 text-muted-foreground text-sm">
                        {payment.reference || "N/A"}
                      </td>
                      <td className="p-4 text-muted-foreground text-sm">
                        {payment.branchId ? (branches.find(b => b.id === payment.branchId)?.name || '—') : '—'}
                      </td>
                      <td className="p-4 text-muted-foreground text-sm">
                        {payment.recordedBy}
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Record Payment Modal */}
      {showPaymentModal && (
        <PaymentModal
          supplier={selectedSupplier}
          suppliers={branchFilteredSuppliers}
          staff={staff}
          branches={branches}
          selectedBranchId={selectedBranchId}
          isAdmin={isAdmin}
          userRole={currentUser?.role}
          calculateSupplierBalance={calculateSupplierBalance}
          onClose={() => {
            setShowPaymentModal(false)
            setSelectedSupplier(null)
          }}
          onSave={handleRecordPayment}
        />
      )}
    </div>
  )
}

function PaymentModal({ supplier, suppliers, staff, branches, selectedBranchId, isAdmin, userRole, calculateSupplierBalance, onClose, onSave }) {
  // Managers can only pay suppliers or 'other'; only admin can pay salary
  const defaultCategory = supplier ? 'supplier' : 'supplier'
  const [formData, setFormData] = useState({
    paymentCategory: defaultCategory, // 'supplier', 'salary' (admin only), 'other'
    supplierId: supplier?.id || "",
    staffId: "",
    payeeName: "", // for 'other' category or auto-filled
    customCategory: "", // for 'other' category
    branchId: selectedBranchId || "",
    amount: "",
    paymentMethod: "cash",
    reference: "",
    notes: ""
  })

  // Filter staff by selected branch
  const filteredStaff = formData.branchId
    ? staff.filter(s => s.branchId === formData.branchId)
    : staff
  const [showOverpaymentDialog, setShowOverpaymentDialog] = useState(false)
  const [pendingPayment, setPendingPayment] = useState(null)

  const selectedSupplier = suppliers.find(s => s.id === formData.supplierId)
  const supplierBalance = selectedSupplier ? calculateSupplierBalance(selectedSupplier.id) : null

  const buildPaymentData = () => {
    const amount = parseFloat(formData.amount)
    const base = {
      paymentCategory: formData.paymentCategory,
      amount,
      paymentMethod: formData.paymentMethod,
      reference: formData.reference,
      referenceNumber: formData.reference, // maps to reference_number in Supabase
      notes: formData.notes,
      branchId: formData.branchId || null
    }

    if (formData.paymentCategory === 'supplier') {
      const sup = suppliers.find(s => s.id === formData.supplierId)
      return { ...base, supplierId: formData.supplierId, payeeName: sup?.name || 'Unknown Supplier' }
    } else if (formData.paymentCategory === 'salary') {
      const member = filteredStaff.find(s => String(s.id) === String(formData.staffId)) || staff.find(s => String(s.id) === String(formData.staffId))
      return { ...base, staffId: formData.staffId, payeeName: member?.name || formData.payeeName || 'Staff' }
    } else {
      return { ...base, payeeName: formData.payeeName, customCategory: formData.customCategory }
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()

    if (formData.paymentCategory === 'supplier' && !formData.supplierId) {
      toast.error("Please select a supplier")
      return
    }
    if (formData.paymentCategory === 'salary' && !formData.staffId && !formData.payeeName) {
      toast.error("Please select a staff member or enter a name")
      return
    }
    if (formData.paymentCategory === 'other' && !formData.payeeName) {
      toast.error("Please enter who the payment is for")
      return
    }
    if (!formData.amount || parseFloat(formData.amount) <= 0) {
      toast.error("Please enter a valid amount")
      return
    }

    const amount = parseFloat(formData.amount)

    // Overpayment check only for supplier payments
    if (formData.paymentCategory === 'supplier' && supplierBalance && amount > supplierBalance.balance) {
      setPendingPayment(buildPaymentData())
      setShowOverpaymentDialog(true)
      return
    }

    onSave(buildPaymentData())
  }

  const handleConfirmOverpayment = () => {
    if (pendingPayment) {
      onSave(pendingPayment)
      setShowOverpaymentDialog(false)
      setPendingPayment(null)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-card border border-border rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-border">
          <h2 className="text-2xl font-bold text-foreground">Record Payment</h2>
        </div>

        <form onSubmit={handleSubmit} className="p-6">
          <div className="space-y-4">
            {/* Payment Category */}
            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                Payment Type *
              </label>
              <select
                value={formData.paymentCategory}
                onChange={(e) => setFormData({
                  ...formData,
                  paymentCategory: e.target.value,
                  supplierId: '',
                  staffId: '',
                  payeeName: '',
                  customCategory: ''
                })}
                className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                disabled={!!supplier}
              >
                <option value="supplier">Supplier Payment</option>
                {isAdmin && <option value="salary">Salary / Wages</option>}
                <option value="other">Other Payment</option>
              </select>
            </div>

            {/* Branch selector */}
            {isAdmin && branches.length > 0 && (
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Branch
                </label>
                <select
                  value={formData.branchId}
                  onChange={(e) => setFormData({ ...formData, branchId: e.target.value, staffId: '', payeeName: '' })}
                  className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">All Branches</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Supplier selector */}
            {formData.paymentCategory === 'supplier' && (
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Supplier *
                </label>
                <select
                  value={formData.supplierId}
                  onChange={(e) => setFormData({ ...formData, supplierId: e.target.value })}
                  className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  required
                  disabled={!!supplier}
                >
                  <option value="">Select supplier...</option>
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {supplierBalance && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    Outstanding Balance: <span className="font-bold text-destructive">
                      {BUSINESS_INFO.currency} {supplierBalance.balance.toLocaleString()}
                    </span>
                  </p>
                )}
              </div>
            )}

            {/* Staff selector for salary */}
            {formData.paymentCategory === 'salary' && (
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Staff Member *
                </label>
                <select
                  value={formData.staffId}
                  onChange={(e) => {
                    const member = filteredStaff.find(s => String(s.id) === e.target.value)
                    setFormData({ ...formData, staffId: e.target.value, payeeName: member?.name || '' })
                  }}
                  className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">Select staff member...</option>
                  {filteredStaff.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role}){s.branchId && branches.length > 0 ? ` — ${branches.find(b => b.id === s.branchId)?.name || ''}` : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">Or type a name below if not in the list</p>
                <input
                  type="text"
                  value={formData.payeeName}
                  onChange={(e) => setFormData({ ...formData, payeeName: e.target.value, staffId: '' })}
                  placeholder="Or type name manually..."
                  className="w-full mt-2 px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            )}

            {/* Custom payee for other */}
            {formData.paymentCategory === 'other' && (
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Pay To *
                </label>
                <input
                  type="text"
                  value={formData.payeeName}
                  onChange={(e) => setFormData({ ...formData, payeeName: e.target.value })}
                  placeholder="Who is this payment for?"
                  className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  required
                />
                <label className="block text-sm font-semibold text-foreground mt-3 mb-2">
                  Category
                </label>
                <input
                  type="text"
                  value={formData.customCategory}
                  onChange={(e) => setFormData({ ...formData, customCategory: e.target.value })}
                  placeholder="e.g. Rent, Transport, Utilities..."
                  className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                Payment Amount *
              </label>
              <input
                type="number"
                value={formData.amount}
                onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                min="0"
                step="0.01"
                placeholder="0.00"
                className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                Payment Method *
              </label>
              <select
                value={formData.paymentMethod}
                onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value })}
                className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                required
              >
                <option value="cash">Cash</option>
                <option value="mpesa">M-Pesa</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                Reference Number
              </label>
              <input
                type="text"
                value={formData.reference}
                onChange={(e) => setFormData({ ...formData, reference: e.target.value })}
                placeholder="Transaction ref, cheque no., etc."
                className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                Notes
              </label>
              <textarea
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows={3}
                className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 mt-6">
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors"
            >
              Record Payment
            </button>
          </div>
        </form>

        <AlertDialog open={showOverpaymentDialog} onOpenChange={setShowOverpaymentDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Overpayment Warning</AlertDialogTitle>
              <AlertDialogDescription>
                Payment amount ({BUSINESS_INFO.currency} {pendingPayment?.amount?.toLocaleString()}) exceeds outstanding balance ({BUSINESS_INFO.currency} {supplierBalance?.balance?.toLocaleString()}). Do you want to continue?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => {
                setShowOverpaymentDialog(false)
                setPendingPayment(null)
              }}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleConfirmOverpayment}>Continue</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  )
}
