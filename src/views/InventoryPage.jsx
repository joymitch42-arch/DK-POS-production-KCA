"use client"

import { useState, useEffect, useRef } from "react"
import { Package, Table as TableIcon, Plus } from "lucide-react"
import TopBar from "../components/TopBar"
import InventoryTable from "../components/InventoryTable"
import BarcodeModal from "../components/BarcodeModal"
import EditProductModal from "../components/EditProductModal"
import AddProductModal from "../components/AddProductModal"
import StockAdjustmentModal from "../components/StockAdjustmentModal"
import StockCountModal from "../components/StockCountModal"
import Pagination from "../components/Pagination"
import { hybridReadAllSharedData, hybridWriteAllSharedData, hybridDelete } from "../lib/hybridStorage"
import { getAdminIdForStorage } from "../utils/auth"
import { logActivity, ACTIVITY_TYPES } from "../utils/activityLog"
import { useDebounce } from "../hooks/useDebounce"
import { useBranchContext } from "../contexts/BranchContext"
import { isAdmin as checkIsAdmin, isManager as checkIsManager, canEditModule } from "../utils/branchUtils"
import { BranchFilterHeader, BranchBadge } from "../components/BranchSelector"
import { addChangeListener, isRealtimeSyncActive } from "../lib/realtimeSync"

const CATEGORIES = ["All", "Red Wine", "White Wine", "Rosé Wine", "Sparkling Wine", "Whisky", "Vodka", "Rum", "Gin", "Tequila", "Brandy", "Liqueur", "Beer", "Spirits", "Mixers", "Other"]
const EXPIRY_FILTERS = ["All", "Expired", "Expiring Soon (7 days)", "Valid"]
const STOCK_FILTERS = ["All Stock", "Low Stock", "Out of Stock", "In Stock"]

