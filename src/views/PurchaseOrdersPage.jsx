"use client"

import { useState, useEffect, useRef } from "react"
import { Plus, Minus } from "lucide-react"
import TopBar from "../components/TopBar"
import { readData, writeData, readSharedData, writeSharedData } from "../utils/storage"
import { getAdminIdForStorage } from "../utils/auth"
import { createUserSnapshot } from "../utils/userTracking"
import { useBranchContext } from "../contexts/BranchContext"
import { hasPermission, canEditModule, isAdmin as checkIsAdmin, isManager as checkIsManager } from "../utils/branchUtils"
import { BranchFilterHeader, BranchBadge } from "../components/BranchSelector"
import { addChangeListener, isRealtimeSyncActive } from "../lib/realtimeSync"
import { BUSINESS_INFO } from "../lib/settings"
import { toast } from "sonner"

const PO_STATUSES = ["draft", "ordered", "partially_received", "received", "cancelled"]
const STATUS_LABELS = {
  draft: "Draft",
  ordered: "Ordered",
  partially_received: "Partially Received",
  received: "Received",
  cancelled: "Cancelled"
}
const STATUS_COLORS = {
  draft: "bg-gray-100 text-gray-800 border-gray-300",
  ordered: "bg-blue-100 text-blue-800 border-blue-300",
  partially_received: "bg-yellow-100 text-yellow-800 border-yellow-300",
  received: "bg-green-100 text-green-800 border-green-300",
  cancelled: "bg-red-100 text-red-800 border-red-300"
}

