/**
 * useBranch Hook
 * Custom hook for accessing branch context and utilities
 */

import { useState, useEffect, useCallback } from 'react'
import { supabase, isOnline, isSupabaseConfigured } from '../lib/supabaseClient'
import {
  getCurrentUser,
  getCurrentBranchId,
  isAdmin,
  isManager,
  isCashier,
  getUserPermissions,
  hasPermission,
  canEditModule,
  canViewModule,
  filterByBranch,
  getAdminIdForBranch,
} from '../utils/branchUtils'

/**
 * Hook to manage branch state and operations
 */
export const useBranch = () => {
  const [branches, setBranches] = useState([])
  const [selectedBranchId, setSelectedBranchId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  
  const user = getCurrentUser()
  const userBranchId = getCurrentBranchId()
  const adminId = getAdminIdForBranch()
  
  // Load branches from Supabase
  const loadBranches = useCallback(async () => {
    if (!user || !adminId) {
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
        
        if (supabaseError) throw supabaseError
        setBranches(data || [])
      } else {
        // Fallback to localStorage cache
        const cached = localStorage.getItem(`branches_${adminId}`)
        if (cached) {
          setBranches(JSON.parse(cached))
        }
      }
    } catch (err) {
      console.error('Error loading branches:', err)
      setError(err.message)
      setBranches([])
    } finally {
      setLoading(false)
    }
  }, [user, adminId])
  
  // Load branches on mount
  useEffect(() => {
    loadBranches()
  }, [loadBranches])
  
  // Cache branches in localStorage
  useEffect(() => {
    if (branches.length > 0 && adminId) {
      localStorage.setItem(`branches_${adminId}`, JSON.stringify(branches))
    }
  }, [branches, adminId])
  
  // Initialize selected branch
  useEffect(() => {
    if (!isAdmin()) {
      // Non-admin users are locked to their branch
      setSelectedBranchId(userBranchId)
    } else {
      // Admin can select any branch, default to 'all'
      const savedSelection = sessionStorage.getItem('selectedBranchId')
      setSelectedBranchId(savedSelection || null)
    }
  }, [userBranchId])
  
  // Save selected branch to session
  const selectBranch = useCallback((branchId) => {
    if (!isAdmin()) return // Only admin can change selection
    
    setSelectedBranchId(branchId)
    if (branchId) {
      sessionStorage.setItem('selectedBranchId', branchId)
    } else {
      sessionStorage.removeItem('selectedBranchId')
    }
  }, [])
  
  // Create a new branch
  const createBranch = useCallback(async (branchData) => {
    if (!isAdmin()) {
      throw new Error('Only admin can create branches')
    }
    
    try {
      const newBranch = {
        ...branchData,
        admin_id: adminId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      
      if (isOnline() && isSupabaseConfigured()) {
        const { data, error: supabaseError } = await supabase
          .from('branches')
          .insert(newBranch)
          .select('id,name,location,phone,email,is_active,admin_id,created_at,updated_at,deleted_at')
          .single()
        
        if (supabaseError) throw supabaseError
        
        setBranches(prev => [...prev, data])
        return data
      } else {
        // Offline - save to localStorage
        const tempId = `local_${Date.now()}`
        const offlineBranch = { ...newBranch, id: tempId, _isPendingSync: true }
        setBranches(prev => [...prev, offlineBranch])
        return offlineBranch
      }
    } catch (err) {
      console.error('Error creating branch:', err)
      throw err
    }
  }, [adminId])
  
  // Update a branch
  const updateBranch = useCallback(async (branchId, updates) => {
    if (!isAdmin()) {
      throw new Error('Only admin can update branches')
    }
    
    try {
      const updateData = {
        ...updates,
        updated_at: new Date().toISOString(),
      }
      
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
        setBranches(prev => prev.map(b => 
          b.id === branchId ? { ...b, ...updateData, _isPendingSync: true } : b
        ))
        return { id: branchId, ...updateData }
      }
    } catch (err) {
      console.error('Error updating branch:', err)
      throw err
    }
  }, [])
  
  // Delete (soft) a branch
  const deleteBranch = useCallback(async (branchId) => {
    if (!isAdmin()) {
      throw new Error('Only admin can delete branches')
    }
    
    try {
      const deleteData = {
        deleted_at: new Date().toISOString(),
        is_active: false,
      }
      
      if (isOnline() && isSupabaseConfigured()) {
        const { error: supabaseError } = await supabase
          .from('branches')
          .update(deleteData)
          .eq('id', branchId)
        
        if (supabaseError) throw supabaseError
      }
      
      setBranches(prev => prev.filter(b => b.id !== branchId))
    } catch (err) {
      console.error('Error deleting branch:', err)
      throw err
    }
  }, [])
  
  // Get branch by ID
  const getBranchById = useCallback((branchId) => {
    return branches.find(b => b.id === branchId) || null
  }, [branches])
  
  // Get current selected branch object
  const currentBranch = selectedBranchId 
    ? getBranchById(selectedBranchId)
    : null
  
  // Filter data helper
  const filterDataByBranch = useCallback((data) => {
    return filterByBranch(data, selectedBranchId)
  }, [selectedBranchId])
  
  return {
    // State
    branches,
    selectedBranchId,
    currentBranch,
    loading,
    error,
    
    // User context
    user,
    userBranchId,
    isAdmin: isAdmin(),
    isManager: isManager(),
    isCashier: isCashier(),
    permissions: getUserPermissions(),
    
    // Actions
    selectBranch,
    loadBranches,
    createBranch,
    updateBranch,
    deleteBranch,
    getBranchById,
    
    // Helpers
    filterDataByBranch,
    hasPermission,
    canEditModule,
    canViewModule,
  }
}

export default useBranch
