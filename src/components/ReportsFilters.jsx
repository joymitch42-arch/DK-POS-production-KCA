"use client"

import { useState } from "react"

export default function ReportsFilters({ onDateRangeChange, onPaymentMethodChange, onCustomDateRangeChange }) {
  const [dateRange, setDateRange] = useState("today")
  const [paymentMethod, setPaymentMethod] = useState("all")
  const [customStartDate, setCustomStartDate] = useState("")
  const [customEndDate, setCustomEndDate] = useState("")

  const handleDateRangeChange = (value) => {
    setDateRange(value)
    if (onDateRangeChange) onDateRangeChange(value)
  }

  const handlePaymentMethodChange = (value) => {
    setPaymentMethod(value)
    if (onPaymentMethodChange) onPaymentMethodChange(value)
  }

  const handleCustomStartDateChange = (value) => {
    setCustomStartDate(value)
    if (onCustomDateRangeChange) onCustomDateRangeChange(value, customEndDate)
  }

  const handleCustomEndDateChange = (value) => {
    setCustomEndDate(value)
    if (onCustomDateRangeChange) onCustomDateRangeChange(customStartDate, value)
  }

  return (
    <div className="bg-card border-2 border-border rounded-lg p-6 shadow-sm">
      <h3 className="text-lg font-bold text-foreground mb-4">Report Filters</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-semibold text-foreground mb-2">Date Range</label>
          <select
            value={dateRange}
            onChange={(e) => handleDateRangeChange(e.target.value)}
            className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
          >
            <option value="today">📅 Today</option>
            <option value="week">📊 Last 7 Days</option>
            <option value="month">📈 Last 30 Days</option>
            <option value="custom">🗓️ Custom Range</option>
          </select>
          <p className="text-xs text-muted-foreground mt-1">
            {dateRange === 'today' && 'Sales from start of today'}
            {dateRange === 'week' && 'Sales from last 7 days'}
            {dateRange === 'month' && 'Sales from last 30 days'}
            {dateRange === 'custom' && 'Sales from custom date range'}
          </p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-foreground mb-2">Payment Method</label>
          <select
            value={paymentMethod}
            onChange={(e) => handlePaymentMethodChange(e.target.value)}
            className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
          >
            <option value="all">💳 All Payment Methods</option>
            <option value="cash">💵 Cash Only</option>
            <option value="mpesa">📱 M-Pesa Only</option>
            <option value="split">💳 Split Payment Only</option>
          </select>
        </div>
      </div>

      {/* Custom Date Range Inputs */}
      {dateRange === 'custom' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 pt-4 border-t border-border">
          <div>
            <label className="block text-sm font-semibold text-foreground mb-2">
              Start Date
            </label>
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => handleCustomStartDateChange(e.target.value)}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-foreground mb-2">
              End Date
            </label>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => handleCustomEndDateChange(e.target.value)}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary bg-background text-foreground font-medium"
            />
          </div>
        </div>
      )}
    </div>
  )
}
