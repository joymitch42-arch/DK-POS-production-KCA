"use client"

import { useState, useEffect, useRef } from "react"
import TopBar from "../components/TopBar"
import { readData, writeData, readSharedData, writeSharedData } from "../utils/storage"
import { getAdminIdForStorage } from "../utils/auth"
import { createUserSnapshot, formatReceivedBy, getReceivedByName, getReceivedByRole } from "../utils/userTracking"
import { useBranchContext } from "../contexts/BranchContext"
import { isAdmin as checkIsAdmin, isManager as checkIsManager, hasPermission, canEditModule } from "../utils/branchUtils"
import { BranchFilterHeader, BranchBadge } from "../components/BranchSelector"
import { addChangeListener, isRealtimeSyncActive } from "../lib/realtimeSync"
import { BUSINESS_INFO } from "../lib/settings"
import { toast } from "sonner"

export default function GoodsReceivedPage({ currentUser }) {
  const { selectedBranchId, branches } = useBranchContext()
  const isAdmin = checkIsAdmin(currentUser)
  const isManager = checkIsManager(currentUser)
  const canReceiveGoods = canEditModule(currentUser, 'goods_received') || hasPermission(currentUser, 'can_receive_goods')
  
  const [grns, setGrns] = useState([])
  const [purchaseOrders, setPurchaseOrders] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [inventory, setInventory] = useState([])
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showDetailsModal, setShowDetailsModal] = useState(false)
  const [selectedGRN, setSelectedGRN] = useState(null)
  
  // FIX #3: Track loading state to prevent duplicate loads
  const isLoadingData = useRef(false)

  // Load data from storage
  const loadData = async () => {
    try {
      const userId = currentUser?.id
      if (!userId) return

      const adminId = getAdminIdForStorage(currentUser)
      const sharedData = await readSharedData(adminId)
      
      let grnData = sharedData.goodsReceivedNotes || []
      let poData = sharedData.purchaseOrders || []
      
      // Filter by branch based on user role
      // Admin: can see all or filter by selected branch
      // Manager/Cashier: see their branch + shared items (no branchId)
      if (isManager || currentUser?.role === 'cashier') {
        // Non-admin users see their branch + shared items
        grnData = grnData.filter(grn => !grn.branchId || grn.branchId === currentUser.branchId)
        poData = poData.filter(po => !po.branchId || po.branchId === currentUser.branchId)
        console.log(`🏪 Filtered to ${grnData.length} GRNs for user branch`)
      } else if (isAdmin && selectedBranchId) {
        // Admin with branch filter - include shared items
        grnData = grnData.filter(grn => !grn.branchId || grn.branchId === selectedBranchId)
        poData = poData.filter(po => !po.branchId || po.branchId === selectedBranchId)
        console.log(`🏪 Admin filtered to ${grnData.length} GRNs for selected branch`)
      }
      
      setGrns(grnData)
      setPurchaseOrders(poData)
      setSuppliers(sharedData.suppliers || [])
      setInventory(sharedData.inventory || [])
    } catch (error) {
      console.error("Error loading data:", error)
    }
  }

  useEffect(() => {
    loadData()
    
    // FIX #3: Surgical real-time updates instead of full loadData() on every event
    // This eliminates 30-50 full reloads per action
    
    const unsubscribeGRN = addChangeListener('goods_received_notes', (event) => {
      const { eventType, data } = event
      if (!data?.id) return
      
      // Check branch filtering
      const userBranch = currentUser?.branchId
      const isAdminUser = isAdmin
      const branchMatch = isAdminUser 
        ? (!selectedBranchId || !data.branchId || data.branchId === selectedBranchId)
        : (!data.branchId || data.branchId === userBranch)
      
      if (!branchMatch) return
      
      if (eventType === 'INSERT') {
        console.log(`📦 GRN Real-time INSERT: ${data.grnNumber || data.id}`)
        setGrns(prev => {
          if (prev.some(g => g.id === data.id)) return prev
          return [...prev, data]
        })
      } else if (eventType === 'UPDATE') {
        console.log(`📦 GRN Real-time UPDATE: ${data.grnNumber || data.id}`)
        setGrns(prev => prev.map(g => g.id === data.id ? { ...g, ...data, items: data.items?.length > 0 ? data.items : g.items } : g))
      } else if (eventType === 'DELETE') {
        setGrns(prev => prev.filter(g => g.id !== data.id))
      }
    })
    
    const unsubscribeInventory = addChangeListener('inventory', (event) => {
      const { eventType, data } = event
      if (!data?.id) return
      
      if (eventType === 'INSERT') {
        setInventory(prev => {
          if (prev.some(i => i.id === data.id)) return prev
          return [...prev, data]
        })
      } else if (eventType === 'UPDATE') {
        setInventory(prev => prev.map(i => i.id === data.id ? { ...i, ...data } : i))
      }
    })
    
    const unsubscribePO = addChangeListener('purchase_orders', (event) => {
      const { eventType, data } = event
      if (!data?.id) return
      
      if (eventType === 'UPDATE') {
        console.log(`📦 GRN PO update: ${data.poNumber || data.id} → ${data.status}`)
        setPurchaseOrders(prev => prev.map(p => p.id === data.id ? { ...p, ...data, items: data.items?.length > 0 ? data.items : p.items } : p))
      } else if (eventType === 'INSERT') {
        setPurchaseOrders(prev => {
          if (prev.some(p => p.id === data.id)) return prev
          return [...prev, data]
        })
      }
    })
    
    // Listen to supplier changes
    const unsubscribeSuppliers = addChangeListener('suppliers', (event) => {
      const { eventType, data } = event
      if (!data?.id) return
      
      if (eventType === 'INSERT') {
        setSuppliers(prev => {
          if (prev.some(s => s.id === data.id)) return prev
          return [...prev, data]
        })
      } else if (eventType === 'UPDATE') {
        setSuppliers(prev => prev.map(s => s.id === data.id ? { ...s, ...data } : s))
      }
    })
    
    // CENTRALIZED FIX: Listen for background Supabase data refresh
    const handleStorageRefresh = (event) => {
      const { data, source } = event.detail || {}
      if (source !== 'background-cache' || !data?.goodsReceivedNotes) return

      let grnData = data.goodsReceivedNotes
      const userBranch = currentUser?.branchId
      if (!isAdmin) {
        grnData = grnData.filter(g => !g.branchId || g.branchId === userBranch)
      } else if (selectedBranchId) {
        grnData = grnData.filter(g => !g.branchId || g.branchId === selectedBranchId)
      }

      console.log(`📦 GRN storageRefresh: Updating with ${grnData.length} GRNs from Supabase`)
      setGrns(grnData)
      if (data.purchaseOrders) setPurchaseOrders(data.purchaseOrders)
      if (data.suppliers) setSuppliers(data.suppliers)
      if (data.inventory) setInventory(data.inventory)
    }
    window.addEventListener('storageRefresh', handleStorageRefresh)

    // CRITICAL: Listen for per-store dataRefresh from refreshFromSupabase
    // This delivers ACTUAL fresh Supabase data (not IndexedDB cache)
    const handleDataRefresh = (event) => {
      const { storeName, data: freshData, source } = event.detail || {}
      if (source !== 'supabase-background' || !freshData) return

      if (storeName === 'goodsReceivedNotes') {
        let grnData = freshData
        const userBranch = currentUser?.branchId
        if (!isAdmin) {
          grnData = grnData.filter(g => !g.branchId || g.branchId === userBranch)
        } else if (selectedBranchId) {
          grnData = grnData.filter(g => !g.branchId || g.branchId === selectedBranchId)
        }
        console.log(`📦 GRN dataRefresh: Updating with ${grnData.length} fresh GRNs from Supabase`)
        setGrns(grnData)
      } else if (storeName === 'purchaseOrders') {
        setPurchaseOrders(freshData)
      } else if (storeName === 'suppliers') {
        setSuppliers(freshData)
      } else if (storeName === 'inventory') {
        setInventory(freshData)
      }
    }
    window.addEventListener('dataRefresh', handleDataRefresh)

    // 30s fallback polling only when real-time is not active (offline)
    const interval = setInterval(() => {
      if (!isRealtimeSyncActive()) {
        console.log('📡 GRN: Real-time inactive, polling...')
        loadData()
      }
    }, 30000)
    
    return () => {
      unsubscribeGRN()
      unsubscribeInventory()
      unsubscribePO()
      unsubscribeSuppliers()
      window.removeEventListener('storageRefresh', handleStorageRefresh)
      window.removeEventListener('dataRefresh', handleDataRefresh)
      clearInterval(interval)
    }
  }, [currentUser, selectedBranchId])

  // Save GRN and update inventory
  const saveGRN = async (newGRN) => {
    try {
      const userId = currentUser?.id
      if (!userId) return

      const userData = await readData(userId)
      const adminId = getAdminIdForStorage(currentUser)
      const sharedData = await readSharedData(adminId)
      
      // Add new GRN (to shared storage)
      const updatedGRNs = [...(sharedData.goodsReceivedNotes || []), newGRN]
      
      // Calculate total cost of goods received
      const totalCost = newGRN.items.reduce((sum, item) => 
        sum + (item.receivedQuantity * item.unitPrice), 0
      )
      
      // Get supplier name
      const supplier = (sharedData.suppliers || []).find(s => s.id === newGRN.supplierId)
      const supplierName = supplier?.name || "Unknown Supplier"
      
      // Get PO number
      const po = (sharedData.purchaseOrders || []).find(p => p.id === newGRN.poId)
      const poNumber = po?.poNumber || "N/A"
      // ✅ FIX: Use PO branchId for expense consistency
      const poBranchId = po?.branchId || newGRN.branchId || currentUser?.branchId || selectedBranchId || null
      
      // Create expense entry for goods received from supplier (debt/credit purchase) - user-specific
      const expenses = userData.expenses || []
      const newExpense = {
        id: crypto.randomUUID(),
        description: `Goods received from ${supplierName} - ${newGRN.grnNumber || 'GRN'}`,
        category: 'Supplier Purchase',
        amount: totalCost,
        date: new Date().toISOString(),
        expenseDate: new Date().toISOString().split('T')[0], // ✅ FIX: Supabase column name
        paymentMethod: 'credit', // Indicates this is a credit purchase/debt
        notes: `Purchase Order: ${poNumber}. Items: ${newGRN.items.map(i => i.productName).join(', ')}`,
        linkedGRN: newGRN.id,
        linkedSupplier: newGRN.supplierId,
        branchId: poBranchId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
      const updatedExpenses = [...expenses, newExpense]
      
      // Update inventory based on received items (in SHARED storage for POS access)
      const updatedInventory = [...(sharedData.inventory || [])]
      newGRN.items.forEach(item => {
        const inventoryIndex = updatedInventory.findIndex(p => p.id === item.productId)
        if (inventoryIndex !== -1) {
          updatedInventory[inventoryIndex].quantity += item.receivedQuantity
        } else if (item.isNewProduct) {
          // Add new product to inventory if it doesn't exist
          // Generate a more unique barcode using timestamp and random number
          const timestamp = Date.now().toString().slice(-8)
          const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0')
          const generatedBarcode = `${timestamp}${random}`
          
          updatedInventory.push({
            id: crypto.randomUUID(),
            name: item.productName,
            sku: item.sku,
            category: item.category || "Other",
            quantity: item.receivedQuantity,
            reorderLevel: item.reorderLevel || 10,
            costPrice: item.costPrice || item.unitPrice,
            sellingPrice: item.sellingPrice || item.unitPrice * 1.3,
            price: item.sellingPrice || item.unitPrice * 1.3,
            barcode: generatedBarcode,
            branchId: newGRN.branchId || currentUser?.branchId || selectedBranchId || null,
          })
        }
      })
      
      // Update PO status
      const updatedPOs = (sharedData.purchaseOrders || []).map(po => {
        if (po.id === newGRN.poId) {
          // Check if all items are received (handle POs without items)
          const poItems = po.items || []
          const allReceived = poItems.length > 0 && poItems.every(poItem => {
            const totalReceived = updatedGRNs
              .filter(grn => grn.poId === po.id)
              .reduce((sum, grn) => {
                const grnItem = (grn.items || []).find(i => i.productId === poItem.productId)
                return sum + (grnItem?.receivedQuantity || 0)
              }, 0)
            return totalReceived >= poItem.quantity
          })
          
          return {
            ...po,
            status: allReceived ? "received" : "partially_received"
          }
        }
        return po
      })

      // Write to user-specific storage (expenses only)
      await writeData({
        ...userData,
        expenses: updatedExpenses
      }, userId)
      
      // Write to SHARED storage (GRNs, POs, inventory)
      // FIX #1: Only sync changed stores to Supabase
      // FIX: Pass changedIds to only sync specific records (not all records in each store)
      const changedPOId = newGRN.poId
      const changedInventoryIds = updatedInventory
        .filter((item, idx) => {
          const original = (sharedData.inventory || [])[idx]
          return !original || item.quantity !== original.quantity || item.id !== original.id
        })
        .map(item => item.id)
      await writeSharedData({
        ...sharedData,
        goodsReceivedNotes: updatedGRNs,
        purchaseOrders: updatedPOs,
        inventory: updatedInventory
      }, adminId, null, { 
        changedStores: ['goodsReceivedNotes', 'purchaseOrders', 'inventory'],
        changedIds: {
          goodsReceivedNotes: [newGRN.id],
          purchaseOrders: changedPOId ? [changedPOId] : undefined,
          inventory: changedInventoryIds.length > 0 ? changedInventoryIds : undefined
        }
      })
      
      setGrns(updatedGRNs)
      setInventory(updatedInventory)
      setPurchaseOrders(updatedPOs)
    } catch (error) {
      console.error("Error saving GRN:", error)
    }
  }

  const handleCreateGRN = async (newGRN) => {
    // Get supplier_id from the linked Purchase Order (required by Supabase - NOT NULL)
    const linkedPO = purchaseOrders.find(po => po.id === newGRN.poId)
    if (!linkedPO?.supplierId) {
      console.error('❌ Cannot create GRN - linked PO has no supplierId')
      toast.error('Error: The purchase order is missing supplier information')
      return
    }
    
    const grnNumber = `GRN-${Date.now().toString().slice(-5)}`
    const grnToAdd = {
      ...newGRN,
      id: crypto.randomUUID(),
      grnNumber,
      supplierId: linkedPO.supplierId, // Required by Supabase (NOT NULL)
      purchaseOrderId: newGRN.poId, // Supabase column name
      receivedDate: new Date().toISOString().split('T')[0], // Date format for Supabase
      receivedBy: createUserSnapshot(currentUser),
      branchId: linkedPO.branchId || currentUser?.branchId || selectedBranchId || null // ✅ FIX: Inherit from PO
    }
    await saveGRN(grnToAdd)
    setShowCreateModal(false)
    toast.success(`Goods Received Note ${grnNumber} created successfully!`)
  }

  const getSupplierName = (supplierId) => {
    const supplier = suppliers.find(s => s.id === supplierId)
    return supplier?.name || "Unknown Supplier"
  }

  const getPONumber = (poId) => {
    const po = purchaseOrders.find(p => p.id === poId)
    return po?.poNumber || "N/A"
  }

  const calculateGRNTotal = (grn) => {
    if (!grn?.items || !Array.isArray(grn.items) || grn.items.length === 0) {
      return grn?.totalAmount || 0
    }
    return grn.items.reduce((sum, item) => {
      const qty = item.receivedQuantity || item.quantityReceived || item.quantity || 0
      const price = item.unitPrice || item.costPrice || 0
      return sum + (qty * price)
    }, 0)
  }

  // Filter out draft POs, already fully received POs, and POs without items
  const availablePOs = purchaseOrders.filter(po => 
    (po.status === "ordered" || po.status === "partially_received") &&
    po.items && po.items.length > 0
  )

  return (
    <div className="flex flex-col h-full">
      <TopBar
        title="Goods Received Notes"
        subtitle="Record received goods and update stock"
        actions={[
          <button
            key="refresh"
            onClick={() => loadData()}
            className="px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 border-2 border-gray-300 dark:border-slate-700 rounded-lg font-semibold transition-colors shadow-sm hover:shadow-md flex items-center gap-2"
            title="Refresh to see latest changes from all users"
          >
            🔄 Refresh
          </button>,
          <button
            key="create"
            onClick={() => setShowCreateModal(true)}
            className="px-6 py-2.5 bg-[#8B6F47] hover:bg-[#6B5D52] text-white rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={availablePOs.length === 0}
          >
            + Record GRN
          </button>
        ]}
      />

      <div className="flex-1 overflow-auto p-6">
        {/* Branch Filter Header for Admin */}
        {isAdmin && (
          <div className="mb-4">
            <BranchFilterHeader 
              title={selectedBranchId 
                ? `${branches.find(b => b.id === selectedBranchId)?.name || 'Branch'} Goods Received`
                : 'All Branches Goods Received'
              }
              description={selectedBranchId 
                ? 'Showing goods received notes for selected branch only'
                : 'Showing all goods received notes across branches'
              }
            />
          </div>
        )}
        
        {/* Branch Badge for non-Admin users */}
        {!isAdmin && currentUser?.branchId && (
          <div className="mb-4 flex items-center gap-2">
            <BranchBadge />
            <span className="text-sm text-muted-foreground">
              Viewing goods received for your branch
            </span>
          </div>
        )}

        {/* GRNs list */}
        {grns.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-muted-foreground text-lg">No goods received yet</p>
            {availablePOs.length > 0 && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="mt-4 px-6 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors"
              >
                Record Your First GRN
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {grns.sort((a, b) => new Date(b.createdAt || b.receivedDate) - new Date(a.createdAt || a.receivedDate)).map(grn => {
              const poId = grn.poId || grn.purchaseOrderId
              const po = purchaseOrders.find(p => p.id === poId)
              return (
                <div
                  key={grn.id}
                  className="bg-card border border-border rounded-lg p-6 shadow-sm hover:shadow-md transition-shadow cursor-pointer"
                  onClick={() => {
                    setSelectedGRN(grn)
                    setShowDetailsModal(true)
                  }}
                >
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <h3 className="text-lg font-bold text-foreground">{grn.grnNumber}</h3>
                        <span className="px-3 py-1 rounded-full text-xs font-semibold border bg-green-100 text-green-800 border-green-300">
                          Received
                        </span>
                      </div>
                      <div className="space-y-1 text-sm">
                        <p className="text-muted-foreground">
                          <span className="font-semibold">PO:</span> {getPONumber(grn.poId || grn.purchaseOrderId)}
                        </p>
                        <p className="text-muted-foreground">
                          <span className="font-semibold">Supplier:</span> {getSupplierName(grn.supplierId || po?.supplierId)}
                        </p>
                        <p className="text-muted-foreground">
                          <span className="font-semibold">Received:</span> {new Date(grn.receivedDate || grn.createdAt).toLocaleDateString()}
                          {(grn.receivedBy || grn.notes) && (
                            <> by {formatReceivedBy(grn.receivedBy) !== 'Unknown' 
                              ? formatReceivedBy(grn.receivedBy) 
                              : (grn.notes?.match(/By:\s*(.+)/)?.[1] || '')}</>
                          )}
                        </p>
                      </div>
                    </div>
                    
                    <div className="flex flex-col items-end gap-2">
                      <div className="text-right">
                        <p className="text-2xl font-bold text-foreground">
                          {BUSINESS_INFO.currency} {calculateGRNTotal(grn).toLocaleString()}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {(grn.items?.length || 0)} item{(grn.items?.length || 0) !== 1 ? 's' : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Create GRN Modal */}
      {showCreateModal && (
        <CreateGRNModal
          purchaseOrders={availablePOs}
          suppliers={suppliers}
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreateGRN}
        />
      )}

      {/* GRN Details Modal */}
      {showDetailsModal && selectedGRN && (
        <GRNDetailsModal
          grn={selectedGRN}
          po={purchaseOrders.find(p => p.id === (selectedGRN.poId || selectedGRN.purchaseOrderId))}
          supplier={suppliers.find(s => s.id === (selectedGRN.supplierId || purchaseOrders.find(p => p.id === (selectedGRN.poId || selectedGRN.purchaseOrderId))?.supplierId))}
          onClose={() => {
            setShowDetailsModal(false)
            setSelectedGRN(null)
          }}
        />
      )}
    </div>
  )
}

const MAX_RECEIVED_MULTIPLIER = 2 // Allow receiving up to 2x ordered quantity (for over-delivery cases)

function CreateGRNModal({ purchaseOrders, suppliers, onClose, onCreate }) {
  const [selectedPOId, setSelectedPOId] = useState("")
  const [receivedItems, setReceivedItems] = useState([])
  const [notes, setNotes] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  const selectedPO = purchaseOrders.find(po => po.id === selectedPOId)

  useEffect(() => {
    if (selectedPO && selectedPO.items) {
      // Initialize received items with PO items
      setReceivedItems(selectedPO.items.map(item => ({
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        orderedQuantity: item.quantity,
        receivedQuantity: item.quantity,
        unitPrice: item.unitPrice,
        isNewProduct: item.isNewProduct,
        costPrice: item.costPrice,
        sellingPrice: item.sellingPrice,
        category: item.category
      })))
    }
  }, [selectedPO])

  const handleQuantityChange = (productId, quantity) => {
    setReceivedItems(receivedItems.map(item =>
      item.productId === productId
        ? { ...item, receivedQuantity: parseInt(quantity) || 0 }
        : item
    ))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (isSubmitting) return
    if (!selectedPOId) {
      toast.error("Please select a purchase order")
      return
    }
    
    const hasReceivedItems = receivedItems.some(item => item.receivedQuantity > 0)
    if (!hasReceivedItems) {
      toast.error("Please receive at least one item")
      return
    }

    setIsSubmitting(true)
    try {
      await onCreate({
        poId: selectedPOId,
        items: receivedItems.filter(item => item.receivedQuantity > 0),
        notes
      })
    } catch (error) {
      console.error('Failed to create GRN:', error)
      setIsSubmitting(false)
    }
  }

  const calculateTotal = () => {
    return receivedItems.reduce((sum, item) => sum + (item.receivedQuantity * item.unitPrice), 0)
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-card border border-border rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-border">
          <h2 className="text-2xl font-bold text-foreground">📦 Record Goods Received</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Record goods received from suppliers and update your inventory
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6">
          <div className="mb-6">
            <label className="block text-sm font-semibold text-foreground mb-2">
              Purchase Order *
            </label>
            <select
              value={selectedPOId}
              onChange={(e) => setSelectedPOId(e.target.value)}
              className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              required
            >
              <option value="">Choose the purchase order you're receiving...</option>
              {purchaseOrders.map(po => {
                const supplier = suppliers.find(s => s.id === po.supplierId)
                return (
                  <option key={po.id} value={po.id}>
                    {po.poNumber} - {supplier?.name} ({po.items?.length || 0} items)
                  </option>
                )
              })}
            </select>
            {!selectedPOId && purchaseOrders.length === 0 && (
              <p className="text-xs text-muted-foreground mt-1">
                ℹ️ No pending purchase orders. Create a purchase order first.
              </p>
            )}
          </div>

          {/* Received Items */}
          {selectedPO && (
            <div className="border border-border rounded-lg p-4 mb-4">
              <h3 className="text-lg font-bold text-foreground mb-2">📋 Check Received Items</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Verify quantities received match what was ordered. Adjust if needed.
              </p>
              <div className="space-y-3">
                {receivedItems.map((item, index) => (
                  <div key={index} className="bg-accent/50 p-4 rounded-lg">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <p className="font-semibold text-foreground">{item.productName}</p>
                        <p className="text-sm text-muted-foreground">SKU: {item.sku}</p>
                        <p className="text-sm text-muted-foreground">
                          Unit Price: {BUSINESS_INFO.currency} {item.unitPrice.toFixed(2)}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold text-foreground mb-1">
                          📦 Ordered Quantity
                        </label>
                        <input
                          type="number"
                          value={item.orderedQuantity}
                          disabled
                          className="w-full px-3 py-2 border border-border rounded-lg bg-muted text-muted-foreground"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-foreground mb-1">
                          ✅ Received Quantity *
                        </label>
                        <input
                          type="number"
                          value={item.receivedQuantity}
                          onChange={(e) => handleQuantityChange(item.productId, e.target.value)}
                          min="0"
                          max={item.orderedQuantity * MAX_RECEIVED_MULTIPLIER}
                          className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                          placeholder="Enter received quantity"
                        />
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground mt-2">
                      Subtotal: {BUSINESS_INFO.currency} {(item.receivedQuantity * item.unitPrice).toFixed(2)}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-4 pt-4 border-t border-border flex justify-between items-center">
                <span className="text-lg font-bold text-foreground">Total Value:</span>
                <span className="text-2xl font-bold text-primary">
                  {BUSINESS_INFO.currency} {calculateTotal().toLocaleString()}
                </span>
              </div>
            </div>
          )}

          <div className="mb-6">
            <label className="block text-sm font-semibold text-foreground mb-2">
              Notes
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Any discrepancies or notes about the received goods..."
              className="w-full px-4 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-6 py-2.5 bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Recording...' : 'Record GRN'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function GRNDetailsModal({ grn, po, supplier, onClose }) {
  const calculateTotal = () => {
    if (!grn?.items || !Array.isArray(grn.items)) return 0
    return grn.items.reduce((sum, item) => sum + (item.receivedQuantity * item.unitPrice), 0)
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-card border border-border rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-border">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold text-foreground">{grn.grnNumber}</h2>
              <span className="inline-block mt-2 px-3 py-1 rounded-full text-xs font-semibold border bg-green-100 text-green-800 border-green-300">
                Received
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
              <h3 className="text-sm font-semibold text-muted-foreground mb-2">Purchase Order</h3>
              <p className="text-lg font-semibold text-foreground">{po?.poNumber || "N/A"}</p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground mb-2">Supplier</h3>
              <p className="text-lg font-semibold text-foreground">{supplier?.name || "Unknown"}</p>
              {supplier?.phone && <p className="text-sm text-muted-foreground">{supplier.phone}</p>}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground mb-2">Received Date</h3>
              <p className="text-lg font-semibold text-foreground">
                {new Date(grn.receivedDate).toLocaleDateString()}
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground mb-2">Received By</h3>
              <p className="text-lg font-semibold text-foreground">
                {getReceivedByName(grn.receivedBy)}
              </p>
              {getReceivedByRole(grn.receivedBy) && (
                <p className="text-sm text-muted-foreground">Role: {getReceivedByRole(grn.receivedBy)}</p>
              )}
            </div>
            {grn.notes && (
              <div className="md:col-span-2">
                <h3 className="text-sm font-semibold text-muted-foreground mb-2">Notes</h3>
                <p className="text-foreground">{grn.notes}</p>
              </div>
            )}
          </div>

          <div className="border border-border rounded-lg p-4 mb-6">
            <h3 className="text-lg font-bold text-foreground mb-4">Received Items</h3>
            <div className="space-y-3">
              {(grn.items || []).map((item, index) => (
                <div key={index} className="flex justify-between items-center pb-3 border-b border-border last:border-0">
                  <div>
                    <p className="font-semibold text-foreground">{item.productName}</p>
                    <p className="text-sm text-muted-foreground">SKU: {item.sku}</p>
                    {item.orderedQuantity !== item.receivedQuantity && (
                      <p className="text-sm text-orange-600">
                        Ordered: {item.orderedQuantity}, Received: {item.receivedQuantity}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-foreground">
                      {item.receivedQuantity} × {BUSINESS_INFO.currency} {item.unitPrice.toFixed(2)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {BUSINESS_INFO.currency} {(item.receivedQuantity * item.unitPrice).toFixed(2)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 pt-4 border-t border-border flex justify-between items-center">
              <span className="text-lg font-bold text-foreground">Total Value:</span>
              <span className="text-2xl font-bold text-primary">
                {BUSINESS_INFO.currency} {calculateTotal().toLocaleString()}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              onClick={onClose}
              className="px-6 py-2.5 bg-secondary hover:bg-secondary/90 text-secondary-foreground rounded-lg font-semibold transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
