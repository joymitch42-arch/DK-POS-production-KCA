/**
 * Branch Context Provider
 * Global state management for multi-branch functionality
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { supabase, isOnline, isSupabaseConfigured } from '../lib/supabaseClient'
import { loadSession } from '../utils/session'
import {
  isAdmin as checkIsAdmin,
  isManager as checkIsManager,
  isCashier as checkIsCashier,
  getUserPermissions,
  getAdminIdForBranch,
  DEFAULT_CASHIER_PERMISSIONS,
} from '../utils/branchUtils'
import { canCreateBranch, getMaxBranches } from '../utils/subscriptionUtils'
import { addChangeListener, ensureRealtimeForUser } from '../lib/realtimeSync'

// Create context
const BranchContext = createContext(null)

/**
 * Branch Provider Component
 */
export const BranchProvider = ({ children }) => {
  const [branches, setBranches] = useState([])
  const [selectedBranchId, setSelectedBranchId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  
  // Get current user from session - memoize to prevent infinite loops
  const session = loadSession()
  const userId = session?.user?.id || null
  
  // Memoize user object based on userId to prevent reference changes
  const user = useMemo(() => session?.user || null, [userId])
  const adminId = useMemo(() => user ? getAdminIdForBranch() : null, [userId])
  
  // User role checks - memoized
  const isAdmin = useMemo(() => user ? checkIsAdmin() : false, [userId])
  const isManager = useMemo(() => user ? checkIsManager() : false, [userId])
  const isCashier = useMemo(() => user ? checkIsCashier() : false, [userId])
  
  // User's assigned branch
  const userBranchId = user?.branchId || user?.branch_id || null
  
  // Get permissions
  const permissions = useMemo(() => user ? getUserPermissions() : DEFAULT_CASHIER_PERMISSIONS, [userId])

  const writeBranchesCache = useCallback((nextBranches) => {
    if (!adminId) return
    localStorage.setItem(`branches_${adminId}`, JSON.stringify(nextBranches))
  }, [adminId])

  // Load branches from Supabase
  const loadBranches = useCallback(async () => {
    if (!userId || !adminId) {
      setBranches([])
      setLoading(false)
      return
    }
    
    try {
      setLoading(true)
      setError(null)
      
      if (isOnline() && isSupabaseConfigured()) {
        // Use server-side route so reads are not blocked by RLS.
        const res = await fetch(`/api/branches?userId=${encodeURIComponent(userId)}`, {
          method: 'GET',
          headers: { 'Content-Type': 'application/json' },
        })

        const json = await res.json().catch(() => ({}))

        if (!res.ok || !json?.success) {
          console.warn('Error loading branches from server API:', json?.error || res.status)
          // Try localStorage fallback
          const cached = localStorage.getItem(`branches_${adminId}`)
          if (cached) {
            setBranches(JSON.parse(cached))
          }
        } else {
          const data = json.branches || []
          setBranches(data)
          writeBranchesCache(data)
        }
      } else {
        // Offline - use localStorage cache
        const cached = localStorage.getItem(`branches_${adminId}`)
        if (cached) {
          setBranches(JSON.parse(cached))
        }
      }
    } catch (err) {
      console.error('Error loading branches:', err)
      setError(err.message)
      
      // Try localStorage fallback
      const cached = localStorage.getItem(`branches_${adminId}`)
      if (cached) {
        setBranches(JSON.parse(cached))
      }
    } finally {
      setLoading(false)
    }
  }, [userId, adminId])
  
  // Load branches when user changes
  useEffect(() => {
    if (userId) {
      loadBranches()
    } else {
      setBranches([])
      setSelectedBranchId(null)
    }
  }, [userId, loadBranches])

  // Keep branch list in sync with Supabase real-time updates
  // This fixes "branches not updating in UI" when something creates/deletes branches
  // from the bot/PWA in another tab/device.
  useEffect(() => {
    if (!userId) return

    // Ensure realtime sync is started for current user (App.jsx normally does this,
    // but BranchContext may mount earlier on some navigation paths).
    ensureRealtimeForUser?.()

    const unsubscribe = addChangeListener('branches', (event) => {
      const record = event?.data
      const id = record?.id
      if (!id) return

      setBranches((prev) => {
        // Normalize a small subset of fields so the UI can render it reliably.
        const normalized = {
          ...record,
          id,
          name: record?.name,
          location: record?.location ?? null,
          phone: record?.phone ?? null,
          email: record?.email ?? null,
          is_active:
            record?.is_active ??
            record?.isActive ??
            record?.is_active === false
              ? record?.is_active
              : record?.isActive ?? true,
          admin_id: record?.admin_id ?? record?.adminId ?? adminId ?? null,
        }

        if (event?.eventType === 'DELETE') {
          // If selected branch was deleted, clear selection.
          if (selectedBranchId === id) {
            setSelectedBranchId(null)
            sessionStorage.removeItem('selectedBranchId')
          }

          return prev.filter((b) => b.id !== id)
        }

        // INSERT/UPDATE: upsert by id
        const exists = prev.some((b) => b.id === id)
        if (exists) return prev.map((b) => (b.id === id ? normalized : b))
        return [...prev, normalized]
      })

      // Keep cached branches aligned (best-effort; used for offline fallback).
      try {
        const cacheKey = `branches_${adminId}`
        const stored = JSON.parse(localStorage.getItem(cacheKey) || '[]')
        const id = record?.id
        if (!id) return

        if (event?.eventType === 'DELETE') {
          const next = stored.filter((b) => b.id !== id)
          localStorage.setItem(cacheKey, JSON.stringify(next))
        } else {
          const next = stored.some((b) => b.id === id)
            ? stored.map((b) => (b.id === id ? { ...b, ...record, id } : b))
            : [...stored, { ...record, id }]
          localStorage.setItem(cacheKey, JSON.stringify(next))
        }
      } catch {
        // Non-fatal: cache is only for offline fallback.
      }
    })

    return () => unsubscribe?.()
  }, [userId, adminId, selectedBranchId])
  
  // Initialize selected branch based on role
  useEffect(() => {
    if (!userId) return
    
    if (isAdmin) {
      // Admin can view all - restore previous selection or default to null (all)
      const savedSelection = sessionStorage.getItem('selectedBranchId')
      setSelectedBranchId(savedSelection || null)
    } else {
      // Manager/Cashier are locked to their branch
      setSelectedBranchId(userBranchId)
    }
  }, [userId, isAdmin, userBranchId])
  
  // Select a branch (admin only)
  const selectBranch = useCallback((branchId) => {
    if (!isAdmin) {
      console.warn('Only admin can change branch selection')
      return
    }
    
    setSelectedBranchId(branchId)
    
    if (branchId) {
      sessionStorage.setItem('selectedBranchId', branchId)
    } else {
      sessionStorage.removeItem('selectedBranchId')
    }
  }, [isAdmin])
  
  // Create a new branch (admin only)
  const createBranch = useCallback(async (branchData) => {
    if (!isAdmin) {
      throw new Error('Only admin can create branches')
    }

    // Check subscription limits before creating
    const session = loadSession()
    const userFromSession = session?.user
    const currentBranchCount = branches.length

    if (!canCreateBranch(userFromSession, currentBranchCount)) {
      const maxBranches = getMaxBranches(userFromSession)
      throw new Error(
        `Branch limit reached. You have ${currentBranchCount} of ${maxBranches} branches. Upgrade to Premium for unlimited branches.`
      )
    }

    // Generate unique branch code from name
    const generateBranchCode = (name) => {
      const prefix = name
        .replace(/[^a-zA-Z0-9]/g, '')
        .substring(0, 4)
        .toUpperCase()
        .padEnd(3, 'X')

      const timestamp = Date.now().toString().slice(-6)
      return `${prefix}-${timestamp}`
    }

    if (!adminId || !userId) {
      throw new Error('Not authenticated. Please log out and log back in.')
    }

    const now = new Date().toISOString()
    const newBranch = {
      ...branchData,
      code: branchData.code || generateBranchCode(branchData.name),
      admin_id: adminId,
      is_active: true,
      created_at: now,
      updated_at: now,
    }

    try {
      if (isOnline() && isSupabaseConfigured()) {
        // Long-term, RLS-safe path: call our server API which uses the
        // Supabase service role key and enforces admin permissions.
        const response = await fetch('/api/branches', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            branch: newBranch,
            userId,
          }),
        })

        if (!response.ok) {
          const errBody = await response.json().catch(() => ({}))
          const message =
            errBody?.error ||
            `Failed to create branch. Server returned ${response.status}`
          throw new Error(message)
        }

        const result = await response.json()
        const created = result.branch || result.data || null

        if (!created) {
          throw new Error('Branch created but response was empty.')
        }

        setBranches((prev) => {
          const next = [...prev, created]
          writeBranchesCache(next)
          return next
        })

        return created
      } else {
        // Offline - save locally
        const tempId = `local_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
        const offlineBranch = { ...newBranch, id: tempId, _isPendingSync: true }
        
        setBranches(prev => {
          const next = [...prev, offlineBranch]
          writeBranchesCache(next)
          return next
        })
        
        return offlineBranch
      }
    } catch (err) {
      const errMsg = err?.message || err?.details || err?.hint || (err?.code ? `DB error: ${err.code}` : 'Unknown error')
      console.error('Error creating branch - code:', err?.code, 'message:', err?.message, 'raw:', err)
      throw new Error(errMsg)
    }
  }, [isAdmin, adminId, branches])
  
  // Update a branch (admin only)
  const updateBranch = useCallback(async (branchId, updates) => {
    if (!isAdmin) {
      throw new Error('Only admin can update branches')
    }
    
    const updateData = {
      ...updates,
      updated_at: new Date().toISOString(),
    }
    
    try {
      if (isOnline() && isSupabaseConfigured()) {
        const { data, error: supabaseError } = await supabase
          .from('branches')
          .update(updateData)
          .eq('id', branchId)
          .select('id,name,location,phone,email,is_active,admin_id,created_at,updated_at,deleted_at')
          .single()
        
        if (supabaseError) throw supabaseError
        
        setBranches(prev => {
          const next = prev.map(b => b.id === branchId ? data : b)
          writeBranchesCache(next)
          return next
        })
        return data
      } else {
        // Offline update
        const updated = { id: branchId, ...updateData, _isPendingSync: true }
        setBranches(prev => {
          const next = prev.map(b => b.id === branchId ? { ...b, ...updated } : b)
          writeBranchesCache(next)
          return next
        })
        return updated
      }
    } catch (err) {
      console.error('Error updating branch:', err)
      throw err
    }
  }, [isAdmin])
  
  // Delete a branch (soft delete, admin only)
  const deleteBranch = useCallback(async (branchId) => {
    if (!isAdmin) {
      throw new Error('Only admin can delete branches')
    }
    
    try {
      if (isOnline() && isSupabaseConfigured()) {
        const { error: supabaseError } = await supabase
          .from('branches')
          .update({ 
            deleted_at: new Date().toISOString(),
            is_active: false 
          })
          .eq('id', branchId)
        
        if (supabaseError) throw supabaseError
      }
      
      setBranches(prev => {
        const next = prev.filter(b => b.id !== branchId)
        writeBranchesCache(next)
        return next
      })
      
      // If deleted branch was selected, clear selection
      if (selectedBranchId === branchId) {
        setSelectedBranchId(null)
        sessionStorage.removeItem('selectedBranchId')
      }
    } catch (err) {
      console.error('Error deleting branch:', err)
      throw err
    }
  }, [isAdmin, selectedBranchId])
  
  // Get branch by ID
  const getBranchById = useCallback((branchId) => {
    return branches.find(b => b.id === branchId) || null
  }, [branches])
  
  // Get current branch object
  const currentBranch = selectedBranchId ? getBranchById(selectedBranchId) : null
  
  // Filter data by selected branch
  const filterByBranch = useCallback((data) => {
    if (!Array.isArray(data)) return []
    
    // Admin with no selection sees all
    if (isAdmin && !selectedBranchId) return data
    
    // Use selected branch or user's branch
    const branchId = selectedBranchId || userBranchId
    if (!branchId) return isAdmin ? data : []
    
    return data.filter(item => {
      const itemBranch = item.branchId || item.branch_id
      return itemBranch === branchId
    })
  }, [isAdmin, selectedBranchId, userBranchId])
  
  // Check if user can edit specific module
  const canEdit = useCallback((module) => {
    // Admin is monitor-only
    if (isAdmin) return false
    
    // Manager has full edit access
    if (isManager) return true
    
    // Cashier depends on permissions
    if (isCashier) {
      switch (module) {
        case 'transactions':
          return true
        case 'purchaseOrders':
          return permissions.can_create_purchase_orders
        case 'goodsReceivedNotes':
        case 'grn':
          return permissions.can_receive_goods
        default:
          return false
      }
    }
    
    return false
  }, [isAdmin, isManager, isCashier, permissions])
  
  // Context value
  const value = {
    // State
    branches,
    selectedBranchId,
    currentBranch,
    loading,
    error,
    
    // User info
    user,
    adminId,
    userBranchId,
    isAdmin,
    isManager,
    isCashier,
    permissions,
    
    // Actions
    selectBranch,
    loadBranches,
    createBranch,
    updateBranch,
    deleteBranch,
    getBranchById,
    
    // Helpers
    filterByBranch,
    canEdit,
  }
  
  return (
    <BranchContext.Provider value={value}>
      {children}
    </BranchContext.Provider>
  )
}

/**
 * Hook to use branch context
 */
export const useBranchContext = () => {
  const context = useContext(BranchContext)
  if (!context) {
    throw new Error('useBranchContext must be used within a BranchProvider')
  }
  return context
}

export default BranchContext
