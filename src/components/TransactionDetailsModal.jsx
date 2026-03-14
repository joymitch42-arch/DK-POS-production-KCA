"use client"

import { useState } from "react"
import { toast } from "sonner"
import ReceiptModal from "./ReceiptModal"
import { BUSINESS_INFO } from "../lib/settings"
import { getBusinessDayForTimestamp } from "../utils/businessDay"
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

// Reasons a cashier can select when requesting cancellation (admin approves later)
const CANCELLATION_REASONS = [
  { value: 'Customer changed mind', label: 'Customer changed mind' },
  { value: 'Wrong items rung', label: 'Wrong items rung' },
  { value: 'Duplicate transaction', label: 'Duplicate transaction' },
  { value: 'Other', label: 'Other' }
]

export default function TransactionDetailsModal({ transaction, onClose, onCancel, onRequestCancellation, currentUser }) {
  const [isCancelling, setIsCancelling] = useState(false)
  const [showReceipt, setShowReceipt] = useState(false)
  const [showRequestCancelDialog, setShowRequestCancelDialog] = useState(false)
  const [showCancelConfirmDialog, setShowCancelConfirmDialog] = useState(false)
  const [requestReason, setRequestReason] = useState(CANCELLATION_REASONS[0].value)
  const [requestNotes, setRequestNotes] = useState('')
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false)

  if (!transaction) return null

  const isAdmin = currentUser?.role === 'admin'
  const isManager = currentUser?.role === 'manager'

  const formatDateTime = (timestamp) => {
    const date = new Date(timestamp)
    return date.toLocaleString('en-KE', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
  }

  const formatBusinessDayDateTime = (timestamp) => {
    const actualDate = new Date(timestamp)
    const businessDayStr = getBusinessDayForTimestamp(timestamp) // Returns YYYY-MM-DD string
    
    // Convert business day string to Date object for formatting
    let businessDayDate = null
    if (businessDayStr) {
      const [year, month, day] = businessDayStr.split('-').map(Number)
      businessDayDate = new Date(year, month - 1, day)
    }

    // Format business day date
    const businessDayFormatted = businessDayDate ? businessDayDate.toLocaleDateString('en-KE', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }) : null

    // Format time from actual timestamp
    const timeStr = actualDate.toLocaleTimeString('en-KE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })

    // If business day is different from actual date, show both
    const actualDateStr = actualDate.toLocaleDateString('en-KE', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })

    if (businessDayFormatted && businessDayFormatted !== actualDateStr) {
      return `${businessDayFormatted} at ${timeStr} (actual: ${actualDateStr})`
    }

    return `${actualDateStr} at ${timeStr}`
  }

  const getPaymentMethodLabel = (method) => {
    switch(method) {
      case 'mpesa': return 'M-Pesa'
      case 'credit': return 'Credit'
      case 'cash': return 'Cash'
      case 'split': return 'Split Payment'
      default: return method || 'Cash'
    }
  }

  const handleCancelTransaction = async () => {
    if (!onCancel) {
      toast.error('Not Available', {
        description: 'Transaction cancellation is not available'
      })
      return
    }

    // Show confirmation dialog
    setShowCancelConfirmDialog(true)
  }

  const handleConfirmCancel = async () => {
    setShowCancelConfirmDialog(false)
    setIsCancelling(true)
    try {
      await onCancel(transaction)
      // Close modal after successful cancellation
      onClose()
    } catch (error) {
      console.error('Error cancelling transaction:', error)
      toast.error('Cancellation Failed', {
        description: 'Failed to cancel transaction. Please try again.',
        duration: 5000
      })
    } finally {
      setIsCancelling(false)
    }
  }

  // Admin/manager: can cancel immediately or approve a pending cancellation. Cashier: can only request cancellation.
  const isPendingCancellation = transaction.paymentStatus === 'pending_cancellation'
  const isCompletedOrPending = transaction.paymentStatus === 'completed' || transaction.paymentStatus === 'pending' || !transaction.paymentStatus
  const canCancelImmediately = (isAdmin || isManager) && transaction.paymentStatus !== 'cancelled'
  const canRequestCancellation = !isAdmin && !isManager && isCompletedOrPending && onRequestCancellation
  const canApproveCancellation = (isAdmin || isManager) && isPendingCancellation && onCancel
  const canCancel = canCancelImmediately || canApproveCancellation

  // Debug logging for cancellation button visibility
  console.log('🔍 Cancellation Button Debug:', {
    transactionId: transaction.id?.substring(0, 8),
    paymentStatus: transaction.paymentStatus,
    userRole: currentUser?.role,
    isAdmin,
    isManager,
    isPendingCancellation,
    isCompletedOrPending,
    canCancelImmediately,
    canRequestCancellation,
    canApproveCancellation,
    canCancel,
    hasOnRequestCancellation: !!onRequestCancellation
  })

  const handleRequestCancellationSubmit = async () => {
    if (!onRequestCancellation) return
    setIsSubmittingRequest(true)
    try {
      await onRequestCancellation(transaction, { reason: requestReason, notes: requestNotes.trim() })
      setShowRequestCancelDialog(false)
      setRequestReason(CANCELLATION_REASONS[0].value)
      setRequestNotes('')
      onClose()
    } catch (err) {
      // Error already toasted in parent
    } finally {
      setIsSubmittingRequest(false)
    }
  }

  const handlePrintReceipt = () => {
    // Only allow printing receipts for completed transactions (not cancelled or pending cancellation)
    if (transaction.paymentStatus === 'cancelled' || transaction.paymentStatus === 'pending_cancellation') {
      toast.error('Cannot Print Receipt', {
        description: 'Receipts cannot be printed for cancelled or pending-cancellation transactions.'
      })
      return
    }
    console.log('Print Receipt clicked, showing receipt modal', { transaction, items: transaction.items })
    setShowReceipt(true)
  }

  const handleCloseReceipt = () => {
    setShowReceipt(false)
  }

  // Prepare cashier info for receipt
  const receiptCashier = transaction.cashier ? { name: transaction.cashier } : currentUser

  return (
    <>
      {showReceipt && (
        <ReceiptModal
          items={transaction.items || []}
          subtotal={transaction.subtotal || 0}
          discount={transaction.discount || 0}
          total={transaction.total || 0}
          paymentMethod={transaction.paymentMethod || 'cash'}
          splitPayment={transaction.splitPayment}
          onClose={handleCloseReceipt}
          onNewSale={handleCloseReceipt}
          currentUser={receiptCashier}
          transactionTimestamp={transaction.timestamp}
        />
      )}
      <div className={`fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm ${showReceipt ? 'opacity-30 pointer-events-none' : ''}`}>
        <div className="bg-card rounded-lg shadow-2xl max-w-2xl w-full border-2 border-border relative max-h-[90vh] flex flex-col">
        <button
          onClick={onClose}
          className="absolute top-3 right-3 z-10 w-7 h-7 flex items-center justify-center rounded-lg bg-muted/50 hover:bg-destructive/20 text-muted-foreground hover:text-destructive transition-colors"
          title="Close"
          aria-label="Close modal"
        >
          <span className="text-xl font-bold" aria-hidden="true">×</span>
        </button>
        
        <div className="p-6 border-b-2 border-border bg-primary/5 shrink-0">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-2xl font-bold text-foreground">Transaction Details</h2>
            <div className="flex items-center gap-2 flex-wrap">
              {transaction.paymentStatus === 'cancelled' && (
                <div className="px-3 py-1 rounded-full bg-destructive/20 border border-destructive">
                  <span className="text-sm font-semibold text-destructive">
                    CANCELLED
                  </span>
                </div>
              )}
              {transaction.paymentStatus === 'pending_cancellation' && (
                <div className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500">
                  <span className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                    Waiting for approval
                  </span>
                </div>
              )}
              <div className="px-3 py-1 rounded-full bg-primary/20 border border-primary">
                <span className="text-sm font-semibold text-primary">
                  {getPaymentMethodLabel(transaction.paymentMethod)}
                </span>
              </div>
            </div>
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">
              Transaction ID: <span className="font-mono font-semibold text-foreground">{transaction.id}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              Date: <span className="font-semibold text-foreground">{formatBusinessDayDateTime(transaction.timestamp)}</span>
            </p>
            {/* Split Payment Breakdown */}
            {transaction.paymentMethod === 'split' && transaction.splitPayment && (
              <div className="mt-2 p-3 rounded-lg bg-primary/10 border border-primary/30">
                <p className="text-sm font-semibold text-foreground mb-2">Payment Breakdown:</p>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <span className="text-muted-foreground">Cash:</span>
                  <span className="font-semibold text-foreground">{BUSINESS_INFO.currency} {transaction.splitPayment.cashAmount?.toLocaleString()}</span>
                  <span className="text-muted-foreground">M-Pesa:</span>
                  <span className="font-semibold text-foreground">{BUSINESS_INFO.currency} {transaction.splitPayment.mpesaAmount?.toLocaleString()}</span>
                  {transaction.splitPayment.mpesaCode && (
                    <>
                      <span className="text-muted-foreground">M-Pesa Ref:</span>
                      <span className="font-mono text-foreground">{transaction.splitPayment.mpesaCode}</span>
                    </>
                  )}
                  {transaction.splitPayment.change > 0 && (
                    <>
                      <span className="text-muted-foreground">Change Given:</span>
                      <span className="font-semibold text-foreground">{BUSINESS_INFO.currency} {transaction.splitPayment.change?.toLocaleString()}</span>
                    </>
                  )}
                </div>
              </div>
            )}
            {transaction.cancelledAt && (
              <div className="mt-2 p-3 rounded-lg bg-destructive/10 border border-destructive/30">
                <p className="text-sm text-destructive">
                  <span className="font-semibold">Cancelled:</span> {formatDateTime(transaction.cancelledAt)}
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  Approved by: <span className="font-semibold text-foreground">
                    {transaction.cancelledBy || 'Admin'} 
                    {transaction.cancelledByRole && ` (${transaction.cancelledByRole.charAt(0).toUpperCase() + transaction.cancelledByRole.slice(1)})`}
                  </span>
                </p>
              </div>
            )}
            {transaction.paymentStatus === 'pending_cancellation' && transaction.cancellationRequestedAt && (
              <div className="mt-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30">
                <p className="text-sm text-foreground">
                  Cancellation requested by <span className="font-semibold">{transaction.cancellationRequestedBy || 'Cashier'}</span> at {formatDateTime(transaction.cancellationRequestedAt)}
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  Reason: <span className="font-semibold text-foreground">{transaction.cancellationReason || '—'}</span>
                </p>
                {transaction.cancellationNotes && (
                  <p className="text-sm text-muted-foreground mt-1">
                    Notes: {transaction.cancellationNotes}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1 min-h-0" role="region" aria-label="Transaction details" tabIndex={0}>
          <div className="mb-6">
            <h3 className="text-lg font-bold text-foreground mb-3 flex items-center gap-2">
              <span>🛒</span>
              <span>Items Purchased</span>
            </h3>
            <div className="space-y-2">
              {transaction.items && transaction.items.length > 0 ? (
                transaction.items.map((item, index) => (
                  <div key={index} className="flex justify-between items-start p-3 bg-muted/40 rounded-lg border border-border/50">
                    <div className="flex-1">
                      <p className="font-semibold text-foreground">{item.name}</p>
                      <p className="text-sm text-muted-foreground">
                        SKU: {item.sku}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {item.quantity} × {BUSINESS_INFO.currency} {item.price.toLocaleString()}
                      </p>
                    </div>
                    <p className="font-bold text-foreground text-lg">
                      {BUSINESS_INFO.currency} {(item.price * item.quantity).toLocaleString()}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground text-sm italic">No item details available</p>
              )}
            </div>
          </div>

          <div className="border-t-2 border-border pt-4">
            <h3 className="text-lg font-bold text-foreground mb-3 flex items-center gap-2">
              <span>💰</span>
              <span>Payment Summary</span>
            </h3>
            <div className="space-y-2 bg-muted/40 rounded-lg p-4 border border-border/50">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal:</span>
                <span className="text-foreground font-semibold">
                  {BUSINESS_INFO.currency} {(transaction.subtotal ?? 0).toLocaleString()}
                </span>
              </div>
              {transaction.discount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Discount ({transaction.discount}%):</span>
                  <span className="text-destructive font-semibold">
                    - {BUSINESS_INFO.currency} {(transaction.discountAmount ?? 0).toLocaleString()}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-bold text-lg pt-2 border-t border-border">
                <span className="text-foreground">Total Paid:</span>
                <span className="text-primary">{BUSINESS_INFO.currency} {transaction.total.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-sm pt-2 border-t border-border">
                <span className="text-muted-foreground">Payment Method:</span>
                <span className="text-foreground font-semibold capitalize">
                  {getPaymentMethodLabel(transaction.paymentMethod)}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Total Items:</span>
                <span className="text-foreground font-semibold">
                  {transaction.itemCount || transaction.items?.reduce((sum, item) => sum + item.quantity, 0) || 0}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="p-4 border-t-2 border-border bg-muted/20 shrink-0">
          <div className="flex gap-3">
            {canCancel && (
              <button
                onClick={handleCancelTransaction}
                disabled={isCancelling}
                className="flex-1 px-5 py-3 bg-destructive hover:bg-destructive/90 text-white font-bold rounded-lg transition-all shadow-xl hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isCancelling ? 'Processing...' : (canApproveCancellation ? 'Approve Cancellation' : 'Cancel Transaction')}
              </button>
            )}
            {canRequestCancellation && (
              <button
                onClick={() => setShowRequestCancelDialog(true)}
                className="flex-1 px-5 py-3 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg transition-all shadow-xl hover:scale-[1.02] active:scale-[0.98]"
              >
                Request Cancellation
              </button>
            )}
            {transaction.paymentStatus !== 'cancelled' && transaction.paymentStatus !== 'pending_cancellation' && (
              <button
                onClick={handlePrintReceipt}
                className="flex-1 px-5 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition-all shadow-xl hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="6 9 6 2 18 2 18 9" />
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                  <rect x="6" y="14" width="12" height="8" />
                </svg>
                Print Receipt
              </button>
            )}
            <button
              onClick={onClose}
              className="flex-1 px-5 py-3 bg-primary hover:bg-primary/90 text-primary-foreground font-bold rounded-lg transition-all shadow-xl hover:scale-[1.02] active:scale-[0.98]"
            >
              Close
            </button>
          </div>
        </div>
        </div>
      </div>

      {/* Request cancellation dialog (cashier) */}
      {showRequestCancelDialog && (
        <div className="absolute inset-0 flex items-center justify-center p-4 bg-black/50 rounded-lg z-60" onClick={(e) => e.target === e.currentTarget && setShowRequestCancelDialog(false)}>
          <div className="bg-card border-2 border-border rounded-lg shadow-2xl max-w-md w-full p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-foreground mb-4">Request cancellation</h3>
            <p className="text-sm text-muted-foreground mb-4">
              An admin will review and approve. Stock and payment stay unchanged until then.
            </p>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">Reason</label>
                <select
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg bg-background text-foreground"
                >
                  {CANCELLATION_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">Notes (optional)</label>
                <textarea
                  value={requestNotes}
                  onChange={(e) => setRequestNotes(e.target.value)}
                  placeholder="e.g. Remove Konyagi, keep 2 Tuskers"
                  rows={3}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg bg-background text-foreground resize-none"
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowRequestCancelDialog(false)}
                className="flex-1 px-4 py-2 border-2 border-border rounded-lg font-semibold text-foreground hover:bg-muted/50"
              >
                Back
              </button>
              <button
                onClick={handleRequestCancellationSubmit}
                disabled={isSubmittingRequest}
                className="flex-1 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg disabled:opacity-50"
              >
                {isSubmittingRequest ? 'Submitting...' : 'Confirm request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Transaction Confirmation Dialog */}
      <AlertDialog open={showCancelConfirmDialog} onOpenChange={setShowCancelConfirmDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel Transaction?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <div className="text-sm space-y-1">
                  <p><strong>Transaction ID:</strong> {transaction?.id || 'Unknown'}</p>
                  <p><strong>Amount:</strong> {BUSINESS_INFO.currency} {(transaction?.total ?? 0).toLocaleString()}</p>
                  <p><strong>Payment Method:</strong> {getPaymentMethodLabel(transaction?.paymentMethod)}</p>
                </div>
                <div className="border-t pt-3">
                  <p className="font-semibold mb-2">This will:</p>
                  <ul className="list-disc list-inside space-y-1 text-sm">
                    <li>Restore inventory quantities (add items back to stock)</li>
                    <li>Mark the transaction as cancelled</li>
                    {transaction?.paymentMethod === 'credit' && (
                      <>
                        <li>Reverse customer balance and loan amount</li>
                        <li>Remove related expense entries</li>
                      </>
                    )}
                  </ul>
                </div>
                <p className="text-destructive font-semibold">⚠️ This action cannot be undone!</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmCancel} className="bg-destructive hover:bg-destructive/90">
              Confirm Cancellation
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
