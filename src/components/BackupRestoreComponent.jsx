"use client"

import { useState, useRef } from "react"
import { Download, Upload, FileSpreadsheet, AlertCircle, CheckCircle2 } from "lucide-react"
import { convertToCSV, downloadCSV } from "../utils/csvExport"

export default function BackupRestoreComponent({ data, currentUser, onImportSuccess }) {
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [importError, setImportError] = useState(null)
  const [importSuccess, setImportSuccess] = useState(null)
  const fileInputRef = useRef(null)

  /**
   * Export data type to CSV
   */
  const handleExportCSV = (type) => {
    setExporting(true)
    setImportError(null)
    setImportSuccess(null)

    try {
      let csvData = []
      let headers = []
      let filename = ''

      const timestamp = new Date().toISOString().split('T')[0]

      switch (type) {
        case 'inventory':
          csvData = data?.inventory || []
          headers = [
            { key: 'id', label: 'ID' },
            { key: 'name', label: 'Product Name' },
            { key: 'category', label: 'Category' },
            { key: 'quantity', label: 'Quantity' },
            { key: 'price', label: 'Price (KES)' },
            { key: 'barcode', label: 'Barcode' },
            { key: 'minStock', label: 'Min Stock' },
            { key: 'reorderPoint', label: 'Reorder Point' },
            { key: 'supplier', label: 'Supplier' },
            { key: 'createdAt', label: 'Created At' },
            { key: 'updatedAt', label: 'Updated At' },
          ]
          filename = `inventory_${timestamp}.csv`
          break

        case 'transactions':
          csvData = data?.transactions || []
          headers = [
            { key: 'id', label: 'Transaction ID' },
            { key: 'date', label: 'Date' },
            { key: 'items', label: 'Items (JSON)' },
            { key: 'total', label: 'Total (KES)' },
            { key: 'paymentMethod', label: 'Payment Method' },
            { key: 'cashierId', label: 'Cashier ID' },
            { key: 'cashierName', label: 'Cashier Name' },
            { key: 'customerName', label: 'Customer Name' },
            { key: 'customerPhone', label: 'Customer Phone' },
            { key: 'creditBalance', label: 'Credit Balance' },
            { key: 'amountPaid', label: 'Amount Paid' },
          ]
          // Convert items array to JSON string for CSV
          csvData = csvData.map(t => ({
            ...t,
            items: JSON.stringify(t.items || [])
          }))
          filename = `transactions_${timestamp}.csv`
          break

        case 'expenses':
          csvData = data?.expenses || []
          headers = [
            { key: 'id', label: 'Expense ID' },
            { key: 'date', label: 'Date' },
            { key: 'category', label: 'Category' },
            { key: 'description', label: 'Description' },
            { key: 'amount', label: 'Amount (KES)' },
            { key: 'paymentMethod', label: 'Payment Method' },
            { key: 'type', label: 'Type' },
            { key: 'userId', label: 'User ID' },
          ]
          filename = `expenses_${timestamp}.csv`
          break

        case 'customers':
          csvData = data?.customers || []
          headers = [
            { key: 'id', label: 'Customer ID' },
            { key: 'name', label: 'Name' },
            { key: 'phone', label: 'Phone' },
            { key: 'email', label: 'Email' },
            { key: 'creditLimit', label: 'Credit Limit' },
            { key: 'currentBalance', label: 'Current Balance' },
            { key: 'createdAt', label: 'Created At' },
          ]
          filename = `customers_${timestamp}.csv`
          break

        default:
          throw new Error(`Unknown export type: ${type}`)
      }

      if (csvData.length === 0) {
        setImportError(`No ${type} data to export`)
        setTimeout(() => setImportError(null), 5000)
        setExporting(false)
        return
      }

      const csvContent = convertToCSV(csvData, headers)
      downloadCSV(csvContent, filename)

      setImportSuccess(`✅ Successfully exported ${csvData.length} ${type} records`)
      setTimeout(() => setImportSuccess(null), 5000)
    } catch (error) {
      console.error('Export error:', error)
      setImportError(`❌ Export failed: ${error.message}`)
      setTimeout(() => setImportError(null), 5000)
    } finally {
      setExporting(false)
    }
  }

  /**
   * Handle CSV file import
   */
  const handleImportCSV = async (type, mergeMode = false) => {
    fileInputRef.current?.click()
    fileInputRef.current?.setAttribute('data-type', type)
    fileInputRef.current?.setAttribute('data-merge', mergeMode.toString())
  }

  /**
   * Process CSV file after selection
   */
  const handleFileSelect = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return

    const type = event.target.getAttribute('data-type')
    const mergeMode = event.target.getAttribute('data-merge') === 'true'

    setImporting(true)
    setImportError(null)
    setImportSuccess(null)

    try {
      const text = await file.text()
      const lines = text.split('\n').filter(line => line.trim())

      if (lines.length < 2) {
        throw new Error('CSV file is empty or invalid')
      }

      // Parse CSV
      const headers = parseCSVLine(lines[0])
      const records = []

      for (let i = 1; i < lines.length; i++) {
        const values = parseCSVLine(lines[i])
        if (values.length === headers.length) {
          const record = {}
          headers.forEach((header, index) => {
            record[header] = values[index]
          })
          records.push(record)
        }
      }

      // Transform records based on type
      let transformedData = []
      switch (type) {
        case 'inventory':
          transformedData = records.map(r => ({
            id: r.ID || r.id || `prod-${Date.now()}-${Math.random()}`,
            name: r['Product Name'] || r.name || '',
            category: r.Category || r.category || '',
            quantity: parseInt(r.Quantity || r.quantity || '0'),
            price: parseFloat(r['Price (KES)'] || r.price || '0'),
            barcode: r.Barcode || r.barcode || '',
            minStock: parseInt(r['Min Stock'] || r.minStock || '0'),
            reorderPoint: parseInt(r['Reorder Point'] || r.reorderPoint || '0'),
            supplier: r.Supplier || r.supplier || '',
            createdAt: r['Created At'] || r.createdAt || new Date().toISOString(),
            updatedAt: r['Updated At'] || r.updatedAt || new Date().toISOString(),
          }))
          break

        case 'transactions':
          transformedData = records.map(r => ({
            id: r['Transaction ID'] || r.id || `trans-${Date.now()}-${Math.random()}`,
            date: r.Date || r.date || new Date().toISOString(),
            items: JSON.parse(r['Items (JSON)'] || r.items || '[]'),
            total: parseFloat(r['Total (KES)'] || r.total || '0'),
            paymentMethod: r['Payment Method'] || r.paymentMethod || 'cash',
            cashierId: r['Cashier ID'] || r.cashierId || '',
            cashierName: r['Cashier Name'] || r.cashierName || '',
            customerName: r['Customer Name'] || r.customerName || '',
            customerPhone: r['Customer Phone'] || r.customerPhone || '',
            creditBalance: parseFloat(r['Credit Balance'] || r.creditBalance || '0'),
            amountPaid: parseFloat(r['Amount Paid'] || r.amountPaid || '0'),
          }))
          break

        case 'expenses':
          transformedData = records.map(r => ({
            id: r['Expense ID'] || r.id || `exp-${Date.now()}-${Math.random()}`,
            date: r.Date || r.date || new Date().toISOString(),
            category: r.Category || r.category || '',
            description: r.Description || r.description || '',
            amount: parseFloat(r['Amount (KES)'] || r.amount || '0'),
            paymentMethod: r['Payment Method'] || r.paymentMethod || 'cash',
            type: r.Type || r.type || 'expense',
            userId: r['User ID'] || r.userId || currentUser?.id || '',
          }))
          break

        case 'customers':
          transformedData = records.map(r => ({
            id: r['Customer ID'] || r.id || `cust-${Date.now()}-${Math.random()}`,
            name: r.Name || r.name || '',
            phone: r.Phone || r.phone || '',
            email: r.Email || r.email || '',
            creditLimit: parseFloat(r['Credit Limit'] || r.creditLimit || '0'),
            currentBalance: parseFloat(r['Current Balance'] || r.currentBalance || '0'),
            createdAt: r['Created At'] || r.createdAt || new Date().toISOString(),
          }))
          break

        default:
          throw new Error(`Unknown import type: ${type}`)
      }

      // Call success handler
      if (onImportSuccess) {
        await onImportSuccess({ type, data: transformedData, mergeMode })
      }

      setImportSuccess(`✅ Successfully imported ${transformedData.length} ${type} records`)
      setTimeout(() => setImportSuccess(null), 5000)
    } catch (error) {
      console.error('Import error:', error)
      setImportError(`❌ Import failed: ${error.message}`)
      setTimeout(() => setImportError(null), 5000)
    } finally {
      setImporting(false)
      // Reset file input
      event.target.value = ''
    }
  }

  /**
   * Parse a CSV line handling quoted values
   */
  const parseCSVLine = (line) => {
    const result = []
    let current = ''
    let inQuotes = false

    for (let i = 0; i < line.length; i++) {
      const char = line[i]
      const nextChar = line[i + 1]

      if (char === '"' && nextChar === '"') {
        // Escaped quote
        current += '"'
        i++ // Skip next quote
      } else if (char === '"') {
        // Toggle quote mode
        inQuotes = !inQuotes
      } else if (char === ',' && !inQuotes) {
        // Field separator
        result.push(current.trim())
        current = ''
      } else {
        current += char
      }
    }

    // Add last field
    result.push(current.trim())

    return result
  }

  return (
    <div>
      <h2 className="text-xl font-bold text-foreground mb-2">📊 CSV Backup & Restore</h2>
      <p className="text-sm text-muted-foreground mb-4">
        Export your data as CSV files for backup or import CSV files to restore data. 
        You can choose to merge with existing data or replace it entirely.
      </p>

      {/* Status Messages */}
      {importError && (
        <div className="mb-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-red-900 dark:text-red-200">{importError}</p>
          </div>
        </div>
      )}

      {importSuccess && (
        <div className="mb-4 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-green-900 dark:text-green-200">{importSuccess}</p>
          </div>
        </div>
      )}

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Export/Import Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Inventory */}
        <div className="border border-border rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <FileSpreadsheet className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="font-semibold text-foreground">Inventory</h3>
            <span className="text-sm text-muted-foreground ml-auto">
              {data?.inventory?.length || 0} items
            </span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => handleExportCSV('inventory')}
              disabled={exporting || importing}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <button
              onClick={() => handleImportCSV('inventory', false)}
              disabled={exporting || importing}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Upload className="w-4 h-4" />
              Import
            </button>
          </div>
        </div>

        {/* Transactions */}
        <div className="border border-border rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <FileSpreadsheet className="w-5 h-5 text-green-600 dark:text-green-400" />
            <h3 className="font-semibold text-foreground">Transactions</h3>
            <span className="text-sm text-muted-foreground ml-auto">
              {data?.transactions?.length || 0} records
            </span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => handleExportCSV('transactions')}
              disabled={exporting || importing}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-[#2C1810] hover:bg-[#3D2318] text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <button
              onClick={() => handleImportCSV('transactions', false)}
              disabled={exporting || importing}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Upload className="w-4 h-4" />
              Import
            </button>
          </div>
        </div>

        {/* Expenses */}
        <div className="border border-border rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <FileSpreadsheet className="w-5 h-5 text-orange-600 dark:text-orange-400" />
            <h3 className="font-semibold text-foreground">Expenses</h3>
            <span className="text-sm text-muted-foreground ml-auto">
              {data?.expenses?.length || 0} records
            </span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => handleExportCSV('expenses')}
              disabled={exporting || importing}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <button
              onClick={() => handleImportCSV('expenses', false)}
              disabled={exporting || importing}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Upload className="w-4 h-4" />
              Import
            </button>
          </div>
        </div>

        {/* Customers */}
        <div className="border border-border rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <FileSpreadsheet className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            <h3 className="font-semibold text-foreground">Customers</h3>
            <span className="text-sm text-muted-foreground ml-auto">
              {data?.customers?.length || 0} records
            </span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => handleExportCSV('customers')}
              disabled={exporting || importing}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <button
              onClick={() => handleImportCSV('customers', false)}
              disabled={exporting || importing}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Upload className="w-4 h-4" />
              Import
            </button>
          </div>
        </div>
      </div>

      {/* Import Mode Info */}
      <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
        <p className="text-sm text-blue-900 dark:text-blue-200">
          <strong>💡 Import Tips:</strong> CSV files should include all required columns. 
          Import will <strong>replace</strong> existing data by default. 
          Make sure to export a backup before importing new data.
        </p>
      </div>
    </div>
  )
}