export default function PurchaseOrdersPage({ currentUser, onInventoryChange }) {
  const { selectedBranchId, branches } = useBranchContext()
  const isAdmin = checkIsAdmin(currentUser)
  const isManager = checkIsManager(currentUser)
  const canCreatePO = canEditModule(currentUser, 'purchase_orders') || hasPermission(currentUser, 'can_create_purchase_orders')
  const [purchaseOrders, setPurchaseOrders] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [inventory, setInventory] = useState([])
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showDetailsModal, setShowDetailsModal] = useState(false)
  const [selectedPO, setSelectedPO] = useState(null)
  const [filterStatus, setFilterStatus] = useState("all")
  
  // FIX #1: Prevent triple loadData() calls on mount
  const isInitialMount = useRef(true)
  const isLoadingData = useRef(false)
  const lastModifiedPOId = useRef(null) // FIX #3: Track which PO was modified
  const pendingLocalPOIdsRef = useRef(new Set()) // Prevent background refresh from dropping just-created/updated POs
  // Refs to hold latest values for listeners registered once on mount
  const currentUserRef = useRef(currentUser)
  const selectedBranchIdRef = useRef(selectedBranchId)
  // Keep refs current on every render (no listener re-registration needed)
  useEffect(() => {
    currentUserRef.current = currentUser
    selectedBranchIdRef.current = selectedBranchId
  }, [currentUser, selectedBranchId])

  const getPOUpdateTimestamp = (po) => {
    if (!po) return 0
    const ts = po.updatedAt || po.receivedAt || po.createdAt || po.orderDate
    if (!ts) return 0
    const parsed = new Date(ts).getTime()
    return Number.isFinite(parsed) ? parsed : 0
  }

  const mergePurchaseOrdersSafely = (prevPOs, incomingPOs) => {
    const prevById = new Map(prevPOs.map(po => [po.id, po]))
    const incomingById = new Map(incomingPOs.map(po => [po.id, po]))
    const pendingIds = pendingLocalPOIdsRef.current

    const merged = incomingPOs.map(incoming => {
      const local = prevById.get(incoming.id)
      if (!local) return incoming

      const isPending = pendingIds.has(incoming.id)
      const localTs = getPOUpdateTimestamp(local)
      const incomingTs = getPOUpdateTimestamp(incoming)

      // If this PO was just changed locally, never allow older incoming snapshots to roll it back.
      if (isPending && localTs > incomingTs) {
        return {
          ...incoming,
          ...local,
          items: local.items || incoming.items || []
        }
      }

      return {
        ...local,
        ...incoming,
        items: incoming.items || local.items || []
      }
    })

    // Keep pending local POs that are still missing from incoming snapshot (eventual consistency window).
    for (const local of prevPOs) {
      if (pendingIds.has(local.id) && !incomingById.has(local.id)) {
        merged.unshift(local)
      }
    }

    return merged
  }

  // Load data from storage
  const loadData = async (force = false) => {
    // FIX #1: Prevent concurrent loads unless forced
    if (!force && isLoadingData.current) {
      console.log('⏩ Skipping loadData - already loading')
      return
    }
    
    try {
      isLoadingData.current = true
      const userId = currentUser?.id
      if (!userId) {
        isLoadingData.current = false
        return
      }

      // Load shared data (purchase orders, suppliers, and inventory)
      const adminId = getAdminIdForStorage(currentUser)
      console.log(`🔍 PurchaseOrdersPage: Loading data (Role: ${currentUser.role})`)
      
      const sharedData = await readSharedData(adminId)
      let poData = sharedData.purchaseOrders || []
      const totalCount = poData.length
      console.log(`📦 PurchaseOrdersPage: Loaded ${totalCount} purchase orders`)
      
      // Filter by branch based on user role
      // Admin: can see all or filter by selected branch
      // Manager/Cashier: see their branch + shared POs (no branchId)
      if (isManager || currentUser?.role === 'cashier') {
        // Non-admin users see their branch + shared POs
        poData = poData.filter(po => !po.branchId || po.branchId === currentUser.branchId)
        console.log(`🏪 Filtered to ${poData.length} POs for user branch`)
      } else if (isAdmin && selectedBranchId) {
        // Admin with branch filter - include shared POs
        poData = poData.filter(po => !po.branchId || po.branchId === selectedBranchId)
        console.log(`🏪 Admin filtered to ${poData.length} POs for selected branch`)
      }
      
      // Debug: Log PO statuses
      if (poData.length > 0) {
        const statusBreakdown = poData.reduce((acc, po) => {
          acc[po.status] = (acc[po.status] || 0) + 1
          return acc
        }, {})
        console.log(`📊 PO Status Breakdown:`, statusBreakdown)
      }
      
      setPurchaseOrders(poData)
      setSuppliers(sharedData.suppliers || [])
      setInventory(sharedData.inventory || [])
    } catch (error) {
      console.error("Error loading data:", error)
    } finally {
      isLoadingData.current = false
    }
  }

  // Effect 1: data loading — runs on initial mount and when user/branch changes
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false
      loadData()
    } else {
      console.log('⏩ Skipping loadData - dependency change after mount')
    }
  }, [currentUser, selectedBranchId])

  // Effect 2: register all real-time listeners ONCE on mount (empty deps prevents duplicate registration)
  // Handlers use currentUserRef/selectedBranchIdRef to always have fresh values without re-registering
  useEffect(() => {
    // Real-time listener for purchase orders - surgical updates
    // IMPORTANT: Preserve items since they're in a separate table and not included in real-time events
    const unsubscribePO = addChangeListener('purchase_orders', (event) => {
      if (event.eventType === 'UPDATE' && event.data) {
        pendingLocalPOIdsRef.current.delete(event.data.id)
        setPurchaseOrders(prev => {
          const existingPO = prev.find(po => po.id === event.data.id)
          if (!existingPO) return prev // PO not found locally
          
          // ONLY update if status actually changed (the only thing user sees)
          // Ignore all other fields (timestamps, amounts, etc) to prevent flicker
          if (existingPO.status === event.data.status) {
            // FIX: Even if status hasn't changed, update if items were newly fetched
            // This happens when another user creates a PO and items arrive via real-time
            const existingItemCount = existingPO.items?.length || 0
            const newItemCount = event.data.items?.length || 0
            if (existingItemCount === 0 && newItemCount > 0) {
              console.log(`📦 PO Real-time: Updating items for ${event.data.id} (${newItemCount} items fetched)`)
              return prev.map(po => po.id === event.data.id ? { ...po, items: event.data.items, totalAmount: event.data.totalAmount || po.totalAmount } : po)
            }
            console.log('📦 PO Real-time: Skipping update (no status/items change)', event.data?.id, event.data.status)
            return prev // Same status + same items = no visual change, prevent re-render
          }
          
          console.log('📦 PO Real-time: Updating', event.data?.id, existingPO.status, '→', event.data.status)
          
          return prev.map(po => {
            if (po.id === event.data.id) {
              // Preserve existing items if the event data doesn't have them
              return { ...po, ...event.data, items: event.data.items || po.items || [] }
            }
            return po
          })
        })
      } else if (event.eventType === 'INSERT' && event.data) {
        pendingLocalPOIdsRef.current.delete(event.data.id)
        setPurchaseOrders(prev => {
          // Check if we already have this PO locally (with items)
          const existingPO = prev.find(p => p.id === event.data.id)
          if (existingPO) {
            // Already exists - update if status changed OR if items were newly fetched
            const statusChanged = existingPO.status !== event.data.status
            const itemsArrived = (!existingPO.items || existingPO.items.length === 0) && event.data.items?.length > 0
            if (!statusChanged && !itemsArrived) {
              return prev // Already have this exact data
            }
            return prev.map(p => p.id === event.data.id 
              ? { ...p, ...event.data, items: event.data.items || p.items || [] }
              : p
            )
          }
          // New PO, add it
          console.log('📦 PO Real-time: INSERT new PO', event.data?.id)
          return [event.data, ...prev]
        })
      } else if (event.eventType === 'DELETE' && event.data?.id) {
        pendingLocalPOIdsRef.current.delete(event.data.id)
        setPurchaseOrders(prev => prev.filter(po => po.id !== event.data.id))
      }
    })
    
    // CENTRALIZED FIX: Listen for background Supabase data refresh
    // readSharedData() notifies via storageRefresh with hybridReadAll data (IndexedDB + enriched items)
    const handleStorageRefresh = (event) => {
      const { data, source } = event.detail || {}
      if (source !== 'background-cache' || !data?.purchaseOrders) return

      const cu = currentUserRef.current
      const sbId = selectedBranchIdRef.current
      const isManagerCurrent = checkIsManager(cu)
      const isAdminCurrent = checkIsAdmin(cu)

      let poData = data.purchaseOrders
      if (isManagerCurrent || cu?.role === 'cashier') {
        poData = poData.filter(po => !po.branchId || po.branchId === cu.branchId)
      } else if (isAdminCurrent && sbId) {
        poData = poData.filter(po => !po.branchId || po.branchId === sbId)
      }

      console.log(`📦 PO storageRefresh: Updating with ${poData.length} POs from background cache`)
      setPurchaseOrders(prev => mergePurchaseOrdersSafely(prev, poData))
      if (data.suppliers) setSuppliers(data.suppliers)
      if (data.inventory) setInventory(data.inventory)
    }
    window.addEventListener('storageRefresh', handleStorageRefresh)

    // CRITICAL: Listen for per-store dataRefresh from refreshFromSupabase
    // This delivers ACTUAL fresh Supabase data (not IndexedDB cache).
    // Without this, POs created by other users on different machines never appear
    // because hybridReadAll returns IndexedDB data first and the real Supabase fetch
    // only dispatches via this dataRefresh event.
    const handleDataRefresh = (event) => {
      const { storeName, data: freshData, source } = event.detail || {}
      if (source !== 'supabase-background' || !freshData) return

      const cu = currentUserRef.current
      const sbId = selectedBranchIdRef.current
      const isManagerCurrent = checkIsManager(cu)
      const isAdminCurrent = checkIsAdmin(cu)

      if (storeName === 'purchaseOrders') {
        let poData = freshData
        if (isManagerCurrent || cu?.role === 'cashier') {
          poData = poData.filter(po => !po.branchId || po.branchId === cu.branchId)
        } else if (isAdminCurrent && sbId) {
          poData = poData.filter(po => !po.branchId || po.branchId === sbId)
        }
        console.log(`📦 PO dataRefresh: Updating with ${poData.length} fresh POs from Supabase`)
        setPurchaseOrders(prev => mergePurchaseOrdersSafely(prev, poData))
      } else if (storeName === 'suppliers') {
        setSuppliers(freshData)
      } else if (storeName === 'inventory') {
        setInventory(freshData)
      }
    }
    window.addEventListener('dataRefresh', handleDataRefresh)

    // Listen to inventory changes since PO affects inventory
    const unsubscribeInventory = addChangeListener('inventory', (event) => {
      console.log('📦 PO Inventory update:', event.eventType)
      if (event.eventType === 'UPDATE' && event.data) {
        setInventory(prev => {
          const existing = prev.find(item => item.id === event.data.id)
          if (!existing) return prev
          
          // Only update if quantity or price actually changed (ignore timestamp updates)
          const quantityChanged = existing.quantity !== event.data.quantity
          const priceChanged = existing.price !== event.data.price && 
                              existing.selling_price !== event.data.selling_price
          
          if (!quantityChanged && !priceChanged) {
            return prev // No visual change
          }
          
          return prev.map(item => 
            item.id === event.data.id ? { ...item, ...event.data } : item
          )
        })
      } else if (event.eventType === 'INSERT' && event.data) {
        setInventory(prev => {
          // Check if already exists
          if (prev.find(i => i.id === event.data.id)) {
            return prev.map(i => i.id === event.data.id ? { ...i, ...event.data } : i)
          }
          return [event.data, ...prev]
        })
      }
    })
    
    // Supplier updates
    const unsubscribeSuppliers = addChangeListener('suppliers', (event) => {
      console.log('📦 PO Supplier update:', event.eventType)
      if (event.eventType === 'UPDATE' && event.data) {
        setSuppliers(prev => {
          const existing = prev.find(s => s.id === event.data.id)
          if (!existing) return prev
          
          // Only update if name or contact info changed (ignore timestamp updates)
          const nameChanged = existing.name !== event.data.name
          const contactChanged = existing.phone !== event.data.phone || 
                                existing.email !== event.data.email
          
          if (!nameChanged && !contactChanged) {
            return prev // No visual change
          }
          
          return prev.map(s => 
            s.id === event.data.id ? { ...s, ...event.data } : s
          )
        })
      } else if (event.eventType === 'INSERT' && event.data) {
        setSuppliers(prev => {
          // Check if already exists
          if (prev.find(s => s.id === event.data.id)) {
            return prev.map(s => s.id === event.data.id ? { ...s, ...event.data } : s)
          }
          return [event.data, ...prev]
        })
      }
    })
    
    // FIX #5: Removed 60s polling - real-time sync is sufficient and prevents unnecessary reloads
    
    return () => {
      unsubscribePO()
      unsubscribeInventory()
      unsubscribeSuppliers()
      window.removeEventListener('storageRefresh', handleStorageRefresh)
      window.removeEventListener('dataRefresh', handleDataRefresh)
    }
  }, []) // Empty deps: register listeners ONCE — refs keep values current

  // Save purchase orders to storage
  const savePurchaseOrders = async (updatedPOs, changedPOId = null) => {
    try {
      const userId = currentUser?.id
      if (!userId) return

      const adminId = getAdminIdForStorage(currentUser)
      console.log(`💾 PurchaseOrdersPage: Saving ${updatedPOs.length} purchase orders`)
      
      const sharedData = await readSharedData(adminId)
      // FIX #1: Only sync purchaseOrders to Supabase (not all 9 stores)
      // FIX: Only sync the specific changed PO (not all 15 POs)
      await writeSharedData({
        ...sharedData,
        purchaseOrders: updatedPOs
      }, adminId, null, { 
        changedStores: ['purchaseOrders'],
        changedIds: changedPOId ? { purchaseOrders: [changedPOId] } : null
      })
      // Note: setPurchaseOrders is now called by the caller, not here
      
      console.log(`✅ PurchaseOrdersPage: Successfully saved purchase orders`)
    } catch (error) {
      console.error("Error saving purchase orders:", error)
    }
  }

  const handleCreatePO = async (newPO) => {
    // Validate supplier is present (required by Supabase - supplier_id is NOT NULL)
    if (!newPO.supplierId) {
      console.error('❌ Cannot create PO without supplier - supplier_id is NOT NULL in database')
      toast.error('Please select a supplier before creating a purchase order')
      return
    }
    
    // Generate UUID for consistent ID system
    const newId = crypto.randomUUID()
    const poNumber = `PO-${Date.now().toString().slice(-5)}` // Use timestamp for readable PO number
    const userSnapshot = createUserSnapshot(currentUser)
    const timestamp = new Date().toISOString()
    
    // Calculate total amount from items
    const totalAmount = newPO.items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0)
    
    const poToAdd = {
      ...newPO,
      id: newId,
      poNumber,
      orderDate: timestamp,
      totalAmount, // Required by Supabase
      status: "draft",
      branchId: currentUser?.branchId || selectedBranchId || null,
      createdAt: timestamp,
      // supplierId is REQUIRED (NOT NULL in database)
      supplierId: newPO.supplierId,
      // Convert empty strings to null for optional date fields
      expectedDeliveryDate: newPO.expectedDeliveryDate || null,
      receivedDate: null, // Will be set when PO is marked received
    }
    
    const updatedPOs = [...purchaseOrders, poToAdd]

    // Optimistic update: show new PO immediately without waiting for real-time event
    pendingLocalPOIdsRef.current.add(newId)
    setPurchaseOrders(updatedPOs)
    setShowCreateModal(false)
    // Save in background
    await savePurchaseOrders(updatedPOs, newId) // FIX #3: Track modified PO
  }

  // Synchronous ref guard (prevents race condition on rapid clicks)
  const isUpdatingPOStatusRef = useRef(false)
  // State for button visual feedback (causes re-render to actually disable button)
  const [isUpdatingPOStatus, setIsUpdatingPOStatus] = useState(false)

  const handleUpdatePOStatus = async (poId, newStatus) => {
    // Synchronous guard: prevents double-fire even before React re-renders
    if (isUpdatingPOStatusRef.current) {
      console.warn(`⚠️ Ignoring duplicate status update for PO ${poId} → ${newStatus}`)
      return
    }
    isUpdatingPOStatusRef.current = true
    setIsUpdatingPOStatus(true)

    try {
      const userSnapshot = createUserSnapshot(currentUser)
      const timestamp = new Date().toISOString()
    
    // Create status change record
    const statusChange = {
      status: newStatus,
      timestamp: timestamp,
      changedBy: userSnapshot
    }

    // If marking as received, auto-create GRN (Goods Received Note)
    if (newStatus === "received") {
      try {
        const userId = currentUser?.id
        if (!userId) {
          toast.error('Authentication required: Please log in to complete the purchase order and update inventory.')
          return
        }

        const po = purchaseOrders.find(p => p.id === poId)
        if (!po) return
        
        // Check if PO has items - required for inventory update
        if (!po.items || po.items.length === 0) {
          toast.error('Cannot mark PO as received: No items found. Please ensure the PO has items before marking as received.')
          return
        }

        // Validate supplier is present (required by Supabase - supplier_id is NOT NULL)
        if (!po.supplierId) {
          toast.error('Cannot mark PO as received: Missing supplier information.')
          return
        }

        // Read admin-specific data
        const adminId = getAdminIdForStorage(currentUser)
        const sharedData = await readSharedData(adminId)
        const updatedInventory = [...(sharedData.inventory || [])]

        // Update inventory for all items in the PO
        po.items.forEach(item => {
          // Match by product ID first, then SKU, then product name (last resort)
          let inventoryIndex = updatedInventory.findIndex(p => p.id === item.productId)
          if (inventoryIndex === -1 && item.sku) {
            inventoryIndex = updatedInventory.findIndex(p => p.sku && p.sku === item.sku)
          }
          if (inventoryIndex === -1 && item.productName) {
            inventoryIndex = updatedInventory.findIndex(p => p.name && p.name.toLowerCase() === item.productName.toLowerCase())
          }
          if (inventoryIndex !== -1) {
            // Update existing product quantity
            updatedInventory[inventoryIndex].quantity += item.quantity
            // Update cost/selling price if provided
            if (item.costPrice || item.unitPrice) {
              updatedInventory[inventoryIndex].costPrice = item.costPrice || item.unitPrice
            }
            if (item.sellingPrice) {
              updatedInventory[inventoryIndex].sellingPrice = item.sellingPrice
              updatedInventory[inventoryIndex].price = item.sellingPrice
            }
            // Ensure existing inventory item has correct branchId
            if (!updatedInventory[inventoryIndex].branchId && po.branchId) {
              updatedInventory[inventoryIndex].branchId = po.branchId
            }
          } else {
            // Product not found in inventory by ID or SKU — add as new
            const barcodeTimestamp = Date.now().toString().slice(-8)
            const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0')
            const generatedBarcode = `${barcodeTimestamp}${random}`
            // Generate SKU if not provided — DB requires NOT NULL + UNIQUE
            const generatedSKU = item.sku || `PROD-${item.productName?.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'NEW'}${Date.now().toString(36).toUpperCase().slice(-4)}`
            
            updatedInventory.push({
              id: crypto.randomUUID(),
              name: item.productName,
              sku: generatedSKU,
              category: item.category || "Other",
              quantity: item.quantity,
              reorderLevel: 10,
              costPrice: item.costPrice || item.unitPrice,
              sellingPrice: item.sellingPrice || item.unitPrice * 1.3,
              price: item.sellingPrice || item.unitPrice * 1.3,
              barcode: generatedBarcode,
              branchId: po.branchId || currentUser?.branchId || selectedBranchId || null,
            })
          }
        })

        // ✅ FIX: Auto-create GRN when marking PO as received
        const grnNumber = `GRN-${Date.now().toString().slice(-5)}`
        // ✅ FIX: GRN branchId must match PO branchId for consistency
        const poBranchId = po.branchId || currentUser?.branchId || selectedBranchId || null
        const newGRN = {
          id: crypto.randomUUID(),
          grnNumber,
          poId: po.id,
          purchaseOrderId: po.id, // Supabase column name
          supplierId: po.supplierId, // Required by Supabase (NOT NULL)
          receivedDate: timestamp.split('T')[0], // Date format for Supabase (YYYY-MM-DD)
          items: po.items.map(item => ({
            productId: item.productId,
            productName: item.productName,
            sku: item.sku,
            orderedQuantity: item.quantity,
            receivedQuantity: item.quantity, // Assume full delivery
            unitPrice: item.unitPrice,
            isNewProduct: item.isNewProduct,
            costPrice: item.costPrice,
            sellingPrice: item.sellingPrice,
            category: item.category
          })),
          receivedBy: userSnapshot,
          branchId: poBranchId, // ✅ FIX: Inherit from PO, not from currentUser independently
          notes: `Auto-created from PO ${po.poNumber}. By: ${userSnapshot.name} (${userSnapshot.role})`,
          createdAt: timestamp,
          updatedAt: timestamp
        }

        // Calculate total cost for expense record
        const totalCost = po.items.reduce((sum, item) => 
          sum + (item.quantity * item.unitPrice), 0
        )

        // FIX #6: Assign totalAmount to GRN so it displays correctly
        newGRN.totalAmount = totalCost

        // Create expense entry for goods received from supplier
        const supplier = suppliers.find(s => s.id === po.supplierId)
        const supplierName = supplier?.name || "Unknown Supplier"
        
        const newExpense = {
          id: crypto.randomUUID(),
          description: `Goods received from ${supplierName} - ${grnNumber}`,
          category: 'Supplier Purchase',
          amount: totalCost,
          date: timestamp,
          expenseDate: timestamp.split('T')[0],
          paymentMethod: 'credit', // Indicates this is a credit purchase/debt
          notes: `Purchase Order: ${po.poNumber}. Items: ${po.items.map(i => i.productName).join(', ')}`,
          linkedGRN: newGRN.id,
          linkedSupplier: po.supplierId,
          branchId: poBranchId, // ✅ FIX: Match PO/GRN branchId
          createdAt: timestamp,
          updatedAt: timestamp
        }

        // Update PO status with user tracking and status history
        const updatedPOs = purchaseOrders.map(p => 
          p.id === poId ? { 
            ...p, 
            status: newStatus,
            receivedDate: timestamp.split('T')[0], // Date format for Supabase (YYYY-MM-DD)
            receivedBy: userSnapshot,
            receivedAt: timestamp,
            updatedBy: userSnapshot,
            updatedAt: timestamp,
            statusHistory: [...(p.statusHistory || []), statusChange]
          } : p
        )

        console.log(`📝 PurchaseOrdersPage: Creating GRN ${grnNumber} for PO ${po.poNumber}`)
        console.log(`💰 Creating expense record: ${BUSINESS_INFO.currency} ${totalCost.toLocaleString()}`)

        // Save ALL data together in one operation
        const dataToSave = {
          ...sharedData,
          inventory: updatedInventory,
          purchaseOrders: updatedPOs,
          goodsReceivedNotes: [...(sharedData.goodsReceivedNotes || []), newGRN],
          expenses: [...(sharedData.expenses || []), newExpense]
        }
        
        console.log(`💾 Saving: ${dataToSave.purchaseOrders.length} POs, ${dataToSave.goodsReceivedNotes.length} GRNs, ${dataToSave.inventory.length} inventory items`)

        // Optimistic update: show PO as received and inventory updated immediately
        pendingLocalPOIdsRef.current.add(poId)
        setPurchaseOrders(updatedPOs)
        setInventory(updatedInventory)
        
        // Save to storage - storageRefresh event will update UI
        // FIX #3: Store modified PO ID for selective background sync
        lastModifiedPOId.current = poId
        // FIX #1: Only sync changed stores to Supabase (POs, GRNs, inventory, expenses)
        // This avoids re-syncing transactions, suppliers, customers, etc.
        // FIX: Pass changedIds so syncToSupabase only upserts the specific records that changed
        // This eliminates write amplification (15 PO upserts → 1, 60+ real-time events → ~4)
        const originalMap = new Map((sharedData.inventory || []).map(i => [i.id, i]))
        const changedInventoryIds = updatedInventory
          .filter(item => {
            const original = originalMap.get(item.id)
            return !original || item.quantity !== original.quantity
          })
          .map(item => item.id)
        const saved = await writeSharedData(dataToSave, adminId, null, { 
          changedStores: ['purchaseOrders', 'goodsReceivedNotes', 'inventory', 'expenses'],
          changedIds: {
            purchaseOrders: [poId],
            goodsReceivedNotes: [newGRN.id],
            expenses: [newExpense.id],
            inventory: changedInventoryIds.length > 0 ? changedInventoryIds : undefined
          }
        })
        
        if (!saved) {
          throw new Error('Failed to save data to storage')
        }
        
        // ✅ FIX: Also write expense to user-specific storage so it shows in ExpensesPage
        // ExpensesPage reads from readData(userId).expenses, not sharedData.expenses
        try {
          const userData = await readData(userId)
          const userExpenses = userData.expenses || []
          await writeData({
            ...userData,
            expenses: [...userExpenses, newExpense]
          }, userId)
        } catch (expError) {
          console.error('Failed to write expense to user storage:', expError)
        }
        
        console.log(`✅ PurchaseOrdersPage: Successfully created GRN and updated inventory for PO ${po.poNumber}`)

        // Notify parent of inventory change so other views pick it up immediately
        if (onInventoryChange) {
          onInventoryChange(updatedInventory)
        }

        toast.success('Purchase Order marked as received!', {
          description: `GRN ${grnNumber} created • Inventory updated • Expense recorded • By: ${userSnapshot.name}`
        })
      } catch (error) {
        console.error("Error updating inventory:", error)
        toast.error('Failed to update inventory', {
          description: `${error.message || 'Unknown error'}. Please try again.`
        })
      }
    } else {
      // Just update status for other transitions with user tracking
      const updatedPOs = purchaseOrders.map(po => 
        po.id === poId ? { 
          ...po, 
          status: newStatus,
          updatedBy: userSnapshot,
          updatedAt: timestamp,
          statusHistory: [...(po.statusHistory || []), statusChange]
        } : po
      )
      
      // Optimistic update: show status change immediately without waiting for real-time event
      pendingLocalPOIdsRef.current.add(poId)
      setPurchaseOrders(updatedPOs)
      // Save to storage
      await savePurchaseOrders(updatedPOs, poId) // FIX #3: Track modified PO
      
      const statusLabel = newStatus === 'ordered' ? 'confirmed' : newStatus
      toast.success(`Purchase Order ${statusLabel} successfully`)
    }
    } finally {
      isUpdatingPOStatusRef.current = false
      setIsUpdatingPOStatus(false)
    }
  }

  const filteredPOs = purchaseOrders.filter(po => 
    filterStatus === "all" || po.status === filterStatus
  ).sort((a, b) => {
    // Sort by createdAt (full timestamp) for correct chronological order
    // orderDate is just a date (YYYY-MM-DD) so same-day POs sort arbitrarily
    const dateA = new Date(a.createdAt || a.orderDate || 0)
    const dateB = new Date(b.createdAt || b.orderDate || 0)
    return dateB - dateA // Newest first
  })

  const getSupplierName = (supplierId) => {
    const supplier = suppliers.find(s => s.id === supplierId)
    return supplier?.name || "Unknown Supplier"
  }

  const calculatePOTotal = (po) => {
    // Handle POs that might not have items loaded yet (from Supabase)
    if (!po?.items || !Array.isArray(po.items)) return po.totalAmount || 0
    return po.items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0)
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar
        title="Purchase Orders"
        subtitle="Manage purchase orders and restocking"
        actions={[
          <button
            key="refresh"
            onClick={() => loadData(true)}
            className="px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 border-2 border-gray-300 dark:border-slate-700 rounded-lg font-semibold transition-colors shadow-sm hover:shadow-md flex items-center gap-2"
            title="Refresh to see latest changes from all users"
          >
            🔄 Refresh
          </button>,
          ...(canCreatePO ? [
            <button
              key="create"
              onClick={() => setShowCreateModal(true)}
              className="px-6 py-2.5 bg-[#8B6F47] hover:bg-[#6B5D52] text-white rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg flex items-center gap-2"
            >
              <Plus className="w-4 h-4 text-white" />
              Create PO
            </button>
          ] : []),
        ]}
      />

      <div className="flex-1 overflow-auto p-6">
        {/* Branch Filter Header for Admin */}
        {isAdmin && (
          <div className="mb-4">
            <BranchFilterHeader 
              title={selectedBranchId 
                ? `${branches.find(b => b.id === selectedBranchId)?.name || 'Branch'} Purchase Orders`
                : 'All Branches Purchase Orders'
              }
              description={selectedBranchId 
                ? 'Showing purchase orders for selected branch only'
                : 'Showing all purchase orders across branches'
              }
            />
          </div>
        )}
        
        {/* Branch Badge for non-Admin users */}
        {!isAdmin && currentUser?.branchId && (
          <div className="mb-4 flex items-center gap-2">
            <BranchBadge />
            <span className="text-sm text-muted-foreground">
              Viewing purchase orders for your branch
            </span>
          </div>
        )}

        {/* Status filter */}
        <div className="mb-6 flex gap-2 flex-wrap">
          <button
            onClick={() => setFilterStatus("all")}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              filterStatus === "all"
                ? "bg-[#8B6F47] text-white"
                : "bg-card border-2 border-gray-300 dark:border-border text-foreground hover:bg-gray-100 dark:hover:bg-accent"
            }`}
          >
            All
          </button>
          {PO_STATUSES.map(status => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                filterStatus === status
                  ? "bg-[#8B6F47] text-white"
                  : "bg-card border-2 border-gray-300 dark:border-border text-foreground hover:bg-gray-100 dark:hover:bg-accent"
              }`}
            >
              {STATUS_LABELS[status]}
            </button>
          ))}
        </div>

        {/* Purchase Orders list */}
        {filteredPOs.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-muted-foreground text-lg">
              {filterStatus === "all" ? "No purchase orders created yet" : `No ${STATUS_LABELS[filterStatus]} purchase orders`}
            </p>
            {canCreatePO && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="mt-4 px-6 py-2.5 bg-[#8B6F47] hover:bg-[#6B5D52] text-white rounded-lg font-semibold transition-colors"
              >
                Create Your First Purchase Order
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredPOs.map(po => (
              <div
                key={po.id}
                className="bg-card border border-border rounded-lg p-6 shadow-sm hover:shadow-md transition-shadow cursor-pointer"
                onClick={() => {
                  setSelectedPO(po)
                  setShowDetailsModal(true)
                }}
              >
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <h3 className="text-lg font-bold text-foreground">{po.poNumber}</h3>
                      <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${STATUS_COLORS[po.status]}`}>
                        {STATUS_LABELS[po.status]}
                      </span>
                    </div>
                    <div className="space-y-1 text-sm">
                      <p className="text-muted-foreground">
                        <span className="font-semibold">Supplier:</span> {getSupplierName(po.supplierId)}
                      </p>
                      <p className="text-muted-foreground">
                        <span className="font-semibold">Order Date:</span> {new Date(po.orderDate).toLocaleDateString()}
                      </p>
                      {po.createdBy && (
                        <p className="text-muted-foreground">
                          <span className="font-semibold">Created by:</span> {po.createdBy.name} ({po.createdBy.role})
                        </p>
                      )}
                      {po.receivedBy && (
                        <p className="text-muted-foreground">
                          <span className="font-semibold">Received by:</span> {po.receivedBy.name} ({po.receivedBy.role})
                        </p>
                      )}
                      {(po.expectedDeliveryDate || po.expectedDelivery) && (
                        <p className="text-muted-foreground">
                          <span className="font-semibold">Expected:</span> {new Date(po.expectedDeliveryDate || po.expectedDelivery).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex flex-col items-end gap-2">
                    <div className="text-right">
                      <p className="text-2xl font-bold text-foreground">
                        {BUSINESS_INFO.currency} {calculatePOTotal(po).toLocaleString()}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {(po.items?.length || 0)} item{(po.items?.length || 0) !== 1 ? 's' : ''}
                      </p>
                    </div>
                    
                    {po.status === "draft" && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          handleUpdatePOStatus(po.id, "ordered")
                        }}
                        disabled={isUpdatingPOStatus}
                        className="px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isUpdatingPOStatus ? 'Confirming...' : 'Confirm Order'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create PO Modal */}
      {showCreateModal && (
        <CreatePOModal
          suppliers={suppliers}
          inventory={inventory}
          currentUser={currentUser}
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreatePO}
          onSupplierAdded={(newSuppliers) => setSuppliers(newSuppliers)}
        />
      )}

      {/* PO Details Modal */}
      {showDetailsModal && selectedPO && (
        <PODetailsModal
          po={selectedPO}
          supplier={suppliers.find(s => s.id === selectedPO.supplierId)}
          onClose={() => {
            setShowDetailsModal(false)
            setSelectedPO(null)
          }}
          onUpdateStatus={handleUpdatePOStatus}
        />
      )}
    </div>
  )
}

function CreatePOModal({ suppliers, inventory, currentUser, onClose, onCreate, onSupplierAdded }) {
  const productDropdownRef = useRef(null)
  const [formData, setFormData] = useState({
    supplierId: "",
    expectedDeliveryDate: "",
    notes: "",
    items: []
  })

  const [selectedProduct, setSelectedProduct] = useState("")
  const [productSearchQuery, setProductSearchQuery] = useState("")
  const [showProductDropdown, setShowProductDropdown] = useState(false)
  const [quantity, setQuantity] = useState("")
  const [unitPrice, setUnitPrice] = useState("")
  const [showAddProductForm, setShowAddProductForm] = useState(false)
  const [newProductName, setNewProductName] = useState("")
  const [newProductSKU, setNewProductSKU] = useState("")
  const [newProductCategory, setNewProductCategory] = useState("Red Wine")
  const [newProductCostPrice, setNewProductCostPrice] = useState("")
  const [newProductSellingPrice, setNewProductSellingPrice] = useState("")
  const [showAddSupplierModal, setShowAddSupplierModal] = useState(false)
  const [localSuppliers, setLocalSuppliers] = useState(suppliers)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isSubmittingRef = useRef(false)

  // Close product dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (productDropdownRef.current && !productDropdownRef.current.contains(e.target)) {
        setShowProductDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Filtered inventory based on search query
  const filteredInventory = inventory.filter(p => {
    if (p.deletedAt) return false
    if (!productSearchQuery) return true
    const q = productSearchQuery.toLowerCase()
    return (
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.sku && p.sku.toLowerCase().includes(q)) ||
      (p.category && p.category.toLowerCase().includes(q))
    )
  })

  // Auto-populate unit price from product's cost price when selecting
  const handleProductSelect = (productId) => {
    setSelectedProduct(productId)
    setShowProductDropdown(false)
    if (productId) {
      const product = inventory.find(p => p.id === productId)
      if (product) {
        setProductSearchQuery(product.name)
        // Use cost price if available, otherwise fall back to price
        const costPrice = product.costPrice || product.price || 0
        setUnitPrice(costPrice > 0 ? costPrice.toString() : "")
      }
    } else {
      setProductSearchQuery("")
      setUnitPrice("")
    }
  }

  const handleAddItem = () => {
    if (!selectedProduct || !quantity || !unitPrice) {
      toast.error("Please select a product, enter quantity, and unit price")
      return
    }

    // Find product by ID - works with both UUID strings and legacy numeric IDs
    const product = inventory.find(p => String(p.id) === String(selectedProduct))
    if (!product) return

    const newItem = {
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      quantity: parseInt(quantity),
      unitPrice: parseFloat(unitPrice)
    }

    setFormData({
      ...formData,
      items: [...formData.items, newItem]
    })

    setSelectedProduct("")
    setProductSearchQuery("")
    setQuantity("")
    setUnitPrice("")
  }

  const handleAddNewProduct = () => {
    if (!newProductName || !quantity || !newProductCostPrice) {
      toast.error("Please fill in product name, quantity, and cost price")
      return
    }

    // Generate SKU if not provided (for products without barcodes)
    const finalSKU = newProductSKU || `PROD-${Date.now()}`
    
    // Create a temporary product ID (will be replaced when saved)
    const tempId = `temp-${Date.now()}`
    
    const newItem = {
      productId: tempId,
      productName: newProductName,
      sku: finalSKU,
      category: newProductCategory,
      quantity: parseInt(quantity),
      unitPrice: parseFloat(newProductCostPrice), // Use cost price as unit price for PO
      costPrice: parseFloat(newProductCostPrice),
      sellingPrice: parseFloat(newProductSellingPrice) || parseFloat(newProductCostPrice) * 1.3,
      isNewProduct: true // Flag to indicate this is a new product
    }

    setFormData({
      ...formData,
      items: [...formData.items, newItem]
    })

    // Reset form
    setNewProductName("")
    setNewProductSKU("")
    setNewProductCategory("Red Wine")
    setQuantity("")
    setNewProductCostPrice("")
    setNewProductSellingPrice("")
    setShowAddProductForm(false)
  }

  const handleRemoveItem = (index) => {
    setFormData({
      ...formData,
      items: formData.items.filter((_, i) => i !== index)
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (isSubmittingRef.current) return
    // Validate supplier (required by Supabase - supplier_id is NOT NULL)
    if (!formData.supplierId) {
      toast.error("Please select a supplier")
      return
    }
    if (formData.items.length === 0) {
      toast.error("Please add at least one item to the purchase order")
      return
    }
    isSubmittingRef.current = true
    setIsSubmitting(true)
    try {
      await onCreate(formData)
    } catch (error) {
      console.error('Failed to create PO:', error)
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const calculateTotal = () => {
    return formData.items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0)
  }

  const handleAddSupplier = async (newSupplier) => {
    // Create supplier with UUID
    const supplierToAdd = {
      ...newSupplier,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(), // Use createdAt for Supabase compatibility
      branchId: currentUser?.branchId || null, // Add branch ID
      totalPurchases: 0,
      outstandingBalance: 0
    }
    
    // Update local suppliers list
    const updatedSuppliers = [...localSuppliers, supplierToAdd]
    setLocalSuppliers(updatedSuppliers)
    
    // Auto-select the new supplier
    setFormData({ ...formData, supplierId: supplierToAdd.id })
    
    // Close the add supplier modal
    setShowAddSupplierModal(false)
    
    // Notify parent component to update suppliers list
    if (onSupplierAdded) {
      onSupplierAdded(updatedSuppliers)
    }
    
    // Save to storage
    try {
      const userId = currentUser?.id
      if (userId) {
        const adminId = getAdminIdForStorage(currentUser)
        const sharedData = await readSharedData(adminId)
        await writeSharedData({
          ...sharedData,
          suppliers: updatedSuppliers
        }, adminId)
      }
    } catch (error) {
      console.error("Error saving supplier:", error)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-6xl max-h-[95vh] flex flex-col">
        <div className="p-4 sm:p-6 border-b border-border shrink-0">
          <h2 className="text-xl sm:text-2xl font-bold text-foreground">Create Purchase Order</h2>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 mb-4 sm:mb-6">
            <div>
              <label className="block text-xs sm:text-sm font-semibold text-foreground mb-1.5">
                Supplier *
              </label>
              <div className="flex gap-2">
                <select
                  value={formData.supplierId}
                  onChange={(e) => setFormData({ ...formData, supplierId: e.target.value })}
                  className="flex-1 px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  required
                >
                  <option value="">Select supplier...</option>
                  {localSuppliers.map(supplier => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowAddSupplierModal(true)}
                  className="px-3 py-2 text-sm bg-[#8B6F47] hover:bg-[#6B5D52] text-white rounded-lg font-semibold transition-colors whitespace-nowrap flex items-center gap-1"
                  title="Add new supplier"
                >
                  <Plus className="w-4 h-4 text-white" />
                  New
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs sm:text-sm font-semibold text-foreground mb-1.5">
                Expected Delivery Date
              </label>
              <input
                type="date"
                value={formData.expectedDeliveryDate}
                onChange={(e) => setFormData({ ...formData, expectedDeliveryDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs sm:text-sm font-semibold text-foreground mb-1.5">
                Notes
              </label>
              <textarea
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows={2}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>

          {/* Add Items Section */}
          <div className="border border-border rounded-lg p-4 mb-4">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-foreground">Add Items</h3>
              <button
                type="button"
                onClick={() => setShowAddProductForm(!showAddProductForm)}
                className="px-3 py-1 text-sm bg-[#8B6F47] hover:bg-[#6B5D52] text-white rounded-lg font-semibold transition-colors flex items-center gap-2"
              >
                {showAddProductForm ? (
                  <>
                    <Minus className="w-4 h-4 text-white" />
                    Cancel New Product
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 text-white" />
                    Add New Product
                  </>
                )}
              </button>
            </div>
            
            {!showAddProductForm ? (
              <>
                {/* Existing Product Selection */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
                  <div className="md:col-span-2">
                    <label className="block text-sm font-semibold text-foreground mb-2">
                      Select Existing Product
                    </label>
                    <div className="relative" ref={productDropdownRef}>
                      <input
                        type="text"
                        value={productSearchQuery}
                        onChange={(e) => {
                          setProductSearchQuery(e.target.value)
                          setSelectedProduct("")
                          setShowProductDropdown(true)
                        }}
                        onFocus={() => setShowProductDropdown(true)}
                        placeholder="Type to search products..."
                        className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                      {selectedProduct && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProduct("")
                            setProductSearchQuery("")
                            setUnitPrice("")
                            setShowProductDropdown(false)
                          }}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-lg"
                          title="Clear selection"
                        >
                          ✕
                        </button>
                      )}
                      {showProductDropdown && (
                        <div className="absolute z-50 mt-1 w-full max-h-60 overflow-y-auto bg-card border border-border rounded-lg shadow-lg">
                          {filteredInventory.length > 0 ? (
                            filteredInventory.map(product => {
                              const isLow = (product.quantity ?? 0) <= (product.reorderLevel || 0)
                              return (
                                <button
                                  key={product.id}
                                  type="button"
                                  onClick={() => handleProductSelect(product.id)}
                                  className={`w-full text-left px-4 py-2.5 hover:bg-primary/10 transition-colors border-b border-border last:border-0 ${
                                    String(selectedProduct) === String(product.id) ? 'bg-primary/20' : ''
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-medium text-foreground">{product.name}</span>
                                    <span className={`text-xs font-semibold px-2 py-0.5 rounded ${
                                      isLow ? 'bg-destructive/20 text-destructive' : 'bg-primary/10 text-primary'
                                    }`}>
                                      Stock: {product.quantity ?? 0}
                                    </span>
                                  </div>
                                  <div className="text-xs text-muted-foreground mt-0.5">
                                    {product.sku} {product.category ? `• ${product.category}` : ''}
                                  </div>
                                </button>
                              )
                            })
                          ) : (
                            <div className="px-4 py-3 text-sm text-muted-foreground text-center">
                              No products found for "{productSearchQuery}"
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {/* Current stock info for selected product */}
                    {selectedProduct && (() => {
                      const prod = inventory.find(p => p.id === parseInt(selectedProduct))
                      if (!prod) return null
                      const currentStock = prod.quantity ?? 0
                      const orderQty = parseInt(quantity) || 0
                      const newStock = currentStock + orderQty
                      const isLow = currentStock <= (prod.reorderLevel || 0)
                      return (
                        <div className={`mt-2 flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg text-sm border ${
                          isLow ? 'bg-destructive/10 border-destructive/30' : 'bg-primary/5 border-primary/20'
                        }`}>
                          <span className="font-medium text-foreground">📦 Current Stock:</span>
                          <span className={`font-bold ${isLow ? 'text-destructive' : 'text-foreground'}`}>
                            {currentStock}
                            {isLow && <span className="ml-1 text-xs font-normal">(Low)</span>}
                          </span>
                          {orderQty > 0 && (
                            <>
                              <span className="text-muted-foreground">→</span>
                              <span className="font-medium text-foreground">After Purchase:</span>
                              <span className="font-bold text-success">{newStock}</span>
                              <span className="text-xs text-muted-foreground">(+{orderQty})</span>
                            </>
                          )}
                        </div>
                      )
                    })()}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-foreground mb-2">
                      Quantity
                    </label>
                    <input
                      type="number"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      min="1"
                      className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                      placeholder="e.g., 10"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-foreground mb-2">
                      Unit Price ({BUSINESS_INFO.currency})
                    </label>
                    <input
                      type="number"
                      value={unitPrice}
                      onChange={(e) => setUnitPrice(e.target.value)}
                      min="0"
                      step="0.01"
                      className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                      placeholder="e.g., 50.00"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAddItem}
                  className="px-4 py-2 bg-[#8B6F47] hover:bg-[#6B5D52] text-white rounded-lg font-semibold transition-colors flex items-center gap-2"
                >
                  <Plus className="w-4 h-4 text-white" />
                  Add to Order
                </button>
              </>
            ) : (
              <>
                {/* New Product Form */}
                <div className="bg-muted/30 rounded-lg p-4 mb-3">
                  <p className="text-sm text-muted-foreground mb-3">
                    📝 Add a new product that's not in your inventory yet
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                    <div>
                      <label className="block text-sm font-semibold text-foreground mb-2">
                        Product Name *
                      </label>
                      <input
                        type="text"
                        value={newProductName}
                        onChange={(e) => setNewProductName(e.target.value)}
                        className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                        placeholder="e.g., Hennessy VS Cognac"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-foreground mb-2">
                        Product Code/SKU (optional)
                        <span className="text-xs text-muted-foreground ml-1 block">Scan barcode or type</span>
                      </label>
                      <input
                        type="text"
                        value={newProductSKU}
                        onChange={(e) => setNewProductSKU(e.target.value)}
                        className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                        placeholder="Scan barcode or enter SKU..."
                        autoFocus
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-foreground mb-2">
                        Category *
                      </label>
                      <select
                        value={newProductCategory}
                        onChange={(e) => setNewProductCategory(e.target.value)}
                        className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                      >
                        <option value="Red Wine">Red Wine</option>
                        <option value="White Wine">White Wine</option>
                        <option value="Rosé Wine">Rosé Wine</option>
                        <option value="Sparkling Wine">Sparkling Wine</option>
                        <option value="Whisky">Whisky</option>
                        <option value="Vodka">Vodka</option>
                        <option value="Rum">Rum</option>
                        <option value="Gin">Gin</option>
                        <option value="Tequila">Tequila</option>
                        <option value="Brandy">Brandy</option>
                        <option value="Liqueur">Liqueur</option>
                        <option value="Beer">Beer</option>
                        <option value="Spirits">Spirits</option>
                        <option value="Mixers">Mixers</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-foreground mb-2">
                        Quantity *
                      </label>
                      <input
                        type="number"
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                        min="1"
                        className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                        placeholder="e.g., 10"
                      />
                    </div>
                  </div>

                  {/* Pricing Section matching inventory pattern */}
                  <div className="bg-muted/30 rounded-lg p-4 space-y-3 mt-3">
                    <h4 className="text-sm font-semibold text-foreground">💰 Pricing</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-2">
                          Cost Price ({BUSINESS_INFO.currency}) *
                          <span className="text-xs text-muted-foreground ml-1">(from vendor)</span>
                        </label>
                        <input
                          type="number"
                          value={newProductCostPrice}
                          onChange={(e) => setNewProductCostPrice(e.target.value)}
                          min="0"
                          step="0.01"
                          className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-2">
                          Selling Price ({BUSINESS_INFO.currency})
                          <span className="text-xs text-muted-foreground ml-1">(to customer)</span>
                        </label>
                        <input
                          type="number"
                          value={newProductSellingPrice}
                          onChange={(e) => setNewProductSellingPrice(e.target.value)}
                          min="0"
                          step="0.01"
                          className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                          placeholder="0.00"
                        />
                      </div>
                    </div>
                    {newProductCostPrice && newProductSellingPrice && parseFloat(newProductSellingPrice) > 0 && (
                      <div className="flex justify-between items-center text-xs pt-2 border-t border-border">
                        <span className="text-muted-foreground">Profit Margin:</span>
                        <span className={`font-semibold ${parseFloat(newProductSellingPrice) > parseFloat(newProductCostPrice) ? 'text-success' : 'text-destructive'}`}>
                          {BUSINESS_INFO.currency} {(parseFloat(newProductSellingPrice) - parseFloat(newProductCostPrice)).toFixed(2)} 
                          ({parseFloat(newProductCostPrice) > 0 ? (((parseFloat(newProductSellingPrice) - parseFloat(newProductCostPrice)) / parseFloat(newProductCostPrice)) * 100).toFixed(1) : 0}%)
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAddNewProduct}
                  className="px-4 py-2 bg-[#8B6F47] hover:bg-[#6B5D52] text-white rounded-lg font-semibold transition-colors flex items-center gap-2"
                >
                  <Plus className="w-4 h-4 text-white" />
                  Add New Product to Order
                </button>
              </>
            )}
          </div>

          {/* Items List */}
          {formData.items.length > 0 && (
            <div className="border border-border rounded-lg p-4 mb-4">
              <h3 className="text-lg font-bold text-foreground mb-4">Order Items</h3>
              <div className="space-y-2">
                {formData.items.map((item, index) => {
                  const invProduct = !item.isNewProduct ? inventory.find(p => p.id === item.productId) : null
                  const currentStock = invProduct ? (invProduct.quantity ?? 0) : null
                  return (
                  <div key={index} className="flex items-center justify-between bg-accent/50 p-3 rounded-lg">
                    <div>
                      <p className="font-semibold text-foreground">
                        {item.productName}
                        {item.isNewProduct && (
                          <span className="ml-2 px-2 py-0.5 bg-[#F5E6D3] dark:bg-[#8B6F47]/20 text-[#8B6F47] dark:text-[#D4AF37] border border-[#D4AF37]/30 rounded text-xs font-semibold">
                            ✨ New Product
                          </span>
                        )}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        SKU: {item.sku} • {item.quantity} × {BUSINESS_INFO.currency} {item.unitPrice.toFixed(2)} = {BUSINESS_INFO.currency} {(item.quantity * item.unitPrice).toFixed(2)}
                      </p>
                      {currentStock !== null && (
                        <p className="text-xs mt-1">
                          <span className="text-muted-foreground">📦 Current: </span>
                          <span className={`font-semibold ${currentStock <= (invProduct?.reorderLevel || 0) ? 'text-destructive' : 'text-foreground'}`}>{currentStock}</span>
                          <span className="text-muted-foreground"> → After: </span>
                          <span className="font-semibold text-success">{currentStock + item.quantity}</span>
                          <span className="text-muted-foreground"> (+{item.quantity})</span>
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(index)}
                      className="p-2 text-destructive hover:bg-destructive/10 rounded transition-colors"
                    >
                      ✕
                    </button>
                  </div>
                  )
                })}
              </div>
              <div className="mt-4 pt-4 border-t border-border flex justify-between items-center">
                <span className="text-lg font-bold text-foreground">Total:</span>
                <span className="text-2xl font-bold text-primary">
                  {BUSINESS_INFO.currency} {calculateTotal().toLocaleString()}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row justify-end gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 sm:px-6 py-2 sm:py-2.5 text-sm bg-white/90 dark:bg-slate-800/90 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold transition-colors order-2 sm:order-1 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 sm:px-6 py-2 sm:py-2.5 text-sm bg-[#8B6F47] hover:bg-[#6B5D52] text-white rounded-lg font-semibold transition-colors order-1 sm:order-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Creating...' : 'Create Purchase Order'}
            </button>
          </div>
        </form>
      </div>

      {/* Quick Add Supplier Modal */}
      {showAddSupplierModal && (
        <QuickAddSupplierModal
          onClose={() => setShowAddSupplierModal(false)}
          onSave={handleAddSupplier}
        />
      )}
    </div>
  )
}

function QuickAddSupplierModal({ onClose, onSave }) {
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    email: "",
    category: "",
    address: ""
  })

  const handleSubmit = (e) => {
    e.preventDefault()
    onSave(formData)
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-60 p-2 sm:p-4">
      <div className="bg-card border-2 border-primary rounded-lg shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col">
        <div className="p-4 border-b border-border bg-primary/10 shrink-0">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-foreground">✨ Quick Add Supplier</h3>
            <button
              type="button"
              onClick={onClose}
              className="p-1 hover:bg-accent rounded transition-colors"
            >
              ✕
            </button>
          </div>
          <p className="text-xs text-muted-foreground mt-1">Add a new supplier without leaving this page</p>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Supplier Name *
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="e.g., Kenya Wines Agencies"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Phone Number *
              </label>
              <input
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="e.g., 0738329378"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Email (optional)
              </label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="e.g., supplier@example.com"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Category (optional)
              </label>
              <input
                type="text"
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="e.g., Wines, Spirits"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Address (optional)
              </label>
              <textarea
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                rows={2}
                className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="Enter supplier address"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-end gap-2 mt-4 pt-4 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors order-2 sm:order-1"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg order-1 sm:order-2"
            >
              Add Supplier
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function PODetailsModal({ po, supplier, onClose, onUpdateStatus }) {
  const [isProcessing, setIsProcessing] = useState(false)
  const isProcessingRef = useRef(false) // Synchronous guard against rapid double-clicks

  const calculateTotal = () => {
    if (!po?.items || !Array.isArray(po.items)) return po.totalAmount || 0
    return po.items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0)
  }

  const handleStatusUpdate = async (poId, status) => {
    if (isProcessingRef.current) return // Ref check is synchronous — blocks before React re-renders
    isProcessingRef.current = true
    setIsProcessing(true)
    try {
      await onUpdateStatus(poId, status)
      onClose()
    } catch (error) {
      console.error('Failed to update PO status:', error)
      isProcessingRef.current = false
      setIsProcessing(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-card border border-border rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-border">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold text-foreground">{po.poNumber}</h2>
              <span className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-semibold border ${STATUS_COLORS[po.status]}`}>
                {STATUS_LABELS[po.status]}
              </span>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-accent rounded-lg transition-colors"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground mb-2">Supplier</h3>
              <p className="text-lg font-semibold text-foreground">{supplier?.name || "Unknown"}</p>
              {supplier?.phone && <p className="text-sm text-muted-foreground">{supplier.phone}</p>}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground mb-2">Order Date</h3>
              <p className="text-lg font-semibold text-foreground">
                {new Date(po.orderDate).toLocaleDateString()}
              </p>
            </div>
            {po.createdBy && (
              <div>
                <h3 className="text-sm font-semibold text-muted-foreground mb-2">Created By</h3>
                <p className="text-lg font-semibold text-foreground">
                  {po.createdBy.name}
                </p>
                <p className="text-sm text-muted-foreground">
                  Role: {po.createdBy.role}
                </p>
              </div>
            )}
            {po.receivedBy && (
              <div>
                <h3 className="text-sm font-semibold text-muted-foreground mb-2">Received By</h3>
                <p className="text-lg font-semibold text-foreground">
                  {po.receivedBy.name}
                </p>
                <p className="text-sm text-muted-foreground">
                  Role: {po.receivedBy.role} • {po.receivedAt ? new Date(po.receivedAt).toLocaleString() : 'Unknown time'}
                </p>
              </div>
            )}
            {(po.expectedDeliveryDate || po.expectedDelivery) && (
              <div>
                <h3 className="text-sm font-semibold text-muted-foreground mb-2">Expected Delivery</h3>
                <p className="text-lg font-semibold text-foreground">
                  {new Date(po.expectedDeliveryDate || po.expectedDelivery).toLocaleDateString()}
                </p>
              </div>
            )}
            {po.notes && (
              <div className="md:col-span-2">
                <h3 className="text-sm font-semibold text-muted-foreground mb-2">Notes</h3>
                <p className="text-foreground">{po.notes}</p>
              </div>
            )}
          </div>

          {/* Status History / Audit Trail */}
          {po.statusHistory && po.statusHistory.length > 0 && (
            <div className="border border-border rounded-lg p-4 mb-6 bg-accent/20">
              <h3 className="text-lg font-bold text-foreground mb-3">📋 Status History (Audit Trail)</h3>
              <div className="space-y-2">
                {po.statusHistory.map((history, index) => (
                  <div key={index} className="flex items-start gap-3 pb-2 border-b border-border last:border-0">
                    <div className="flex-1">
                      <p className="font-semibold text-foreground">
                        {STATUS_LABELS[history.status] || history.status}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {history.changedBy?.name || 'Unknown'} ({history.changedBy?.role || 'Unknown role'})
                      </p>
                    </div>
                    <div className="text-right text-sm text-muted-foreground">
                      {new Date(history.timestamp).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="border border-border rounded-lg p-4 mb-6">
            <h3 className="text-lg font-bold text-foreground mb-4">Order Items</h3>
            <div className="space-y-3">
              {(po.items || []).map((item, index) => (
                <div key={index} className="flex justify-between items-center pb-3 border-b border-border last:border-0">
                  <div>
                    <p className="font-semibold text-foreground">{item.productName}</p>
                    <p className="text-sm text-muted-foreground">SKU: {item.sku}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-foreground">
                      {item.quantity} × {BUSINESS_INFO.currency} {item.unitPrice.toFixed(2)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {BUSINESS_INFO.currency} {(item.quantity * item.unitPrice).toFixed(2)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 pt-4 border-t border-border flex justify-between items-center">
              <span className="text-lg font-bold text-foreground">Total Amount:</span>
              <span className="text-2xl font-bold text-primary">
                {BUSINESS_INFO.currency} {calculateTotal().toLocaleString()}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {po.status === "ordered" && (
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
                <p className="text-sm text-blue-800 dark:text-blue-200">
                  <strong>📦 Inventory Update:</strong> When you mark this order as received, the inventory quantities will be automatically updated for all items in this purchase order.
                </p>
              </div>
            )}
            <div className="flex justify-end gap-3">
              {po.status === "draft" && (
                <button
                  onClick={() => handleStatusUpdate(po.id, "ordered")}
                  disabled={isProcessing}
                  className="px-6 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isProcessing ? 'Processing...' : 'Confirm Order'}
                </button>
              )}
              {po.status === "ordered" && (
                <button
                  onClick={() => handleStatusUpdate(po.id, "received")}
                  disabled={isProcessing}
                  className="px-6 py-2.5 bg-success hover:bg-success/90 text-white rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isProcessing ? 'Processing...' : 'Mark as Received'}
                </button>
              )}
              {(po.status === "draft" || po.status === "ordered") && (
                <button
                  onClick={() => handleStatusUpdate(po.id, "cancelled")}
                  disabled={isProcessing}
                  className="px-6 py-2.5 bg-destructive hover:bg-destructive/90 text-white rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isProcessing ? 'Processing...' : 'Cancel Order'}
                </button>
              )}
              <button
                onClick={onClose}
                disabled={isProcessing}
                className="px-6 py-2.5 bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
