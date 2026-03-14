"use client"

import { useState, useEffect, useRef } from "react"
import LoginPage from "./views/LoginPage"
import PosPage from "./views/PosPage"
import InventoryPage from "./views/InventoryPage"
import AdminDashboard from "./views/AdminDashboard"
import CashierDashboard from "./views/CashierDashboard"
import ManagerDashboard from "./views/ManagerDashboard"
import ReportsPage from "./views/ReportsPage"
import DataManagementPage from "./views/DataManagementPage"
import SuppliersPage from "./views/SuppliersPage"
import PurchaseOrdersPage from "./views/PurchaseOrdersPage"
import GoodsReceivedPage from "./views/GoodsReceivedPage"
import SupplierPaymentsPage from "./views/SupplierPaymentsPage"
import BranchManagementPage from './views/BranchManagementPage'
import UsersManagementPage from './views/UsersManagementPage'
import { BranchProvider } from './contexts/BranchContext'
import CustomersPage from "./views/CustomersPage"
import ExpensesPage from "./views/ExpensesPage"
import UserGuidePage from "./views/UserGuidePage"
import AdminSettingsPage from "./views/AdminSettingsPage"
import TransactionsHistoryPage from "./views/TransactionsHistoryPage"
import Sidebar from "./components/Sidebar"
import ScrollArea from "./components/ScrollArea"
import PWAInstallPrompt from "./components/PWAInstallPrompt"
import PWAUpdatePrompt from "./components/PWAUpdatePrompt"
import ServiceWorkerRegistration from "./components/ServiceWorkerRegistration"
import SyncStatusBar from "./components/SyncStatusBar"
import RequireActiveShift from "./components/RequireActiveShift"
import DeveloperAdminPanel from "./components/DeveloperAdminPanel"
import { ThemeProvider } from "./components/ThemeProvider"
import { readData, writeData, getStorageMode, readSharedData, writeSharedData, migrateTransactionsPaymentStatus } from "./utils/storage"
import { saveSession, loadSession, updateSessionPage, clearSession } from "./utils/session"
import { initializeDefaultUsers, registerUser, getAdminIdForStorage } from "./utils/auth"
import { calculateVAT, calculateProfit, calculateMargin } from "./utils/pricing"
import { startAutoSync, stopAutoSync } from "./utils/syncManager"
import { initializeRealtimeSync, stopRealtimeSync, addChangeListener, isRealtimeSyncActive, ensureRealtimeForUser, addNotificationListener } from "./lib/realtimeSync"
import { isVerboseEnabled } from "./utils/debug"
import { toast } from "sonner"

// Silent log - only logs when verbose mode is enabled
const slog = (...args) => { if (isVerboseEnabled()) console.log(...args) }