export default function InventoryPage({ onInventoryChange, currentUser }) {
  // Role checks for access control
  const { selectedBranchId, branches, user } = useBranchContext()
  const isAdmin = checkIsAdmin(currentUser)
  const isManager = checkIsManager(currentUser)
  const canEdit = canEditModule(currentUser, 'inventory') // Admin or Manager can edit
  
  const [inventory, setInventory] = useState([])
  const isSavingRef = useRef(false) // Track if we're currently saving
  const [showBarcodeModal, setShowBarcodeModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showAddModal, setShowAddModal] = useState(false)
  const [showAdjustmentModal, setShowAdjustmentModal] = useState(false)
  const [showStockCountModal, setShowStockCountModal] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [selectedCategory, setSelectedCategory] = useState("All")
  const [selectedExpiryFilter, setSelectedExpiryFilter] = useState("All")
  const [selectedStockFilter, setSelectedStockFilter] = useState("All Stock")
  const [searchTerm, setSearchTerm] = useState("")
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(50)

  // Load inventory from shared storage
  const loadInventory = async () => {
    // Skip loading if we're currently saving to avoid race condition
    if (isSavingRef.current) {
      console.log('⏭️ InventoryPage: Skipping load while save in progress')
      return
    }
    
    try {
      const userId = currentUser?.id
      if (!userId) return

      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) {
        console.error('❌ InventoryPage: Invalid adminId, cannot load inventory')
        return
      }
      console.log(`🔍 InventoryPage: Loading inventory (Role: ${currentUser.role})`)
      
      const sharedData = await hybridReadAllSharedData(adminId)
      let inventoryData = sharedData.inventory || []
      
      // Filter out soft-deleted items (safety net — hybridReadAll should already filter)
      inventoryData = inventoryData.filter(i => !i.deletedAt && !i.deleted_at)
      
      // Filter by branch based on user role
      // Admin: can see all or filter by selected branch
      // Manager/Cashier: only see their branch's inventory
      // Items without branchId are shared (visible to all)
      if (isManager || currentUser?.role === 'cashier') {
        // Non-admin users see their branch + shared items (no branchId)
        inventoryData = inventoryData.filter(i => 
          !i.branchId || i.branchId === currentUser.branchId
        )
      } else if (isAdmin && selectedBranchId) {
        // Admin with branch filter selected sees that branch + shared items
        inventoryData = inventoryData.filter(i => 
          !i.branchId || i.branchId === selectedBranchId
        )
      }
      
      console.log(`📦 InventoryPage: Loaded ${inventoryData.length} products`)
      
      setInventory(inventoryData)
      
      // Also update parent component if callback provided
      if (onInventoryChange) {
        onInventoryChange(inventoryData)
      }
    } catch (error) {
      console.error("Error loading inventory:", error)
    }
  }

  // Save inventory to shared storage
  const saveInventory = async (updatedInventory) => {
    try {
      isSavingRef.current = true // Set flag to prevent concurrent loads
      
      const userId = currentUser?.id
      if (!userId) {
        console.error("❌ InventoryPage: No user ID, cannot save")
        isSavingRef.current = false
        return false
      }

      const adminId = getAdminIdForStorage(currentUser)
      if (!adminId) {
        console.error('❌ InventoryPage: Invalid adminId, cannot save')
        isSavingRef.current = false
        return false
      }
      console.log(`💾 InventoryPage: Saving ${updatedInventory.length} products`)
      
      // Read shared data INCLUDING deleted items to preserve them
      const sharedData = await hybridReadAllSharedData(adminId)
      
      // Get existing deleted items from storage
      const existingDeletedItems = (sharedData.inventory || []).filter(item => item.deletedAt != null)
      
      // Get non-deleted items from updatedInventory
      const nonDeletedItems = updatedInventory.filter(item => !item.deletedAt)
      
      // Get newly deleted items from updatedInventory
      const newlyDeletedItems = updatedInventory.filter(item => item.deletedAt != null)
      
      // Combine: non-deleted + newly deleted + existing deleted (avoiding duplicates)
      const preservedDeletedItems = existingDeletedItems.filter(
        existing => !updatedInventory.some(updated => updated.id === existing.id)
      )
      
      const allItems = [
        ...nonDeletedItems,
        ...newlyDeletedItems,
        ...preservedDeletedItems
      ]
      
      console.log(`📦 InventoryPage: Saving ${allItems.length} total items (${nonDeletedItems.length} active, ${newlyDeletedItems.length} newly deleted, ${preservedDeletedItems.length} previously deleted)`)
      
      await hybridWriteAllSharedData({
        ...sharedData,
        inventory: allItems
      }, adminId)
      
      console.log(`✅ InventoryPage: Successfully saved inventory`)
      
      // Update local state immediately BEFORE clearing the lock
      setInventory(updatedInventory)
      
      // Also update parent component if callback provided
      if (onInventoryChange) {
        onInventoryChange(updatedInventory)
      }
      
      // CRITICAL: Wait a moment to ensure state update propagates before allowing auto-refresh
      await new Promise(resolve => setTimeout(resolve, 100))
      
      isSavingRef.current = false // Clear flag after state updates complete
      return true
    } catch (error) {
      console.error("❌ Error saving inventory:", error)
      isSavingRef.current = false // Clear flag on error too
      return false
    }
  }

  // Load inventory on mount and set up real-time sync
  useEffect(() => {
    loadInventory()
    
    // Subscribe to real-time changes - do surgical updates for better performance
    const unsubscribe = addChangeListener('inventory', (event) => {
      console.log('📦 Real-time inventory update:', event.eventType, event.data?.id)
      if (event.eventType === 'UPDATE' && event.data) {
        // If item was soft-deleted, remove it from UI
        if (event.data.deletedAt || event.data.deleted_at) {
          setInventory(prev => prev.filter(item => item.id !== event.data.id))
        } else {
          // Surgical update - only update the changed item
          setInventory(prev => prev.map(item => 
            item.id === event.data.id ? { ...item, ...event.data } : item
          ))
        }
      } else if (event.eventType === 'INSERT' && event.data) {
        // Add new item to top of list
        setInventory(prev => [event.data, ...prev.filter(i => i.id !== event.data.id)])
      } else if (event.eventType === 'DELETE' && event.data?.id) {
        // Remove deleted item
        setInventory(prev => prev.filter(item => item.id !== event.data.id))
      } else {
        // Fall back to full reload for unknown events
        loadInventory()
      }
    })
    
    // Fallback polling only if real-time is not active (every 60s)
    const interval = setInterval(() => {
      if (!isRealtimeSyncActive()) {
        loadInventory()
      }
    }, 60000)
    
    return () => {
      unsubscribe()
      clearInterval(interval)
    }
  }, [currentUser?.id, selectedBranchId]) // Reload when user or branch changes

  // Debounce search for better performance
  const debouncedSearch = useDebounce(searchTerm, 300)

  // Helper functions for expiry status
  const isExpired = (expiryDate) => {
    if (!expiryDate) return false
    return new Date(expiryDate) < new Date()
  }

  const isExpiringSoon = (expiryDate) => {
    if (!expiryDate) return false
    const expiry = new Date(expiryDate)
    const today = new Date()
    const daysUntilExpiry = Math.ceil((expiry - today) / (1000 * 60 * 60 * 24))
    return daysUntilExpiry <= 7 && daysUntilExpiry >= 0
  }

  const isValidProduct = (expiryDate) => {
    if (!expiryDate) return true // Products without expiry are considered valid
    return !isExpired(expiryDate) && !isExpiringSoon(expiryDate)
  }

  const lowStockItems = inventory.filter((item) => item.quantity <= item.reorderLevel)
  const expiredItems = inventory.filter((item) => isExpired(item.expiryDate))
  const expiringSoonItems = inventory.filter((item) => isExpiringSoon(item.expiryDate))

  const filteredInventory = inventory.filter((item) => {
    // Filter out soft-deleted items
    if (item.deletedAt) return false
    
    const matchesCategory = selectedCategory === "All" || item.category === selectedCategory
    const matchesSearch = 
      item.name.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      item.sku.toLowerCase().includes(debouncedSearch.toLowerCase())
    
    // Apply expiry filter
    let matchesExpiry = true
    if (selectedExpiryFilter === "Expired") {
      matchesExpiry = isExpired(item.expiryDate)
    } else if (selectedExpiryFilter === "Expiring Soon (7 days)") {
      matchesExpiry = isExpiringSoon(item.expiryDate)
    } else if (selectedExpiryFilter === "Valid") {
      matchesExpiry = isValidProduct(item.expiryDate)
    }
    
    // Apply stock filter
    let matchesStock = true
    if (selectedStockFilter === "Low Stock") {
      matchesStock = item.quantity > 0 && item.quantity <= item.reorderLevel
    } else if (selectedStockFilter === "Out of Stock") {
      matchesStock = item.quantity === 0
    } else if (selectedStockFilter === "In Stock") {
      matchesStock = item.quantity > item.reorderLevel
    }
    
    return matchesCategory && matchesSearch && matchesExpiry && matchesStock
  })

  // Pagination logic
  const totalItems = filteredInventory.length
  const totalPages = Math.ceil(totalItems / itemsPerPage)
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedInventory = filteredInventory.slice(startIndex, endIndex)

  // Reset to page 1 when filters change
  const handleFilterChange = (setter) => (value) => {
    setter(value)
    setCurrentPage(1)
  }

  const handlePageChange = (page) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleItemsPerPageChange = (newItemsPerPage) => {
    setItemsPerPage(newItemsPerPage)
    setCurrentPage(1)
  }

  const handleEditClick = (product) => {
    setSelectedProduct(product)
    setShowEditModal(true)
  }

  const handleBarcodeClick = (product) => {
    setSelectedProduct(product)
    setShowBarcodeModal(true)
  }

  const handleAdjustmentClick = (product) => {
    setSelectedProduct(product)
    setShowAdjustmentModal(true)
  }

  const handleSaveAdjustment = async (adjustment) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        alert('User not authenticated')
        return
      }

      const adminId = getAdminIdForStorage(currentUser)
      console.log(`📊 InventoryPage: Saving stock adjustment`)
      
      // Read current shared data
      const sharedData = await hybridReadAllSharedData(adminId)
      
      // Update product quantity
      const updatedInventory = inventory.map((item) => 
        item.id === adjustment.productId 
          ? { ...item, quantity: adjustment.newStock }
          : item
      )

      // Add adjustment to history
      const stockAdjustments = sharedData.stockAdjustments || []
      // ✅ FIX: Add branchId to stock adjustment for proper branch filtering
      adjustment.branchId = currentUser?.branchId || selectedBranchId || null
      stockAdjustments.push(adjustment)

      // Save everything to shared storage
      await hybridWriteAllSharedData({
        ...sharedData,
        inventory: updatedInventory,
        stockAdjustments: stockAdjustments
      }, adminId)

      // Log activity
      const product = inventory.find(item => item.id === adjustment.productId)
      await logActivity(
        ACTIVITY_TYPES.STOCK_ADJUSTED,
        `Stock adjusted: ${product?.name} from ${adjustment.oldStock} to ${adjustment.newStock}`,
        {
          productId: adjustment.productId,
          productName: product?.name,
          oldStock: adjustment.oldStock,
          newStock: adjustment.newStock,
          reason: adjustment.reason
        },
        currentUser
      )

      // Update local state
      setInventory(updatedInventory)
      if (onInventoryChange) {
        onInventoryChange(updatedInventory)
      }
      setShowAdjustmentModal(false)
      
      console.log(`✅ InventoryPage: Stock adjustment saved successfully`)
      alert(`Stock adjustment applied successfully! New stock: ${adjustment.newStock}`)
    } catch (error) {
      console.error('Error saving adjustment:', error)
      alert('Failed to save stock adjustment')
    }
  }

  const handleSaveProduct = async (updatedProduct) => {
    const updatedInventory = inventory.map((item) => (item.id === updatedProduct.id ? updatedProduct : item))
    const saved = await saveInventory(updatedInventory)
    
    if (saved) {
      setShowEditModal(false)
      
      // Log activity
      logActivity(
        ACTIVITY_TYPES.PRODUCT_UPDATED || 'product-updated',
        `Updated product: ${updatedProduct.name}`,
        {
          productId: updatedProduct.id,
          productName: updatedProduct.name,
          category: updatedProduct.category
        },
        currentUser
      )
      
      alert(`Product "${updatedProduct.name}" has been updated successfully`)
    } else {
      alert('Failed to save changes. Please try again.')
    }
  }

  const handleDeleteProduct = async (productId) => {
    const product = inventory.find(item => item.id === productId)
    if (!product) {
      console.error(`❌ Product not found for deletion`)
      return
    }
    
    console.log(`🗑️ InventoryPage: Soft deleting product`)
    
    try {
      // Use hybridDelete for direct Supabase soft-delete
      await hybridDelete('inventory', productId)
      
      // Update local state immediately — remove from UI
      const updatedInventory = inventory.filter(item => item.id !== productId)
      setInventory(updatedInventory)
      setShowEditModal(false)
      
      // Log activity
      logActivity(
        ACTIVITY_TYPES.PRODUCT_DELETED || 'product-deleted',
        `Deleted product: ${product.name}`,
        {
          productId: productId,
          productName: product.name,
          category: product.category
        },
        currentUser
      )
      
      console.log(`✅ InventoryPage: Product deleted successfully`)
      
      alert(`Product "${product.name}" has been deleted successfully`)
    } catch (error) {
      console.error(`❌ Failed to delete product:`, error)
      alert('Failed to delete product. Please try again.')
    }
  }

  const handleAddProduct = async (newProduct) => {
    // Determine branch for the product
    // Admin: use selected branch or null (shared inventory)
    // Manager/Cashier: use their assigned branch
    const branchId = isAdmin 
      ? (selectedBranchId || null) 
      : (currentUser?.branchId || null)
    
    const newId = crypto.randomUUID()
    const barcodeTimestamp = Date.now().toString().slice(-8)
    const randomDigits = Math.floor(Math.random() * 1000).toString().padStart(3, '0')
    
    const productToAdd = {
      ...newProduct,
      id: newId,
      barcode: `${barcodeTimestamp}${randomDigits}`,
      branchId: branchId,
      createdBy: currentUser?.id,
      createdAt: new Date().toISOString()
    }
    
    console.log(`➕ InventoryPage: Adding new product: ${newProduct.name}`)
    const saved = await saveInventory([...inventory, productToAdd])
    
    if (saved) {
      setShowAddModal(false)
      
      // Log activity
      logActivity(
        ACTIVITY_TYPES.PRODUCT_ADDED,
        `Added new product: ${newProduct.name}`,
        {
          productId: productToAdd.id,
          productName: newProduct.name,
          quantity: newProduct.quantity,
          category: newProduct.category
        },
        currentUser
      )
      
      console.log(`✅ InventoryPage: Product ${productToAdd.id} added successfully`)
      alert(`Product "${newProduct.name}" has been added successfully`)
    } else {
      alert('Failed to add product. Please try again.')
    }
  }

  const handleSaveStockCount = async (updatedInventory) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        alert('User not authenticated')
        return
      }

      console.log(`📊 InventoryPage: Saving stock count with ${updatedInventory.length} products`)
      await saveInventory(updatedInventory)

      setShowStockCountModal(false)
      alert('Stock count completed successfully!')
    } catch (error) {
      console.error('Error saving stock count:', error)
      alert('Failed to save stock count. Please try again.')
    }
  }

  const exportToCSV = () => {
    const headers = ["Name", "SKU", "Category", "Stock", "Reorder Level", "Price"]
    const rows = filteredInventory.map(item => [
      item.name,
      item.sku,
      item.category || "Other",
      item.quantity,
      item.reorderLevel,
      item.price
    ])
    
    const csvContent = [
      headers.join(","),
      ...rows.map(row => row.join(","))
    ].join("\n")
    
    const blob = new Blob([csvContent], { type: "text/csv" })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `inventory-${new Date().toISOString().split("T")[0]}.csv`
    a.click()
    window.URL.revokeObjectURL(url)
  }



  return (
    <div className="flex flex-col h-full">
      <TopBar
        title="Inventory Management"
        subtitle={canEdit ? "Track stock levels and manage products" : "View stock levels and product information"}
        actions={[
          ...(canEdit ? [
            <button
              key="stock-count"
              onClick={() => setShowStockCountModal(true)}
              className="group relative px-5 py-3.5 bg-linear-to-b from-white/90 to-white/70 dark:from-slate-800/90 dark:to-slate-800/70 backdrop-blur-md border border-slate-200/50 dark:border-slate-700/50 rounded-xl font-semibold text-slate-700 dark:text-slate-200 shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-[1.03] hover:-translate-y-0.5"
            >
              <div className="flex items-center gap-2.5">
                <Package className="w-5 h-5" />
                <div className="text-left">
                  <div className="text-sm font-bold leading-tight">Stock Count</div>
                  <div className="text-xs opacity-70 font-normal">Verify inventory</div>
                </div>
              </div>
              <div className="absolute inset-0 rounded-xl bg-linear-to-r from-blue-500/0 via-blue-500/5 to-blue-500/0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
            </button>,
          ] : []),
          <button
            key="export"
            onClick={exportToCSV}
            className="group relative px-5 py-3.5 bg-linear-to-b from-white/90 to-white/70 dark:from-slate-800/90 dark:to-slate-800/70 backdrop-blur-md border border-slate-200/50 dark:border-slate-700/50 rounded-xl font-semibold text-slate-700 dark:text-slate-200 shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-[1.03] hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-2.5">
              <TableIcon className="w-5 h-5" />
              <div className="text-left">
                <div className="text-sm font-bold leading-tight">Export CSV</div>
                <div className="text-xs opacity-70 font-normal">Download data</div>
              </div>
            </div>
            <div className="absolute inset-0 rounded-xl bg-linear-to-r from-green-500/0 via-green-500/5 to-green-500/0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
          </button>,
          ...(canEdit ? [
            <button
              key="add"
              onClick={() => setShowAddModal(true)}
              className="group relative px-5 py-3.5 bg-linear-to-b from-blue-600 to-blue-700 dark:from-blue-500 dark:to-blue-600 border border-blue-500/50 rounded-xl font-semibold text-white shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-[1.03] hover:-translate-y-0.5"
            >
              <div className="flex items-center gap-2.5">
                <Plus className="w-5 h-5" />
                <div className="text-left">
                  <div className="text-sm font-bold leading-tight">Add Product</div>
                  <div className="text-xs opacity-90 font-normal">Create new item</div>
                </div>
              </div>
              <div className="absolute inset-0 rounded-xl bg-linear-to-r from-white/0 via-white/10 to-white/0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
            </button>,
          ] : []),
        ]}
      />

      <div className="p-6 flex-1 overflow-auto">
        {/* Branch Filter Header for Admin */}
        {isAdmin && (
          <div className="mb-4">
            <BranchFilterHeader 
              title={selectedBranchId 
                ? `${branches.find(b => b.id === selectedBranchId)?.name || 'Branch'} Inventory`
                : 'All Branches Inventory'
              }
              description={selectedBranchId 
                ? 'Showing products for selected branch only'
                : 'Showing all products across branches'
              }
            />
          </div>
        )}
        
        {/* Branch Badge for non-Admin users */}
        {!isAdmin && currentUser?.branchId && (
          <div className="mb-4 flex items-center gap-2">
            <BranchBadge />
            <span className="text-sm text-muted-foreground">
              Viewing inventory for your branch
            </span>
          </div>
        )}
        
        {/* Alert Cards - Compact and Clickable */}
        <div className="mb-4 flex flex-wrap gap-3">
          {/* Expired Products Alert */}
          {expiredItems.length > 0 && (
            <button
              onClick={() => setSelectedExpiryFilter("Expired")}
              className="flex items-center gap-2 bg-destructive/10 hover:bg-destructive/20 border border-destructive rounded-lg px-3 py-2 transition-all cursor-pointer"
            >
              <span className="text-destructive font-semibold text-sm">⛔ {expiredItems.length} Expired</span>
            </button>
          )}

          {/* Expiring Soon Alert */}
          {expiringSoonItems.length > 0 && (
            <button
              onClick={() => setSelectedExpiryFilter("Expiring Soon (7 days)")}
              className="flex items-center gap-2 bg-yellow-100 hover:bg-yellow-200 dark:bg-yellow-900/20 dark:hover:bg-yellow-900/30 border border-yellow-500 rounded-lg px-3 py-2 transition-all cursor-pointer"
            >
              <span className="text-yellow-700 dark:text-yellow-500 font-semibold text-sm">⚠️ {expiringSoonItems.length} Expiring Soon</span>
            </button>
          )}

          {/* Low Stock Alert */}
          {lowStockItems.length > 0 && (
            <button
              onClick={() => {
                setSelectedExpiryFilter("All")
                setSelectedCategory("All")
                // We don't have a direct filter for low stock, but we can show all and user can see red indicators
              }}
              className="flex items-center gap-2 bg-destructive/10 hover:bg-destructive/20 border border-destructive/50 rounded-lg px-3 py-2 transition-all cursor-pointer"
            >
              <span className="text-destructive font-semibold text-sm">📦 {lowStockItems.length} Low Stock</span>
            </button>
          )}
        </div>

        {/* Filters Section */}
        <div className="mb-6 bg-card border-2 border-border rounded-lg p-4 shadow-sm">
          <div className="flex flex-col gap-4">
            {/* Search */}
            <div className="flex-1">
              <input
                type="text"
                placeholder="Search products by name or SKU..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              />
            </div>

            <div className="flex flex-col md:flex-row gap-4">
              {/* Category Filter */}
              <div className="flex-1">
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Category</label>
                <select
                  value={selectedCategory}
                  onChange={(e) => handleFilterChange(setSelectedCategory)(e.target.value)}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground font-semibold"
                >
                  {CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {/* Stock Status Filter */}
              <div className="flex-1">
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Stock Status</label>
                <select
                  value={selectedStockFilter}
                  onChange={(e) => handleFilterChange(setSelectedStockFilter)(e.target.value)}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground font-semibold"
                >
                  {STOCK_FILTERS.map(filter => (
                    <option key={filter} value={filter}>{filter}</option>
                  ))}
                </select>
              </div>

              {/* Expiry Filter */}
              <div className="flex-1">
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Expiry Status</label>
                <select
                  value={selectedExpiryFilter}
                  onChange={(e) => handleFilterChange(setSelectedExpiryFilter)(e.target.value)}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground font-semibold"
                >
                  {EXPIRY_FILTERS.map(filter => (
                    <option key={filter} value={filter}>{filter}</option>
                  ))}
                </select>
              </div>
            </div>

          {/* Filter Stats */}
          <div className="flex gap-4 mt-3 text-sm flex-wrap">
            <span className="text-muted-foreground">
              Showing <span className="font-semibold text-foreground">{paginatedInventory.length}</span> of{" "}
              <span className="font-semibold text-foreground">{filteredInventory.length}</span> filtered
              {filteredInventory.length !== inventory.length && (
                <span> (total: {inventory.length})</span>
              )}
            </span>
            {lowStockItems.length > 0 && (
              <span className="text-destructive font-semibold">
                • {lowStockItems.length} low stock
              </span>
            )}
            {expiredItems.length > 0 && (
              <span className="text-destructive font-semibold">
                • {expiredItems.length} expired
              </span>
            )}
            {expiringSoonItems.length > 0 && (
              <span className="text-yellow-600 font-semibold">
                • {expiringSoonItems.length} expiring soon
              </span>
            )}
          </div>
          </div>
        </div>

        <InventoryTable 
          items={paginatedInventory} 
          onEdit={canEdit ? handleEditClick : undefined} 
          onBarcode={handleBarcodeClick}
          onAdjust={canEdit ? handleAdjustmentClick : undefined}
          readOnly={!canEdit}
        />

        {/* Pagination */}
        {totalItems > 10 && (
          <Pagination
            currentPage={currentPage}
            totalItems={totalItems}
            itemsPerPage={itemsPerPage}
            onPageChange={handlePageChange}
            onItemsPerPageChange={handleItemsPerPageChange}
          />
        )}
      </div>

      {showBarcodeModal && selectedProduct && (
        <BarcodeModal product={selectedProduct} onClose={() => setShowBarcodeModal(false)} />
      )}

      {canEdit && showEditModal && selectedProduct && (
        <EditProductModal
          product={selectedProduct}
          onSave={handleSaveProduct}
          onClose={() => setShowEditModal(false)}
          onDelete={handleDeleteProduct}
          onBarcode={handleBarcodeClick}
        />
      )}

      {canEdit && showAdjustmentModal && selectedProduct && (
        <StockAdjustmentModal
          product={selectedProduct}
          currentUser={currentUser}
          onSave={handleSaveAdjustment}
          onClose={() => setShowAdjustmentModal(false)}
        />
      )}

      {canEdit && showAddModal && <AddProductModal onAdd={handleAddProduct} onClose={() => setShowAddModal(false)} />}

      {canEdit && showStockCountModal && (
        <StockCountModal
          inventory={inventory}
          onSave={handleSaveStockCount}
          onClose={() => setShowStockCountModal(false)}
        />
      )}
    </div>
  )
}
