"use client"

import { useState, useMemo, useEffect } from "react"
import TransactionDetailsModal from "./TransactionDetailsModal"
import { getBusinessDayStart } from "../utils/businessDay"

export default function RecentTransactions({ transactions, fullTransactions = [], activeShift = null }) {
  const [selectedTransaction, setSelectedTransaction] = useState(null)
  const [timeFilter, setTimeFilter] = useState('recent') // Will be updated by useEffect when activeShift loads
  const [isExpanded, setIsExpanded] = useState(false)
  const [hasSetShiftDefault, setHasSetShiftDefault] = useState(false)

  // Update filter when activeShift becomes available (loads asynchronously)
  useEffect(() => {
    if (activeShift && !hasSetShiftDefault) {
      setTimeFilter('shift')
      setHasSetShiftDefault(true)
    }
  }, [activeShift, hasSetShiftDefault])

  // Filter transactions by time
  const filteredTransactions = useMemo(() => {
    if (timeFilter === 'recent') {
      return transactions.slice(0, 5) // Show only last 5 by default
    }

    // Filter by active shift
    if (timeFilter === 'shift' && activeShift) {
      const shiftStart = new Date(activeShift.sessionStartTime).getTime()
      const shiftEnd = activeShift.sessionEndTime 
        ? new Date(activeShift.sessionEndTime).getTime() 
        : Date.now()
      
      // Filter full transactions by shift time, then map back to display format
      const shiftTxIds = fullTransactions
        .filter(tx => {
          const txTime = new Date(tx.timestamp).getTime()
          return txTime >= shiftStart && txTime <= shiftEnd
        })
        .map(tx => tx.id)
      
      return transactions.filter(tx => shiftTxIds.includes(tx.id))
    }

    const now = Date.now()
    let cutoffTime

    switch (timeFilter) {
      case '1hr':
        cutoffTime = now - (60 * 60 * 1000) // 1 hour ago
        break
      case '2hrs':
        cutoffTime = now - (2 * 60 * 60 * 1000) // 2 hours ago
        break
      case 'today':
        const today = getBusinessDayStart()
        cutoffTime = today.getTime()
        break
      case 'all':
        return transactions // Show all
      default:
        return transactions.slice(0, 5)
    }

    return transactions.filter(tx => {
      // Parse time from "5 min ago", "2h ago", etc.
      const timeParts = tx.time.match(/(\d+)\s*(min|h|d)/)
      if (!timeParts) return true // Include "Just now"

      const value = parseInt(timeParts[1])
      const unit = timeParts[2]

      let txTime = now
      if (unit === 'min') txTime = now - (value * 60 * 1000)
      else if (unit === 'h') txTime = now - (value * 60 * 60 * 1000)
      else if (unit === 'd') txTime = now - (value * 24 * 60 * 60 * 1000)

      return txTime >= cutoffTime
    })
  }, [transactions, timeFilter, activeShift, fullTransactions])

  const displayTransactions = isExpanded ? filteredTransactions : filteredTransactions.slice(0, 5)

  const handleTransactionClick = (tx) => {
    // Find the full transaction data from storage
    const fullTx = fullTransactions.find(t => t.id === tx.id)
    if (fullTx) {
      setSelectedTransaction(fullTx)
    } else {
      // Fallback to display data if full transaction not found
      setSelectedTransaction({
        ...tx,
        items: [],
        paymentMethod: tx.type?.toLowerCase() === 'm-pesa' ? 'mpesa' : 'cash',
        total: tx.amount,
        subtotal: tx.amount,
        discount: 0,
        discountAmount: 0,
        itemCount: tx.items || 0,
        timestamp: new Date().toISOString()
      })
    }
  }

  return (
    <>
      <div className="bg-card border border-border rounded-lg shadow-[0_4px_20px_-4px_rgba(0,0,0,0.1)] flex flex-col max-h-150">
        {/* Header with Time Filters */}
        <div className="p-6 pb-4 border-b border-border shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold text-foreground">Recent Transactions</h2>
            {/* Show shift time range when shift filter is active */}
            {timeFilter === 'shift' && activeShift && (
              <span className="text-xs font-medium px-2 py-1 bg-amber-500/20 text-amber-700 dark:text-amber-400 rounded-full">
                {new Date(activeShift.sessionStartTime).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })} - Now
              </span>
            )}
          </div>
          
          {/* Time Filter Pills */}
          <div className="flex flex-wrap gap-2">
            {[
              // Show "My Shift" first when there's an active shift
              ...(activeShift ? [{ id: 'shift', label: '⏰ My Shift', color: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30' }] : []),
              { id: 'recent', label: '📌 Last 5', color: 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30' },
              { id: '1hr', label: '🕐 1 Hour', color: 'bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/30' },
              { id: '2hrs', label: '🕑 2 Hours', color: 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/30' },
              { id: 'today', label: '📅 Today', color: 'bg-orange-500/10 text-orange-700 dark:text-orange-400 border-orange-500/30' },
              { id: 'all', label: '📊 All', color: 'bg-gray-500/10 text-gray-700 dark:text-gray-400 border-gray-500/30' }
            ].map(filter => (
              <button
                key={filter.id}
                onClick={() => {
                  setTimeFilter(filter.id)
                  setIsExpanded(filter.id !== 'recent')
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-full border-2 transition-all ${
                  timeFilter === filter.id
                    ? filter.color + ' shadow-md scale-105'
                    : 'bg-muted/50 text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
          
          {/* Show filtered transaction count */}
          <div className="mt-2 text-xs text-muted-foreground">
            Showing {filteredTransactions.length} transaction{filteredTransactions.length !== 1 ? 's' : ''}
            {timeFilter === 'shift' && activeShift && (
              <span> from current shift {activeShift.sessionStartTime && `(started ${new Date(activeShift.sessionStartTime).toLocaleDateString('en-KE', { month: 'short', day: 'numeric' })})`}</span>
            )}
          </div>
        </div>

        {/* Transactions List with Fixed Height */}
        <div className="flex-1 overflow-y-auto p-6 pt-4 scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent">
          <div className="space-y-3">
            {displayTransactions.length > 0 ? (
              displayTransactions.map((tx) => (
                <div
                  key={tx.id}
                  onClick={() => handleTransactionClick(tx)}
                  className="flex items-center justify-between p-4 bg-muted/40 rounded-lg hover:bg-muted/60 transition-all cursor-pointer border border-border/50 hover:border-primary/50 hover:shadow-md"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      handleTransactionClick(tx)
                    }
                  }}
                >
                  <div className="flex-1 flex items-center">
                    <div className="flex-1">
                      <p className="font-semibold text-foreground">{tx.type}</p>
                      <p className="text-sm text-muted-foreground">
                        {tx.items} items • {tx.time}
                        {tx.cashier && <span> • by {tx.cashier}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="text-lg font-bold text-primary">KES {(tx.amount ?? 0).toLocaleString()}</p>
                    <span className="text-muted-foreground">›</span>
                  </div>
                </div>
              ))
            ) : (
              <div className="text-center py-8">
                <p className="text-muted-foreground">No transactions in this period</p>
              </div>
            )}
          </div>
        </div>

        {/* View All / Show Less Toggle */}
        {filteredTransactions.length > 5 && timeFilter === 'recent' && (
          <div className="p-4 border-t border-border shrink-0 bg-muted/20">
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="w-full px-4 py-2 text-sm font-semibold text-primary hover:text-primary/80 transition-colors flex items-center justify-center gap-2"
            >
              {isExpanded ? (
                <>
                  <span>Show Less</span>
                  <span className="text-lg">↑</span>
                </>
              ) : (
                <>
                  <span>View All ({filteredTransactions.length} total)</span>
                  <span className="text-lg">↓</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {selectedTransaction && (
        <TransactionDetailsModal
          transaction={selectedTransaction}
          onClose={() => setSelectedTransaction(null)}
        />
      )}
    </>
  )
}
