"use client"

import { useState, useEffect, useRef } from "react"
import { toast } from "sonner"
import TopBar from "../components/TopBar"
import ProductGrid from "../components/ProductGrid"
import ProductTable from "../components/ProductTable"
import CartPanel from "../components/CartPanel"
import MPesaModal from "../components/MPesaModal"
import CashPaymentModal from "../components/CashPaymentModal"
import SplitPaymentModal from "../components/SplitPaymentModal"
import ReceiptModal from "../components/ReceiptModal"
import CreditSaleModal from "../components/CreditSaleModal"
import Pagination from "../components/Pagination"
import { hybridReadAllSharedData, hybridWriteAllSharedData } from "../lib/hybridStorage"
import { readData, writeData } from "../utils/storage"
import { getAdminIdForStorage } from "../utils/auth"
import { addChangeListener, isRealtimeSyncActive } from "../lib/realtimeSync"
import { isExpired, isExpiringSoon } from "../utils/dateHelpers"
import { logActivity, ACTIVITY_TYPES } from "../utils/activityLog"
import { calculateCartTotals, calculateItemVAT } from "../utils/pricing"
import { useDebounce } from "../hooks/useDebounce"
import { isVerboseEnabled } from "../utils/debug"
import { BUSINESS_INFO } from "../lib/settings"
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

// Silent log - only logs when verbose mode is enabled
// FIX: Was calling itself recursively, now correctly calls console.log
const slog = (...args) => { if (isVerboseEnabled()) console.log(...args) }

const CATEGORIES = ["All", "Red Wine", "White Wine", "Rosé Wine", "Sparkling Wine", "Whisky", "Vodka", "Rum", "Gin", "Tequila", "Brandy", "Liqueur", "Beer", "Spirits", "Mixers", "Other"]
const EXPIRY_FILTERS = ["All", "Fresh", "Expiring Soon", "Expired"]

