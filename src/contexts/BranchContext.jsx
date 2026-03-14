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
        const { data, error: supabaseError } = await supabase
          .from('branches')
          .select('id,name,location,phone,email,is_active,admin_id,created_at,updated_at,deleted_at')
          .eq('admin_id', adminId)
          .is('deleted_at', null)
          .order('name', { ascending: true })
        
        if (supabaseError) {
          console.warn('Error loading branches from Supabase:', supabaseError.message)
          // Try localStorage fallback
          const cached = localStorage.getItem(`branches_${adminId}`)
          if (cached) {
            setBranches(JSON.parse(cached))
          }
        } else {
          setBranches(data || [])
          // Cache in localStorage
          if (data) {
            localStorage.setItem(`branches_${adminId}`, JSON.stringify(data))
          }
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
    const user = session?.user
    const currentBranchCount = branches.length
    
    if (!canCreateBranch(user, currentBranchCount)) {
      const maxBranches = getMaxBranches(user)
      throw new Error(
        `Branch limit reached. You have ${currentBranchCount} of ${maxBranches} branches. Upgrade to Premium for unlimited branches.`
      )
    }
    
    // Generate unique branch code from name
    const generateBranchCode = (name) => {
      // Take first 3-4 characters of the name, remove spaces, uppercase
      const prefix = name
        .replace(/[^a-zA-Z0-9]/g, '') // Remove special chars
        .substring(0, 4)
        .toUpperCase()
        .padEnd(3, 'X') // Ensure at least 3 chars
      
      // Add timestamp suffix for uniqueness
      const timestamp = Date.now().toString().slice(-6)
      return `${prefix}-${timestamp}`
    }
    
    const newBranch = {
      ...branchData,
      code: branchData.code || generateBranchCode(branchData.name),
      admin_id: adminId,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    
    try {
      if (isOnline() && isSupabaseConfigured()) {
        const { data, error: supabaseError } = await supabase
          .from('branches')
          .insert(newBranch)
          .select('id,name,location,phone,email,is_active,admin_id,created_at,updated_at,deleted_at')
          .single()
        
        if (supabaseError) throw supabaseError
        
        setBranches(prev => [...prev, data])
        
        // Update cache
        localStorage.setItem(`branches_${adminId}`, JSON.stringify([...branches, data]))
        
        return data
      } else {
        // Offline - save locally
        const tempId = `local_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
        const offlineBranch = { ...newBranch, id: tempId, _isPendingSync: true }
        
        setBranches(prev => [...prev, offlineBranch])
        localStorage.setItem(`branches_${adminId}`, JSON.stringify([...branches, offlineBranch]))
        
        return offlineBranch
      }
    } catch (err) {
      console.error('Error creating branch:', err)
      throw err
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
        
        setBranches(prev => prev.map(b => b.id === branchId ? data : b))
        return data
      } else {
        // Offline update
        const updated = { id: branchId, ...updateData, _isPendingSync: true }
        setBranches(prev => prev.map(b => b.id === branchId ? { ...b, ...updated } : b))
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
      
      setBranches(prev => prev.filter(b => b.id !== branchId))
      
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
    if (!branchId) return data
    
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
