"use client"

import { useState, useEffect, useRef } from "react"
import { formatKES } from "../utils/pricing"

export default function SplitPaymentModal({ total, onComplete, onClose }) {
  const [cashAmount, setCashAmount] = useState("")
  const [mpesaCode, setMpesaCode] = useState("")
  const [step, setStep] = useState(1) // 1: Enter amounts, 2: Enter M-Pesa code or show change, 3: Confirm
  const [change, setChange] = useState(0)
  const cashInputRef = useRef(null)
  const mpesaInputRef = useRef(null)

  // Calculate M-Pesa amount from cash amount
  const parsedCashAmount = parseFloat(cashAmount) || 0
  const mpesaAmount = Math.max(0, total - parsedCashAmount)
  
  // Calculate change if cash amount exceeds the needed cash portion
  const actualCashPaid = parsedCashAmount
  const actualMpesaPaid = mpesaAmount

  useEffect(() => {
    if (cashInputRef.current && step === 1) {
      cashInputRef.current.focus()
    }
    if (mpesaInputRef.current && step === 2 && mpesaAmount > 0) {
      mpesaInputRef.current.focus()
    }
  }, [step, mpesaAmount])

  const handleCashAmountChange = (e) => {
    const value = e.target.value
    // Allow empty string or valid numbers
    if (value === "" || (!isNaN(parseFloat(value)) && parseFloat(value) >= 0)) {
      setCashAmount(value)
    }
  }

  const handleQuickCash = (amount) => {
    setCashAmount(amount.toString())
  }

  const handleProceedToStep2 = () => {
    if (parsedCashAmount < 0) {
      return
    }
    
    if (parsedCashAmount > total) {
      // All cash payment with change
      setChange(parsedCashAmount - total)
    }
    
    setStep(2)
  }

  const handleComplete = () => {
    // Calculate final amounts
    const finalCashAmount = Math.min(parsedCashAmount, total)
    const finalMpesaAmount = Math.max(0, total - finalCashAmount)
    const finalChange = Math.max(0, parsedCashAmount - total)
    
    onComplete({
      paymentMethod: 'split',
      splitPayment: {
        cashAmount: finalCashAmount,
        mpesaAmount: finalMpesaAmount,
        mpesaCode: finalMpesaAmount > 0 ? mpesaCode : null,
        cashReceived: parsedCashAmount,
        change: finalChange
      }
    })
  }

  const handleKeyPress = (e) => {
    if (e.key === "Enter") {
      if (step === 1 && parsedCashAmount >= 0) {
        handleProceedToStep2()
      } else if (step === 2 && (mpesaAmount === 0 || mpesaCode.length >= 10)) {
        handleComplete()
      }
    }
  }

  const isStep1Valid = parsedCashAmount >= 0 && parsedCashAmount <= total * 2 // Allow up to 2x for change
  const isStep2Valid = mpesaAmount === 0 || mpesaCode.length >= 10

  // Quick amounts for cash
  const quickAmounts = [
    { label: "None", value: 0 },
    { label: "500", value: 500 },
    { label: "1000", value: 1000 },
    { label: "2000", value: 2000 },
    { label: "Half", value: Math.round(total / 2) },
    { label: "Full", value: total },
  ]

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
      <div className="bg-card rounded-lg shadow-2xl max-w-md w-full border-2 border-border relative max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 p-6 border-b-2 border-border bg-linear-to-r from-purple-600 to-blue-500 z-10">
          <button
            onClick={onClose}
            className="absolute top-3 right-3 w-7 h-7 flex items-center justify-center rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors"
            title="Close"
          >
            <span className="text-xl font-bold">×</span>
          </button>
          <h2 className="text-2xl font-bold text-white text-center">💳 Split Payment</h2>
          <p className="text-sm text-white/90 text-center mt-1">Pay with both Cash and M-Pesa</p>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6">
          {/* Total Amount */}
          <div className="bg-muted/50 border-2 border-border rounded-lg p-4">
            <p className="text-sm text-muted-foreground mb-1">Total Amount Due</p>
            <p className="text-3xl font-bold text-foreground">{formatKES(total)}</p>
          </div>

          {step === 1 && (
            <>
              {/* Cash Amount Input */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  💵 Cash Amount
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-bold text-muted-foreground">
                    KES
                  </span>
                  <input
                    ref={cashInputRef}
                    type="number"
                    value={cashAmount}
                    onChange={handleCashAmountChange}
                    onKeyPress={handleKeyPress}
                    placeholder="0"
                    className="w-full pl-20 pr-4 py-4 text-3xl font-bold border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-purple-500 bg-card text-foreground text-right"
                    min="0"
                    step="0.01"
                  />
                </div>
              </div>

              {/* Quick Cash Buttons */}
              <div className="grid grid-cols-3 gap-2">
                {quickAmounts.map((amt) => (
                  <button
                    key={amt.label}
                    onClick={() => handleQuickCash(amt.value)}
                    className={`px-3 py-2 rounded-lg font-semibold transition-colors text-sm ${
                      parsedCashAmount === amt.value
                        ? "bg-purple-500 text-white"
                        : "bg-muted hover:bg-muted/80 text-foreground"
                    }`}
                  >
                    {amt.label === "Half" || amt.label === "Full" || amt.label === "None"
                      ? amt.label
                      : formatKES(amt.value).replace("KES ", "")}
                  </button>
                ))}
              </div>

              {/* Payment Split Preview */}
              <div className="bg-linear-to-r from-green-500/10 to-blue-500/10 border-2 border-green-500/30 rounded-lg p-4 space-y-3">
                <h3 className="font-bold text-foreground text-center">Payment Split Preview</h3>
                <div className="flex justify-between items-center">
                  <span className="flex items-center gap-2">
                    <span className="text-xl">💵</span>
                    <span className="font-semibold text-foreground">Cash:</span>
                  </span>
                  <span className="text-lg font-bold text-green-600 dark:text-green-400">
                    {formatKES(Math.min(parsedCashAmount, total))}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="flex items-center gap-2">
                    <span className="text-xl">📱</span>
                    <span className="font-semibold text-foreground">M-Pesa:</span>
                  </span>
                  <span className="text-lg font-bold text-blue-600 dark:text-blue-400">
                    {formatKES(mpesaAmount)}
                  </span>
                </div>
                {parsedCashAmount > total && (
                  <div className="flex justify-between items-center pt-2 border-t border-border">
                    <span className="flex items-center gap-2">
                      <span className="text-xl">💰</span>
                      <span className="font-semibold text-foreground">Change:</span>
                    </span>
                    <span className="text-lg font-bold text-orange-600 dark:text-orange-400">
                      {formatKES(parsedCashAmount - total)}
                    </span>
                  </div>
                )}
              </div>

              {/* Proceed Button */}
              <button
                onClick={handleProceedToStep2}
                disabled={!isStep1Valid || parsedCashAmount === ""}
                className="w-full px-6 py-4 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-400 text-white font-bold rounded-lg transition-all shadow-lg disabled:cursor-not-allowed text-lg"
              >
                {mpesaAmount > 0 ? "Continue to M-Pesa →" : "Complete Payment ✓"}
              </button>
            </>
          )}

          {step === 2 && (
            <>
              {/* Payment Summary */}
              <div className="bg-linear-to-r from-green-500/10 to-blue-500/10 border-2 border-green-500/30 rounded-lg p-4 space-y-3">
                <h3 className="font-bold text-foreground text-center">Payment Summary</h3>
                <div className="flex justify-between items-center">
                  <span className="flex items-center gap-2">
                    <span className="text-xl">💵</span>
                    <span className="font-semibold text-foreground">Cash:</span>
                  </span>
                  <span className="text-lg font-bold text-green-600 dark:text-green-400">
                    {formatKES(Math.min(parsedCashAmount, total))}
                  </span>
                </div>
                {mpesaAmount > 0 && (
                  <div className="flex justify-between items-center">
                    <span className="flex items-center gap-2">
                      <span className="text-xl">📱</span>
                      <span className="font-semibold text-foreground">M-Pesa:</span>
                    </span>
                    <span className="text-lg font-bold text-blue-600 dark:text-blue-400">
                      {formatKES(mpesaAmount)}
                    </span>
                  </div>
                )}
                {parsedCashAmount > total && (
                  <div className="flex justify-between items-center pt-2 border-t border-border">
                    <span className="flex items-center gap-2">
                      <span className="text-xl">💰</span>
                      <span className="font-semibold text-foreground">Change to Give:</span>
                    </span>
                    <span className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                      {formatKES(parsedCashAmount - total)}
                    </span>
                  </div>
                )}
              </div>

              {/* M-Pesa Code Input (only if mpesa amount > 0) */}
              {mpesaAmount > 0 && (
                <div>
                  <label className="block text-sm font-semibold text-foreground mb-2">
                    📱 M-Pesa Confirmation Code
                  </label>
                  <input
                    ref={mpesaInputRef}
                    type="text"
                    value={mpesaCode}
                    onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
                    onKeyPress={handleKeyPress}
                    placeholder="e.g., SYD123456XY"
                    maxLength="10"
                    className="w-full px-4 py-3 bg-input border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-foreground text-center text-lg tracking-widest placeholder:text-muted-foreground"
                    autoFocus
                  />
                  <p className="text-xs text-muted-foreground mt-1 text-center">
                    Enter the 10-character M-Pesa confirmation code
                  </p>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex gap-3">
                <button
                  onClick={() => setStep(1)}
                  className="flex-1 px-4 py-3 border-2 border-border text-foreground bg-muted/50 hover:bg-muted font-semibold rounded-lg transition-colors"
                >
                  ← Back
                </button>
                <button
                  onClick={handleComplete}
                  disabled={!isStep2Valid}
                  className="flex-1 px-4 py-3 bg-[#2C1810] hover:bg-[#3D2318] disabled:bg-gray-400 text-white font-bold rounded-lg transition-all disabled:cursor-not-allowed"
                >
                  Complete ✓
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