export default function App() {
  const [currentPage, setCurrentPage] = useState("login")
  const [userRole, setUserRole] = useState(null)
  const [currentUser, setCurrentUser] = useState(null)
  const [inventory, setInventory] = useState([])
  const [storageMode, setStorageMode] = useState("web")
  const [showDeveloperPanel, setShowDeveloperPanel] = useState(false)
  const syncManagerInitialized = useRef(false)

  // Load data from storage on mount
  useEffect(() => {
    const loadData = async () => {
      try {
        const mode = getStorageMode()
        setStorageMode(mode)
        
        // Initialize default users (admin and cashier) if none exist - do in background
        initializeDefaultUsers().catch(err => console.error("User init error:", err))
        
        // Restore user session with validation
        const session = loadSession()
        if (session) {
          console.log('✅ Session found')
          
          // Get admin ID for storage (for cashiers/managers, uses their creator's ID)
          const adminId = getAdminIdForStorage(session.user)
          
          // Only load data if we have a valid adminId
          if (!adminId) {
            console.error('❌ Invalid admin ID from session user', session.user)
            console.error('❌ Clearing invalid session and redirecting to login')
            clearSession()
            // Don't set user state - stay on login page
            return
          }
          
          // Restore session state
          setUserRole(session.userRole)
          setCurrentPage(session.currentPage)
          setCurrentUser(session.user)
          console.log('✅ Session restored')
          
          // Load admin-specific inventory (isolated per admin)
          readSharedData(adminId).then(data => {
            if (data && data.inventory && data.inventory.length > 0) {
              setInventory(data.inventory)
            } else {
              // Initialize with empty data - admin will populate their own inventory
              writeSharedData({ 
                inventory: [], 
                transactions: [], 
                suppliers: [],
                purchaseOrders: [],
                goodsReceivedNotes: [],
                supplierPayments: [],
                stockAdjustments: [],
                customers: [], 
                expenses: [],
                settings: {
                  storeName: 'DK POS',
                  currency: 'KES',
                  vatRate: 0.16,
                  vatEnabled: true,
                  spendingLimitPercentage: 50,
                  enableSpendingAlerts: true,
                  lastBackupDate: null
                },
                lastSync: null
              }, adminId)
              setInventory([])
            }
          }).catch(err => console.error("Data load error:", err))
        }
      } catch (error) {
        console.error("Error loading data:", error)
      }
    }
    
    loadData()
  }, [])

  // Initialize sync manager when user logs in
  useEffect(() => {
    if (!currentUser || syncManagerInitialized.current) return
    
    const adminId = getAdminIdForStorage(currentUser)
    if (!adminId) return
    
    console.log('🔄 Starting sync manager for admin:', adminId)
    startAutoSync()
    
    // Initialize real-time sync for live updates from Supabase
    console.log('📡 Starting real-time sync...')
    initializeRealtimeSync()
    
    syncManagerInitialized.current = true
    
    return () => {
      console.log('🛑 Stopping sync manager')
      stopAutoSync()
      stopRealtimeSync()
      syncManagerInitialized.current = false
    }
  }, [currentUser])
  
  // Keyboard listener for Developer Admin Panel (Ctrl+Shift+D)
  useEffect(() => {
    const handleKeyPress = (e) => {
      // Ctrl+Shift+D opens the developer panel
      // Check both 'D' and 'd' to handle different browser behaviors
      if (e.ctrlKey && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
        e.preventDefault();
        console.log('🔧 Developer panel toggle triggered', { 
          currentUser: currentUser?.email, 
          isSuperAdmin: currentUser?.is_super_admin 
        });
        setShowDeveloperPanel(prev => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, []);

  // Handle user changes (same laptop, different shift) and setup admin notifications
  useEffect(() => {
    if (!currentUser) return
    
    // Ensure real-time subscriptions are for the current user
    // This handles same laptop, different shift scenarios
    ensureRealtimeForUser()
    
    // Setup notification listener for admin/managers
    // Uses batching to avoid overwhelming UI during high-volume periods
    const isManager = currentUser.role === 'admin' || currentUser.role === 'manager'
    
    if (isManager) {
      // Batch transaction notifications over 5-second windows
      let pendingTransactions = []
      let batchTimeout = null
      const BATCH_WINDOW_MS = 5000
      const TOAST_DURATION_MS = 2000
      
      const showBatchedNotification = () => {
        if (pendingTransactions.length === 0) return
        
        const count = pendingTransactions.length
        const totalAmount = pendingTransactions.reduce((sum, t) => sum + (t.data?.total || 0), 0)
        
        const message = count === 1 
          ? pendingTransactions[0].message
          : `${count} new sales • KES ${totalAmount.toLocaleString()}`
        
        toast.success('💰 New Sales', {
          description: message,
          duration: TOAST_DURATION_MS,
          className: 'bg-green-50 border-green-500 dark:bg-green-950 dark:border-green-600',
        })
        
        pendingTransactions = []
        batchTimeout = null
      }
      
      const unsubscribeNotifications = addNotificationListener((notification) => {
        // Only show transaction notifications (ignore inventory updates, stock adjustments)
        if (notification.type !== 'transaction') return
        
        // Add to batch
        pendingTransactions.push(notification)
        
        // Start batch timer if not already running
        if (!batchTimeout) {
          batchTimeout = setTimeout(showBatchedNotification, BATCH_WINDOW_MS)
        }
        
        // If this is the first transaction, show immediately (feels responsive)
        // Subsequent ones within the window will be batched
        if (pendingTransactions.length === 1) {
          // Show quick preview, then clear for batch
          toast.success(notification.title, {
            description: notification.message,
            duration: TOAST_DURATION_MS,
            className: 'bg-green-50 border-green-500 dark:bg-green-950 dark:border-green-600',
          })
          pendingTransactions = []
        }
      })
      
      return () => {
        unsubscribeNotifications()
        if (batchTimeout) clearTimeout(batchTimeout)
      }
    }
  }, [currentUser])
  
  // Periodically refresh inventory to sync changes from other users (e.g., cashier marking PO as received)
  // NOTE: This is a lightweight sync. InventoryPage manages its own data loading/saving.
  useEffect(() => {
    if (!currentUser) return // Only refresh when logged in
    
    const refreshInventory = async () => {
      try {
        const adminId = getAdminIdForStorage(currentUser)
        if (!adminId) {
          console.warn('⚠️ refreshInventory: Invalid adminId, skipping refresh')
          return
        }
        const data = await readSharedData(adminId)
        if (data && data.inventory) {
          setInventory(data.inventory)
        }
      } catch (error) {
        console.error("Error refreshing inventory:", error)
      }
    }
    
    // Real-time listener for inventory changes
    const unsubscribe = addChangeListener('inventory', (event) => {
      console.log('📊 App Real-time inventory update:', event.eventType)
      refreshInventory()
    })
    
    // Fallback polling only when real-time is not active (offline)
    const interval = setInterval(() => {
      if (!isRealtimeSyncActive()) {
        console.log('📡 App: Real-time inactive, polling...')
        refreshInventory()
      }
    }, 30000)
    
    return () => {
      unsubscribe()
      clearInterval(interval)
    }
  }, [currentUser])

  // NOTE: Removed auto-save useEffect here - InventoryPage now manages its own saves
  // This prevents race conditions and ensures atomic database operations

  const handleLogin = async (role, user) => {
    // Validate user object before proceeding
    if (!user || !user.id || !user.role || !user.email || !user.name) {
      console.error('❌ Invalid user object received in handleLogin')
      alert('Login failed: Invalid user data. Please try again.')
      return
    }
    
    console.log('✅ User logged in successfully')
    
    setUserRole(role)
    setCurrentUser(user)
    let page = "pos"
    if (role === "admin") {
      page = "admin-dashboard"
    } else if (role === "manager") {
      page = "manager-dashboard"
    }
    setCurrentPage(page)
    
    // Save session using utility with user data
    saveSession(role, page, user)
    
    // Get admin ID for storage (for cashiers/managers, uses their creator's ID)
    const adminId = getAdminIdForStorage(user)
    
    if (!adminId) {
      console.error('❌ Cannot load data: Invalid admin ID for user', user)
      alert('User configuration error. Please contact support.')
      return
    }
    
    // Run one-time migration to fix transaction paymentStatus (after adminId is validated)
    try {
      const migrationResult = await migrateTransactionsPaymentStatus(adminId)
      if (migrationResult.migrated > 0) {
        console.log(`✅ Migration: Fixed ${migrationResult.migrated} transactions`)
      }
    } catch (migrationError) {
      console.error('Migration failed:', migrationError)
      // Don't block login if migration fails
    }
    
    // Pure offline: Load from admin-specific local storage only
    try {
      const data = await readSharedData(adminId)
      if (data && data.inventory && data.inventory.length > 0) {
        console.log(`✅ Loaded data from admin-specific storage (adminId: ${adminId})`)
        setInventory(data.inventory)
      } else {
        // Initialize with empty data - admin will populate their own inventory
        console.log(`✅ Initializing admin ${adminId} with empty data`)
        const emptyData = {
          inventory: [],
          transactions: [],
          suppliers: [],
          purchaseOrders: [],
          goodsReceivedNotes: [],
          supplierPayments: [],
          stockAdjustments: [],
          customers: [],
          expenses: [],
          settings: {
            storeName: 'DK POS',
            currency: 'KES',
            vatRate: 0.16,
            vatEnabled: true,
            spendingLimitPercentage: 50,
            enableSpendingAlerts: true,
            lastBackupDate: null
          },
          lastSync: null
        }
        await writeSharedData(emptyData, adminId)
        setInventory([])
      }
    } catch (error) {
      console.error("Error loading data:", error)
      
      // Fall back to empty inventory on error
      setInventory([])
    }
  }

  const handleLogout = () => {
    setCurrentPage("login")
    setUserRole(null)
    setCurrentUser(null)
    
    // Clear session using utility
    clearSession()
  }

  // No loading screen - go straight to login or main app
  if (currentPage === "login") {
    return (
      <ThemeProvider>
        <LoginPage onLogin={handleLogin} />
      </ThemeProvider>
    )
  }

  return (
    <ThemeProvider>
      <BranchProvider currentUser={currentUser}>
      <div className="flex h-screen bg-background">
        <Sidebar 
          currentPage={currentPage} 
          onPageChange={(page) => {
            setCurrentPage(page)
            // Update session using utility
            updateSessionPage(page)
          }} 
          userRole={userRole} 
          currentUser={currentUser}
          onLogout={handleLogout} 
        />
        <ScrollArea className="flex-1">
          {currentPage === "pos" && (
            <RequireActiveShift 
              currentUser={currentUser}
              onRedirect={(page) => {
                setCurrentPage(page)
                updateSessionPage(page)
              }}
            >
              <PosPage key={currentUser?.id} inventory={inventory} onInventoryChange={setInventory} currentUser={currentUser} />
            </RequireActiveShift>
          )}
          {currentPage === "inventory" && <InventoryPage key={currentUser?.id} inventory={inventory} onInventoryChange={setInventory} currentUser={currentUser} />}
          {currentPage === "customers" && <CustomersPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "admin-dashboard" && <AdminDashboard key={currentUser?.id} currentUser={currentUser} onPageChange={(page) => {
            setCurrentPage(page)
            updateSessionPage(page)
          }} />}
          {currentPage === "cashier-dashboard" && <CashierDashboard key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "manager-dashboard" && <ManagerDashboard key={currentUser?.id} currentUser={currentUser} onPageChange={(page) => {
            setCurrentPage(page)
            updateSessionPage(page)
          }} />}
          {currentPage === "reports" && <ReportsPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "transactions-history" && <TransactionsHistoryPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "expenses" && <ExpensesPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "user-guide" && <UserGuidePage />}
          {currentPage === "data-management" && <DataManagementPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "admin-settings" && <AdminSettingsPage currentUser={currentUser} inventory={inventory} />}
          {currentPage === "suppliers" && <SuppliersPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "purchase-orders" && <PurchaseOrdersPage key={currentUser?.id} currentUser={currentUser} onInventoryChange={setInventory} />}
          {currentPage === "goods-received" && <GoodsReceivedPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "supplier-payments" && <SupplierPaymentsPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "branches" && <BranchManagementPage key={currentUser?.id} currentUser={currentUser} />}
          {currentPage === "users-management" && <UsersManagementPage key={currentUser?.id} currentUser={currentUser} />}
        </ScrollArea>
        <PWAInstallPrompt />
        <PWAUpdatePrompt />
        <ServiceWorkerRegistration />
        <SyncStatusBar />
        <DeveloperAdminPanel 
          isOpen={showDeveloperPanel} 
          onClose={() => setShowDeveloperPanel(false)}
          currentUser={currentUser}
        />
      </div>
      </BranchProvider>
    </ThemeProvider>
  )
}