export default function PosPage({ inventory: initialInventory = [], onInventoryChange, currentUser }) {
  const [inventory, setInventory] = useState(initialInventory)
  const [cart, setCart] = useState([])
  const [searchTerm, setSearchTerm] = useState("")
  const [selectedCategory, setSelectedCategory] = useState("All")
  const [expiryFilter, setExpiryFilter] = useState("All")
  const [viewMode, setViewMode] = useState("table") // "table" or "grid"
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(20)
  const [showMPesaModal, setShowMPesaModal] = useState(false)
  const [showCashModal, setShowCashModal] = useState(false)
  const [showSplitPaymentModal, setShowSplitPaymentModal] = useState(false)
  const [showReceiptModal, setShowReceiptModal] = useState(false)
  const [showCreditSaleModal, setShowCreditSaleModal] = useState(false)
  const [pendingPaymentMethod, setPendingPaymentMethod] = useState(null)
  const [pendingCustomer, setPendingCustomer] = useState(null)
  const [paymentMethod, setPaymentMethod] = useState(null)
  const [splitPaymentInfo, setSplitPaymentInfo] = useState(null) // Store split payment details
  const [receiptData, setReceiptData] = useState(null) // Store receipt data to persist across state changes
  const [discount, setDiscount] = useState(0)
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [customers, setCustomers] = useState([])
  const [transactions, setTransactions] = useState([])
  const [barcodeBuffer, setBarcodeBuffer] = useState("")
  const barcodeInputRef = useRef(null)
  const [showClearCartDialog, setShowClearCartDialog] = useState(false)

  // Debounce search for better performance
  const debouncedSearch = useDebounce(searchTerm, 300)

  // Load shared data (inventory, transactions, customers) with auto-refresh
  useEffect(() => {
    const loadSharedData = async () => {
      try {
        const userId = currentUser?.id
        if (!userId) return

        const adminId = getAdminIdForStorage(currentUser)
        if (!adminId) {
          console.error('❌ PosPage: Invalid adminId, cannot load shared data')
          return
        }
        slog(`🔍 PosPage: Loading shared data for user ${currentUser.name} (AdminId: ${adminId})`)
        
        const sharedData = await hybridReadAllSharedData(adminId)
        
        slog(`📦 PosPage: Loaded ${sharedData.inventory?.length || 0} products, ${sharedData.transactions?.length || 0} transactions, ${sharedData.customers?.length || 0} customers`)
        
        setInventory(sharedData.inventory || [])
        setTransactions(sharedData.transactions || [])
        setCustomers(sharedData.customers || [])
        
        // Also update parent component
        if (onInventoryChange) {
          onInventoryChange(sharedData.inventory || [])
        }
      } catch (error) {
        console.error('Error loading shared data:', error)
      }
    }

    // Initial load
    loadSharedData()
    
    // Real-time listeners - do surgical updates instead of full reloads
    const unsubscribeInventory = addChangeListener('inventory', (event) => {
      slog('🛒 POS Real-time inventory update:', event.eventType, event.data?.id)
      if (event.eventType === 'UPDATE' && event.data) {
        // Surgical update - only update the changed item
        setInventory(prev => prev.map(item => 
          item.id === event.data.id ? { ...item, ...event.data } : item
        ))
      } else if (event.eventType === 'INSERT' && event.data) {
        setInventory(prev => [event.data, ...prev.filter(i => i.id !== event.data.id)])
      } else if (event.eventType === 'DELETE' && event.data?.id) {
        setInventory(prev => prev.filter(item => item.id !== event.data.id))
      }
    })
    
    const unsubscribeTransactions = addChangeListener('transactions', (event) => {
      slog('💳 POS Real-time transactions update:', event.eventType)
      if (event.eventType === 'INSERT' && event.data) {
        setTransactions(prev => {
          // Preserve items from existing local transaction if it exists
          const existingTxn = prev.find(t => t.id === event.data.id)
          const newTxn = existingTxn 
            ? { ...event.data, items: existingTxn.items || event.data.items || [] }
            : event.data
          return [newTxn, ...prev.filter(t => t.id !== event.data.id)]
        })
      } else if (event.eventType === 'UPDATE' && event.data) {
        setTransactions(prev => prev.map(t => {
          if (t.id === event.data.id) {
            // Preserve items if event data doesn't have them
            return { ...t, ...event.data, items: event.data.items || t.items || [] }
          }
          return t
        }))
      }
    })
    
    const unsubscribeCustomers = addChangeListener('customers', (event) => {
      slog('👤 POS Real-time customers update:', event.eventType)
      if (event.eventType === 'INSERT' && event.data) {
        setCustomers(prev => [event.data, ...prev.filter(c => c.id !== event.data.id)])
      } else if (event.eventType === 'UPDATE' && event.data) {
        setCustomers(prev => prev.map(c => c.id === event.data.id ? { ...c, ...event.data } : c))
      }
    })
    
    // FALLBACK: Listen for local storage updates (from other users on same device or when Supabase realtime isn't working)
    // ONLY react to user-initiated writes (source: 'local'), NOT background cache updates
    const handleStorageRefresh = (event) => {
      const { storeName, source } = event.detail || {}
      // Ignore background cache updates to prevent infinite reload loops
      if (source === 'background-cache') return
      if (storeName === 'inventory') {
        slog('🛒 POS: Inventory local storage updated, reloading...')
        loadSharedData()
      }
    }
    window.addEventListener('storageRefresh', handleStorageRefresh)
    
    // 60s background sync only when real-time is not active (offline mode)
    const interval = setInterval(() => {
      if (!isRealtimeSyncActive()) {
        slog('📡 POS: Real-time inactive, background sync...')
        loadSharedData()
      }
    }, 60000)
    
    return () => {
      unsubscribeInventory()
      unsubscribeTransactions()
      unsubscribeCustomers()
      window.removeEventListener('storageRefresh', handleStorageRefresh)
      clearInterval(interval)
    }
  }, [currentUser])

  // Barcode scanner handler - captures barcode scanner input
  useEffect(() => {
    const handleBarcodeInput = (e) => {
      // Only process if not typing in search box
      if (document.activeElement?.type === 'text' || document.activeElement?.type === 'number') {
        return
      }

      const key = e.key
      
      // Build barcode buffer as scanner types
      if (key.length === 1) {
        setBarcodeBuffer(prev => prev + key)
      }
      
      // Scanner sends Enter after barcode
      if (key === 'Enter' && barcodeBuffer.length > 0) {
        e.preventDefault()
        handleBarcodeScanned(barcodeBuffer)
        setBarcodeBuffer("")
      }
    }

    // Clear buffer after 100ms of no input (scanner is much faster)
    const clearBuffer = setTimeout(() => {
      if (barcodeBuffer.length > 0 && barcodeBuffer.length < 8) {
        setBarcodeBuffer("") // Clear partial/manual input
      }
    }, 100)

    window.addEventListener('keydown', handleBarcodeInput)
    
    return () => {
      window.removeEventListener('keydown', handleBarcodeInput)
      clearTimeout(clearBuffer)
    }
  }, [barcodeBuffer, inventory])

  const handleBarcodeScanned = (barcode) => {
    const trimmedBarcode = barcode.trim()
    
    // Find product by barcode or SKU (excluding soft-deleted items)
    const product = inventory.find(p => 
      !p.deletedAt && (
        p.barcode === trimmedBarcode || 
        p.sku?.toLowerCase() === trimmedBarcode.toLowerCase()
      )
    )

    if (product) {
      addToCart(product, 1)
      toast.success('Product added!', {
        description: `${product.name} - ${BUSINESS_INFO.currency} ${product.price?.toLocaleString() || 0}`,
        duration: 2000,
      })
    } else {
      toast.error('Product not found', {
        description: `No product with barcode: ${trimmedBarcode}`,
        duration: 3000,
      })
    }
  }

  const filteredProducts = inventory.filter(
    (p) => {
      // Filter out soft-deleted items
      if (p.deletedAt) return false
      
      const matchesSearch = 
        p.name.toLowerCase().includes(debouncedSearch.toLowerCase()) || 
        p.sku.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
        p.barcode?.includes(debouncedSearch)
      const matchesCategory = selectedCategory === "All" || p.category === selectedCategory
      
      // Apply expiry filter
      let matchesExpiry = true
      if (expiryFilter === "Expired") {
        matchesExpiry = isExpired(p.expiryDate)
      } else if (expiryFilter === "Expiring Soon") {
        matchesExpiry = isExpiringSoon(p.expiryDate) && !isExpired(p.expiryDate)
      } else if (expiryFilter === "Fresh") {
        matchesExpiry = !isExpired(p.expiryDate) && !isExpiringSoon(p.expiryDate)
      }
      
      return matchesSearch && matchesCategory && matchesExpiry
    }
  )

  // Pagination logic
  const totalProducts = filteredProducts.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedProducts = filteredProducts.slice(startIndex, endIndex)

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [selectedCategory, expiryFilter, debouncedSearch])

  const handlePageChange = (page) => {
    setCurrentPage(page)
    // Scroll to top of products list
    const productsSection = document.getElementById('products-section')
    if (productsSection) {
      productsSection.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const handleItemsPerPageChange = (newItemsPerPage) => {
    setItemsPerPage(newItemsPerPage)
    setCurrentPage(1)
  }

  const addToCart = (product, quantityToAdd = 1) => {
    if (product.quantity <= 0) {
      toast.error('Product out of stock!', {
        description: `${product.name} is currently unavailable`,
      })
      return
    }
    const existing = cart.find((item) => item.id === product.id)
    
    // Apply special customer pricing if applicable
    const basePrice = product.price ?? product.sellingPrice ?? 0
    let effectivePrice = basePrice
    if (selectedCustomer?.specialPricing && selectedCustomer?.discountRate > 0) {
      const discount = selectedCustomer.discountRate / 100
      effectivePrice = basePrice * (1 - discount)
    }
    
    if (existing) {
      const newQuantity = existing.quantity + quantityToAdd
      if (newQuantity > product.quantity) {
        toast.error('Insufficient stock!', {
          description: `Only ${product.quantity} units available`,
        })
        return
      }
      setCart(cart.map((item) => (item.id === product.id ? { ...item, quantity: newQuantity } : item)))
    } else {
      if (quantityToAdd > product.quantity) {
        toast.error('Insufficient stock!', {
          description: `Only ${product.quantity} units available`,
        })
        return
      }
      setCart([...cart, { ...product, price: effectivePrice, quantity: quantityToAdd }])
    }
  }

  const removeFromCart = (productId) => {
    setCart(cart.filter((item) => item.id !== productId))
  }

  const updateQuantity = (productId, quantity) => {
    const product = inventory.find((p) => p.id === productId)
    if (quantity > product?.quantity) {
      toast.error('Insufficient stock!', {
        description: `Only ${product.quantity} units available`,
      })
      return
    }
    if (quantity <= 0) {
      removeFromCart(productId)
    } else {
      setCart(cart.map((item) => (item.id === productId ? { ...item, quantity } : item)))
    }
  }

  const updatePrice = (productId, newPrice) => {
    setCart(cart.map((item) => (item.id === productId ? { ...item, price: newPrice } : item)))
  }

  const clearCart = () => {
    setShowClearCartDialog(true)
  }

  const handleClearCartConfirmed = () => {
    setShowClearCartDialog(false)
    setCart([])
    setDiscount(0)
    setSelectedCustomer(null)
    setAgeVerified(false) // Reset age verification for new transaction
    toast.info('Cart Cleared', {
      description: 'Ready for next customer'
    })
  }

  const handleCheckout = async (method, customer = null) => {
    // For credit sales, show the customer selection modal if no customer selected
    if (method === "credit") {
      if (!customer) {
        setShowCreditSaleModal(true)
        return
      }
      
      // Validate and update credit limit if needed
      const customerBalance = customer.balance || 0
      const customerLimit = customer.creditLimit || 0
      const availableCredit = customerLimit - customerBalance
      
      // If credit limit is insufficient, prompt cashier to increase it
      if (total > availableCredit) {
        const requiredLimit = customerBalance + total
        const increaseNeeded = requiredLimit - customerLimit
        
        console.log(`⚠️ Credit limit insufficient. Current: ${customerLimit}, Needed: ${requiredLimit}`)
        
        // Ask cashier if they want to increase the limit
        const shouldIncrease = window.confirm(
          `Credit Limit Insufficient!\n\n` +
          `Customer: ${customer.name}\n` +
          `Current Limit: ${BUSINESS_INFO.currency} ${customerLimit.toLocaleString()}\n` +
          `Current Balance: ${BUSINESS_INFO.currency} ${customerBalance.toLocaleString()}\n` +
          `Available Credit: ${BUSINESS_INFO.currency} ${availableCredit.toLocaleString()}\n\n` +
          `Transaction Amount: ${BUSINESS_INFO.currency} ${total.toLocaleString()}\n` +
          `Required Limit: ${BUSINESS_INFO.currency} ${requiredLimit.toLocaleString()}\n\n` +
          `Do you want to increase the credit limit by ${BUSINESS_INFO.currency} ${increaseNeeded.toLocaleString()}?`
        )
        
        if (shouldIncrease) {
          // Prompt for new credit limit
          const newLimitStr = window.prompt(
            `Enter new credit limit for ${customer.name}:\n` +
            `(Minimum: ${requiredLimit.toLocaleString()})`,
            requiredLimit.toString()
          )
          
          if (newLimitStr) {
            const newLimit = parseFloat(newLimitStr)
            if (isNaN(newLimit) || newLimit < requiredLimit) {
              toast.error('Invalid Credit Limit', {
                description: `Credit limit must be at least ${BUSINESS_INFO.currency} ${requiredLimit.toLocaleString()}`,
              })
              return
            }
            
            // Update customer with new credit limit
            customer = { ...customer, creditLimit: newLimit }
            
            // Save updated customer to storage
            try {
              const adminId = getAdminIdForStorage(currentUser)
              const sharedData = await hybridReadAllSharedData(adminId)
              const updatedCustomers = sharedData.customers.map(c => 
                c.id === customer.id ? customer : c
              )
              await hybridWriteAllSharedData({
                ...sharedData,
                customers: updatedCustomers
              }, adminId)
              
              setCustomers(updatedCustomers)
              toast.success('Credit Limit Updated', {
                description: `New limit: ${BUSINESS_INFO.currency} ${newLimit.toLocaleString()}`,
              })
            } catch (error) {
              console.error('Failed to update credit limit:', error)
              toast.error('Failed to update credit limit')
              return
            }
          } else {
            return // Cashier cancelled
          }
        } else {
          return // Cashier declined to increase limit
        }
      }
      
      setSelectedCustomer(customer)
    }
    
    // Proceed with payment directly
    setPaymentMethod(method)
    if (method === "mpesa") {
      setShowMPesaModal(true)
    } else if (method === "cash") {
      // For cash payments, show cash modal to capture amount paid and calculate change
      setShowCashModal(true)
    } else if (method === "split") {
      // For split payments, show split payment modal
      setShowSplitPaymentModal(true)
    } else {
      // For credit payments, save transaction first then show receipt
      await handleCompletePayment(method, customer)
    }
  }

  // Handle completion of split payment
  const handleCompleteSplitPayment = async (splitData) => {
    console.log(`💳 PosPage: handleCompleteSplitPayment called`, splitData)
    setSplitPaymentInfo(splitData.splitPayment)
    setShowSplitPaymentModal(false)
    await handleCompletePayment('split', null, splitData.splitPayment)
  }

  const handleCompletePayment = async (method = null, customer = null, splitPayment = null) => {
    // Use the provided method or fall back to the state
    const finalPaymentMethod = method || paymentMethod || 'cash'
    const finalCustomer = customer || selectedCustomer
    const finalSplitPayment = splitPayment || splitPaymentInfo
    
    // CRITICAL: Capture cart at the start - it may get cleared before background save runs
    const currentCart = [...cart]
    const currentDiscount = discount
    
    console.log(`🛒 PosPage: handleCompletePayment called`, {
      method: finalPaymentMethod,
      cartItems: currentCart.length,
      splitPayment: finalSplitPayment
    })
    
    if (currentCart.length === 0) {
      console.error('❌ PosPage: Cart is empty, cannot complete payment')
      toast.error('No items in cart', { description: 'Add items before completing payment' })
      return
    }
    
    // Calculate updated inventory based on current cart
    const updatedInventory = inventory.map((item) => {
      const cartItem = currentCart.find((c) => c.id === item.id)
      if (cartItem) {
        return { ...item, quantity: item.quantity - cartItem.quantity }
      }
      return item
    })
    
    const userId = currentUser?.id
    const adminId = getAdminIdForStorage(currentUser)
    
    if (!userId || !adminId) {
      toast.error('Authentication Error', {
        description: 'Please refresh and try again.',
      })
      return
    }
    
    // Calculate VAT and per-item breakdown IMMEDIATELY (no await)
    const cartTotals = calculateCartTotals(currentCart, currentDiscount, 0.16)
    const itemsWithVAT = calculateItemVAT(currentCart, 0.16)
    
    console.log(`💰 PosPage: Calculated totals`, {
      subtotal: cartTotals.subtotal,
      total: cartTotals.total,
      items: itemsWithVAT.length
    })
    
    // Get business day date from transaction timestamp (not current time!)
    const transactionTimestamp = new Date()
    const businessDayDate = transactionTimestamp.toISOString().split('T')[0]
    
    // Get active cashier session for accountability
    let activeCashierSessionId = null
    try {
      const { getActiveCashierShift } = await import('../utils/cashierSessions')
      const activeShift = await getActiveCashierShift(userId, adminId)
      if (activeShift) {
        activeCashierSessionId = activeShift.id
        console.log(`📋 PosPage: Linking transaction to shift ${activeShift.id}`)
      }
    } catch (err) {
      console.warn('⚠️ Could not get active cashier shift:', err.message)
    }
    
    // Build transaction from local state - NO BLOCKING READS
    const transaction = {
      id: crypto.randomUUID(),
      timestamp: transactionTimestamp.toISOString(),
      businessDayDate: businessDayDate, // CRITICAL: Use transaction date, not sync date!
      cashierSessionId: activeCashierSessionId, // Link to cashier shift
      branchId: currentUser?.branchId || null,
      userId: userId,
      cashier: currentUser?.name || 'Unknown',
      cashierId: userId,
      customerId: finalCustomer?.id || null,
      customerName: finalCustomer?.name || null,
      items: itemsWithVAT.map(item => ({
        id: item.id,
        productId: item.id,
        name: item.name,
        productName: item.name,
        sku: item.sku,
        quantity: item.quantity,
        price: item.price,
        unitPrice: item.price,
        costPrice: item.costPrice || 0,
        itemTotal: item.itemTotal,
        itemVAT: item.itemVAT,
        itemPriceBeforeVAT: item.itemPriceBeforeVAT,
        vatRate: item.vatRate
      })),
      itemCount: currentCart.reduce((sum, item) => sum + item.quantity, 0),
      subtotal: cartTotals.subtotal,
      discount: currentDiscount,
      discountAmount: cartTotals.discountAmount,
      priceBeforeVAT: cartTotals.priceBeforeVAT,
      vatAmount: cartTotals.totalVAT,
      vatRate: 0.16,
      total: cartTotals.total,
      paymentMethod: finalPaymentMethod,
      ...(finalPaymentMethod === 'split' && finalSplitPayment ? {
        splitPayment: {
          cashAmount: finalSplitPayment.cashAmount,
          mpesaAmount: finalSplitPayment.mpesaAmount,
          mpesaCode: finalSplitPayment.mpesaCode,
          cashReceived: finalSplitPayment.cashReceived,
          change: finalSplitPayment.change
        }
      } : {}),
      paymentStatus: finalPaymentMethod === 'credit' ? 'pending' : 'completed',
      ...(finalPaymentMethod === 'credit' ? { paidAmount: 0 } : {}), // Track partial payments for credit sales
      ageVerified: true,
      ageVerifiedAt: new Date().toISOString(),
      ageVerifiedBy: currentUser?.name || 'Unknown'
    }
    
    console.log(`📝 PosPage: Transaction built`, {
      id: transaction.id,
      timestamp: transaction.timestamp,
      itemCount: transaction.itemCount,
      total: transaction.total,
      paymentMethod: transaction.paymentMethod,
      hasSplitPayment: !!transaction.splitPayment,
      branchId: transaction.branchId,
      userId: transaction.userId,
      cashierId: transaction.cashierId
    })
    
    // OPTIMISTIC UI: Update local state and show receipt IMMEDIATELY
    const newTransactions = [transaction, ...transactions]
    setInventory(updatedInventory)
    setTransactions(newTransactions)
    
    // Store receipt data BEFORE any state changes can affect it
    setReceiptData({
      items: currentCart.map(item => ({ ...item })), // Deep copy of cart items
      subtotal: cartTotals.subtotal,
      discount: currentDiscount,
      total: cartTotals.total,
      paymentMethod: finalPaymentMethod,
      splitPayment: finalSplitPayment,
      timestamp: transaction.timestamp
    })
    
    // 🚀 INSTANT NOTIFICATION: Dispatch event IMMEDIATELY for real-time updates
    // This allows CashierDashboard, AdminDashboard, and TransactionsHistory to update instantly
    if (typeof window !== 'undefined') {
      console.log('🚀 PosPage: Dispatching instant transaction notification')
      // Dispatch a new transaction event for instant UI updates
      window.dispatchEvent(new CustomEvent('newTransaction', { 
        detail: { 
          transaction,
          adminId,
          source: 'pos'
        } 
      }))
      // Also dispatch storageRefresh for backward compatibility
      window.dispatchEvent(new CustomEvent('storageRefresh', { 
        detail: { 
          storeName: 'transactions', 
          adminId, 
          itemCount: newTransactions.length,
          source: 'local-optimistic'
        } 
      }))
    }
    
    // Close modals and show receipt INSTANTLY
    setShowMPesaModal(false)
    setShowCashModal(false)
    setShowSplitPaymentModal(false)
    setShowReceiptModal(true)
    
    // Also update parent component immediately
    if (onInventoryChange) {
      onInventoryChange(updatedInventory)
    }
    
    // ============ BACKGROUND PROCESSING (non-blocking) ============
    // All async operations happen AFTER the UI is updated
    const backgroundSave = async () => {
      console.log('🚀 PosPage: backgroundSave STARTING - transaction:', transaction.id.substring(0, 8))
      try {
        // Link transaction to shift (background)
        if (currentUser?.role === 'cashier') {
          console.log('🔗 PosPage: Linking transaction to cashier shift...')
          try {
            const { linkTransactionToShift, getActiveCashierShift } = await import('../utils/cashierSessions')
            const shiftResult = await getActiveCashierShift(currentUser)
            if (shiftResult.shift) {
              transaction.shiftId = shiftResult.shift.id
              console.log('✅ PosPage: Transaction linked to shift:', shiftResult.shift.id.substring(0, 8))
            }
            await linkTransactionToShift(currentUser, transaction.id)
          } catch (err) {
            console.warn('Error linking transaction to shift:', err)
          }
        }
        
        // Read current data and merge (background)
        console.log(`🔄 PosPage: Background save reading data...`)
        const sharedData = await hybridReadAllSharedData(adminId)
        const userData = await readData(userId)
        
        // Add our transaction to the list (avoiding duplicates)
        const existingTransactions = sharedData.transactions || []
        console.log(`📊 PosPage: Existing transactions: ${existingTransactions.length}`)
        
        const alreadyExists = existingTransactions.some(t => t.id === transaction.id)
        const allTransactions = alreadyExists
          ? existingTransactions
          : [...existingTransactions, transaction]
        
        console.log(`📊 PosPage: Total transactions after merge: ${allTransactions.length}, alreadyExists: ${alreadyExists}`)
        
        // Handle credit customer updates
        let updatedCustomers = sharedData.customers || []
        let updatedExpenses = userData.expenses || []
        
        if (finalPaymentMethod === 'credit' && finalCustomer) {
          const currentDate = new Date().toISOString()
          const DEFAULT_LOAN_DURATION_DAYS = 30
          const defaultDueDate = new Date(Date.now() + DEFAULT_LOAN_DURATION_DAYS * 24 * 60 * 60 * 1000).toISOString()
          
          updatedCustomers = updatedCustomers.map(c =>
            c.id === finalCustomer.id
              ? { 
                  ...c, 
                  balance: (c.balance || 0) + cartTotals.total,
                  loanAmount: (c.loanAmount || 0) + cartTotals.total,
                  loanDate: c.loanDate || currentDate,
                  loanDueDate: c.loanDueDate || defaultDueDate
                }
              : c
          )
          
          const expenseEntry = {
            id: `EXP-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
            date: currentDate,
            category: 'Credit Sales',
            description: `Credit sale to ${finalCustomer.name} (Transaction: ${transaction.id})`,
            amount: cartTotals.total,
            paymentMethod: 'Credit',
            notes: `Customer loan - Due: ${new Date(defaultDueDate).toLocaleDateString()}`,
            transactionId: transaction.id,
            customerId: finalCustomer.id,
            createdBy: userId,
            branchId: currentUser?.branchId || null
          }
          updatedExpenses.push(expenseEntry)
        }
        
        // Save all data to storage
        console.log(`💾 PosPage: Background save writing data...`, {
          transactionsCount: allTransactions.length,
          newTransactionId: transaction.id.substring(0, 8),
          inventoryCount: updatedInventory.length
        })
        
        await hybridWriteAllSharedData({
          ...sharedData,
          inventory: updatedInventory,
          transactions: allTransactions,
          customers: updatedCustomers
        }, adminId)
        
        console.log(`✅ PosPage: hybridWriteAllSharedData completed`)
        
        // Save expenses separately
        await writeData({ ...userData, expenses: updatedExpenses }, userId)
        
        // Log activity (use captured cart length, not current state)
        await logActivity(
          ACTIVITY_TYPES.TRANSACTION_COMPLETED,
          `Transaction completed: ${currentCart.length} items, Total: ${BUSINESS_INFO.currency} ${cartTotals.total.toLocaleString()}`,
          {
            transactionId: transaction.id,
            itemCount: transaction.itemCount,
            total: cartTotals.total,
            paymentMethod: finalPaymentMethod,
            ...(finalPaymentMethod === 'split' && finalSplitPayment ? { splitPayment: finalSplitPayment } : {}),
            customerId: finalCustomer?.id,
            customerName: finalCustomer?.name
          },
          currentUser
        )
        
        console.log(`✅ PosPage: Background save complete - Transaction ${transaction.id} saved`)
      } catch (err) {
        console.error('❌ PosPage: Background save failed:', err)
        toast.error('Sync issue', {
          description: 'Transaction saved locally. Will sync when connection improves.',
        })
      }
    }
    
    // Fire and forget - don't wait for background save
    console.log('🔥 PosPage: Firing backgroundSave() now...')
    backgroundSave()
  }

  const handlePrintReceipt = () => {
    window.print()
  }

  const handleNewSale = () => {
    setCart([])
    setPaymentMethod(null)
    setSplitPaymentInfo(null)
    setReceiptData(null) // Clear receipt data for next transaction
    setShowReceiptModal(false)
    setDiscount(0)
    setSelectedCustomer(null)
  }

  const handleCreditCustomerSelect = async (customer) => {
    // If credit limit was updated in the modal, save it first
    const existingCustomer = customers.find(c => c.id === customer.id)
    if (existingCustomer && existingCustomer.creditLimit !== customer.creditLimit) {
      try {
        const adminId = getAdminIdForStorage(currentUser)
        const sharedData = await hybridReadAllSharedData(adminId)
        const updatedCustomers = sharedData.customers.map(c => 
          c.id === customer.id ? customer : c
        )
        await hybridWriteAllSharedData({
          ...sharedData,
          customers: updatedCustomers
        }, adminId)
        setCustomers(updatedCustomers)
        toast.success('Credit Limit Updated', {
          description: `New limit: ${BUSINESS_INFO.currency} ${customer.creditLimit.toLocaleString()}`,
        })
      } catch (error) {
        console.error('Failed to update credit limit:', error)
      }
    }
    
    setSelectedCustomer(customer)
    setShowCreditSaleModal(false)
    // Proceed with credit checkout
    await handleCheckout("credit", customer)
  }

  const handleCreateCreditCustomer = async (newCustomerData) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        toast.error('User not authenticated')
        return
      }

      // Get admin ID for storage
      const adminId = getAdminIdForStorage(currentUser)

      // Read from admin-specific storage for customers
      const sharedData = await hybridReadAllSharedData(adminId)
      
      const customerToAdd = {
        ...newCustomerData,
        id: crypto.randomUUID(),
        balance: 0,
        createdDate: new Date().toISOString(),
        createdBy: userId, // Track which cashier created this customer for accountability
        branchId: currentUser?.branchId || null, // 🔧 FIX: Add branch ID for filtering
      }

      const updatedCustomers = [...(sharedData.customers || []), customerToAdd]
      
      // 🔧 FIX: Save customer AND wait for completion before proceeding
      console.log(`💾 Creating customer: ${customerToAdd.name} (ID: ${customerToAdd.id.substring(0, 8)})`)
      await hybridWriteAllSharedData({
        ...sharedData,
        customers: updatedCustomers
      }, adminId)
      console.log(`✅ Customer saved: ${customerToAdd.name}`)

      setCustomers(updatedCustomers)
      
      // 🔧 FIX: Better confirmation with customer details
      toast.success(`✓ Customer Created: ${customerToAdd.name}`, {
        description: `Credit Limit: KES ${customerToAdd.creditLimit.toLocaleString()} • Phone: ${customerToAdd.phone || 'Not provided'}`,
        duration: 5000,
      })

      // Auto-select the new customer and close modal
      setSelectedCustomer(customerToAdd)
      setShowCreditSaleModal(false)
      
      // 🔧 FIX: Small delay to ensure storage write completes before transaction
      await new Promise(resolve => setTimeout(resolve, 100))
      
      // Proceed with credit checkout
      await handleCheckout("credit", customerToAdd)
    } catch (error) {
      console.error('Error adding customer:', error)
      toast.error('Failed to create customer', {
        description: 'Please try again or contact support if the issue persists.',
      })
    }
  }

  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const discountAmount = (subtotal * discount) / 100
  const total = subtotal - discountAmount

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar 
        title="Point of Sale" 
        subtitle="Process transactions efficiently"
        actions={[
          <div key="view-toggle" className="hidden sm:flex items-center bg-muted/50 rounded-xl p-1 ring-1 ring-border/50 shadow-inner">
            <button
              onClick={() => setViewMode("table")}
              className={`px-4 py-2 rounded-lg font-semibold transition-all touch-manipulation ${
                viewMode === "table" 
                  ? "bg-linear-to-r from-green-600 to-green-500 text-white shadow-md scale-105" 
                  : "text-muted-foreground hover:text-foreground hover:bg-background/50"
              }`}
            >
              📋 Table
            </button>
            <button
              onClick={() => setViewMode("grid")}
              className={`px-4 py-2 rounded-lg font-semibold transition-all touch-manipulation ${
                viewMode === "grid" 
                  ? "bg-linear-to-r from-green-600 to-green-500 text-white shadow-md scale-105" 
                  : "text-muted-foreground hover:text-foreground hover:bg-background/50"
              }`}
            >
              🔲 Grid
            </button>
          </div>,
          <button
            key="clear"
            onClick={clearCart}
            disabled={cart.length === 0}
            className="px-3 sm:px-4 py-2 bg-destructive/10 hover:bg-destructive/20 active:bg-destructive/30 text-destructive rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed touch-manipulation text-sm sm:text-base"
          >
            🗑️ <span className="hidden sm:inline">Clear Cart</span>
          </button>
        ]}
      />
      <div className="flex flex-col lg:flex-row flex-1 overflow-hidden gap-4 sm:gap-6 p-3 sm:p-6">
        {/* Products Section */}
        <div className="flex-1 flex flex-col min-w-0 order-2 lg:order-1">
          {/* Search and Filters */}
          <div className="mb-3 sm:mb-4 flex flex-col gap-2 sm:gap-3">
            {/* Barcode Scanner Help */}
            <div className="bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 rounded-lg px-3 py-2 flex items-center gap-2">
              <span className="text-lg">📦</span>
              <span className="text-xs text-green-700 dark:text-green-300">
                <strong>Barcode Scanner Ready:</strong> Just scan any product - it will be added to cart automatically!
              </span>
            </div>
            
            {/* Barcode Scanner Indicator */}
            {barcodeBuffer.length > 0 && (
              <div className="bg-blue-50 dark:bg-blue-950/30 border-2 border-blue-400 dark:border-blue-600 rounded-lg px-4 py-2 flex items-center gap-3 animate-pulse">
                <span className="text-2xl">🔍</span>
                <div className="flex-1">
                  <div className="text-sm font-semibold text-blue-700 dark:text-blue-300">Scanning Barcode...</div>
                  <div className="text-xs text-blue-600 dark:text-blue-400 font-mono">{barcodeBuffer}</div>
                </div>
              </div>
            )}
            
            <div className="flex gap-2 sm:gap-3">
              <input
                type="text"
                placeholder="🔍 Search products or scan barcode..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="flex-1 px-3 sm:px-4 py-2 sm:py-3 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground text-sm sm:text-base"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
              <div className="flex-1">
                <label className="block text-xs font-medium text-muted-foreground mb-1">Category</label>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full px-3 sm:px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground font-semibold text-sm sm:text-base"
                >
                  {CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
              <div className="flex-1">
                <label className="block text-xs font-medium text-muted-foreground mb-1">Expiry Status</label>
                <select
                  value={expiryFilter}
                  onChange={(e) => setExpiryFilter(e.target.value)}
                  className="w-full px-3 sm:px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground font-semibold text-sm sm:text-base"
                >
                  {EXPIRY_FILTERS.map(filter => (
                    <option key={filter} value={filter}>{filter}</option>
                  ))}
                </select>
              </div>
              {selectedCustomer?.specialPricing && (
                <div className="flex items-center bg-green-50 dark:bg-green-950/30 border-2 border-green-200 dark:border-green-800 rounded-lg px-3 sm:px-4 py-2">
                  <span className="text-xs sm:text-sm font-semibold text-green-700 dark:text-green-300">
                    💰 {selectedCustomer.discountRate}% Special Pricing Active
                  </span>
                </div>
              )}
            </div>
            {/* Mobile view toggle */}
            <div className="flex sm:hidden gap-2">
              <button
                onClick={() => setViewMode("grid")}
                className={`flex-1 px-3 py-2 rounded-xl font-semibold transition-all touch-manipulation ${
                  viewMode === "grid" 
                    ? "bg-linear-to-r from-green-600 to-green-500 text-white shadow-lg" 
                    : "bg-muted hover:bg-muted/80 text-foreground"
                }`}
                style={{ boxShadow: viewMode === "grid" ? '0 10px 15px -3px rgba(34, 84, 61, 0.3)' : 'none' }}
              >
                🔲 Grid
              </button>
              <button
                onClick={() => setViewMode("table")}
                className={`flex-1 px-3 py-2 rounded-xl font-semibold transition-all touch-manipulation ${
                  viewMode === "table" 
                    ? "bg-linear-to-r from-green-600 to-green-500 text-white shadow-lg" 
                    : "bg-muted hover:bg-muted/80 text-foreground"
                }`}
                style={{ boxShadow: viewMode === "table" ? '0 10px 15px -3px rgba(34, 84, 61, 0.3)' : 'none' }}
              >
                📋 List
              </button>
            </div>
          </div>
          <div id="products-section" className="flex-1 overflow-y-auto flex flex-col">
            <div className="flex-1">
              {viewMode === "table" ? (
                <ProductTable 
                  products={paginatedProducts} 
                  onAddProduct={addToCart} 
                  cart={cart}
                  selectedCustomer={selectedCustomer}
                />
              ) : (
                <ProductGrid 
                  products={paginatedProducts} 
                  onAddProduct={addToCart} 
                  cart={cart} 
                />
              )}
            </div>

            {/* Pagination */}
            {totalProducts > 10 && (
              <div className="mt-auto">
                <Pagination
                  currentPage={currentPage}
                  totalItems={totalProducts}
                  itemsPerPage={itemsPerPage}
                  onPageChange={handlePageChange}
                  onItemsPerPageChange={handleItemsPerPageChange}
                />
              </div>
            )}
          </div>
        </div>

        {/* Cart Section */}
        <div className="w-full lg:w-96 shrink-0 order-1 lg:order-2">
          <CartPanel
            items={cart}
            subtotal={subtotal}
            discount={discount}
            onDiscountChange={setDiscount}
            total={total}
            onRemoveItem={removeFromCart}
            onUpdateQuantity={updateQuantity}
            onUpdatePrice={updatePrice}
            onCheckout={handleCheckout}
            selectedCustomer={selectedCustomer}
          />
        </div>
      </div>

      {showMPesaModal && (
        <MPesaModal total={total} onClose={() => setShowMPesaModal(false)} onComplete={handleCompletePayment} />
      )}

      {showCashModal && (
        <CashPaymentModal total={total} onClose={() => setShowCashModal(false)} onComplete={handleCompletePayment} />
      )}

      {showSplitPaymentModal && (
        <SplitPaymentModal 
          total={total} 
          onClose={() => setShowSplitPaymentModal(false)} 
          onComplete={handleCompleteSplitPayment} 
        />
      )}

      {showReceiptModal && receiptData && (
        <ReceiptModal
          items={receiptData.items}
          subtotal={receiptData.subtotal}
          discount={receiptData.discount}
          total={receiptData.total}
          paymentMethod={receiptData.paymentMethod}
          splitPayment={receiptData.splitPayment}
          transactionTimestamp={receiptData.timestamp}
          currentUser={currentUser}
          onClose={() => setShowReceiptModal(false)}
          onNewSale={handleNewSale}
        />
      )}

      {showCreditSaleModal && (
        <CreditSaleModal
          customers={customers.filter(c => {
            // CRITICAL: Only show customers from current user's branch
            // This ensures credit sales are properly tracked per branch
            if (!currentUser?.branchId) return true // If no branch, show all
            return !c.branchId || c.branchId === currentUser.branchId
          })}
          onSelectCustomer={handleCreditCustomerSelect}
          onCreateCustomer={handleCreateCreditCustomer}
          onClose={() => setShowCreditSaleModal(false)}
        />
      )}

      {/* Clear Cart Confirmation Dialog */}
      <AlertDialog open={showClearCartDialog} onOpenChange={setShowClearCartDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear cart?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to clear the cart? All items will be removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleClearCartConfirmed}>
              Clear Cart
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
