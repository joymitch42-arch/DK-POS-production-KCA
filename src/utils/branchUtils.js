/**
 * Branch Utilities
 * Helper functions for multi-branch operations
 */

import { loadSession } from './session'

// Default permissions for new cashiers
export const DEFAULT_CASHIER_PERMISSIONS = {
  can_create_purchase_orders: false,
  can_receive_goods: false,
  can_view_expenses: true,
  can_view_suppliers: true,
  can_export_reports: true,
}

// Default permissions for managers (full access to their branch)
export const DEFAULT_MANAGER_PERMISSIONS = {
  can_create_purchase_orders: true,
  can_receive_goods: true,
  can_view_expenses: true,
  can_view_suppliers: true,
  can_export_reports: true,
}

/**
 * Get current user from session
 */
export const getCurrentUser = () => {
  const session = loadSession()
  return session?.user || null
}

/**
 * Get current user's branch ID
 * Returns null for admin (can see all branches)
 */
export const getCurrentBranchId = () => {
  const user = getCurrentUser()
  if (!user) return null
  
  // Admin has no branch - can see all
  if (user.role === 'admin') return null
  
  return user.branchId || user.branch_id || null
}

/**
 * Check if current user is admin
 */
/**
 * Check if user is admin
 * @param {object} user - Optional user object to check (defaults to current user from session)
 */
export const isAdmin = (user = null) => {
  const targetUser = user || getCurrentUser()
  return targetUser?.role === 'admin'
}

/**
 * Check if current user is manager
 * @param {object} user - Optional user object to check (defaults to current user from session)
 */
export const isManager = (user = null) => {
  const targetUser = user || getCurrentUser()
  return targetUser?.role === 'manager'
}

/**
 * Check if current user is cashier
 * @param {object} user - Optional user object to check (defaults to current user from session)
 */
export const isCashier = (user = null) => {
  const targetUser = user || getCurrentUser()
  return targetUser?.role === 'cashier'
}

/**
 * Get user's permissions
 * @param {object} user - Optional user object (defaults to current user from session)
 */
export const getUserPermissions = (user = null) => {
  const targetUser = user || getCurrentUser()
  if (!targetUser) return {}
  
  // Admin has all permissions
  if (targetUser.role === 'admin') {
    return {
      can_create_purchase_orders: true,
      can_receive_goods: true,
      can_view_expenses: true,
      can_view_suppliers: true,
      can_export_reports: true,
      can_manage_branches: true,
      can_manage_users: true,
      can_view_all_branches: true,
    }
  }
  
  // Manager has full branch permissions
  if (targetUser.role === 'manager') {
    return {
      ...DEFAULT_MANAGER_PERMISSIONS,
      can_manage_users: true, // Can manage cashiers in their branch
      can_view_all_branches: false,
      can_manage_branches: false,
    }
  }
  
  // Cashier permissions from database
  return {
    ...DEFAULT_CASHIER_PERMISSIONS,
    ...(targetUser.permissions || {}),
    can_manage_users: false,
    can_view_all_branches: false,
    can_manage_branches: false,
  }
}

/**
 * Check if user has a specific permission
 * @param {object} user - User object to check (or permission string for backward compat)
 * @param {string} permission - Permission key to check
 */
export const hasPermission = (user, permission) => {
  // Handle backward compatibility - if first param is string, it's the permission
  let targetUser = user
  let targetPermission = permission
  if (typeof user === 'string') {
    targetPermission = user
    targetUser = getCurrentUser()
  }
  const permissions = getUserPermissions(targetUser)
  return permissions[targetPermission] === true
}

/**
 * Check if user can edit data
 * @param {object} user - Optional user object (defaults to current user from session)
 */
export const canEditData = (user = null) => {
  const targetUser = user || getCurrentUser()
  if (!targetUser) return false
  
  // Admin has full edit access
  if (targetUser.role === 'admin') return true
  
  // Manager and cashier can edit their branch data
  return true
}

/**
 * Check if user can edit specific module
 * @param {object} user - User object to check (or module string for backward compat)
 * @param {string} module - Module name (inventory, purchaseOrders, etc.)
 */
export const canEditModule = (user, module) => {
  // Handle backward compatibility - if first param is string, it's the module
  let targetUser = user
  let targetModule = module
  if (typeof user === 'string') {
    targetModule = user
    targetUser = getCurrentUser()
  }
  if (!targetUser) return false
  
  // Admin has full edit access to all modules
  if (targetUser.role === 'admin') return true
  
  // Manager has full edit access to their branch
  if (targetUser.role === 'manager') return true
  
  // Cashier permissions depend on the module
  if (targetUser.role === 'cashier') {
    const permissions = getUserPermissions(targetUser)
    
    switch (targetModule) {
      case 'transactions':
        return true // Cashiers can always create transactions
      case 'purchaseOrders':
      case 'purchase_orders':
        return permissions.can_create_purchase_orders
      case 'goodsReceivedNotes':
      case 'grn':
        return permissions.can_receive_goods
      case 'inventory':
      case 'suppliers':
      case 'expenses':
        return false // View only for cashiers
      default:
        return false
    }
  }
  
  return false
}

/**
 * Check if user can view a module
 * @param {object} user - User object to check (or module string for backward compat)
 * @param {string} module - Module name
 */
export const canViewModule = (user, module) => {
  // Handle backward compatibility - if first param is string, it's the module
  let targetUser = user
  let targetModule = module
  if (typeof user === 'string') {
    targetModule = user
    targetUser = getCurrentUser()
  }
  if (!targetUser) return false
  
  const permissions = getUserPermissions(targetUser)
  
  switch (targetModule) {
    case 'branches':
      return targetUser.role === 'admin'
    case 'users':
      return targetUser.role === 'admin' || targetUser.role === 'manager'
    case 'expenses':
      return permissions.can_view_expenses
    case 'suppliers':
      return permissions.can_view_suppliers
    case 'purchaseOrders':
    case 'purchase_orders':
      return targetUser.role !== 'cashier' || permissions.can_create_purchase_orders
    case 'goodsReceivedNotes':
    case 'grn':
      return targetUser.role !== 'cashier' || permissions.can_receive_goods
    default:
      return true // Most modules visible to all
  }
}

/**
 * Filter data by branch
 * @param {array} data - Array of items to filter
 * @param {string} selectedBranchId - Branch ID to filter by (null for all)
 */
export const filterByBranch = (data, selectedBranchId = null) => {
  if (!Array.isArray(data)) return []
  
  const user = getCurrentUser()
  if (!user) return []
  
  // If no branch filter selected (and user is admin), show all
  if (user.role === 'admin' && !selectedBranchId) {
    return data
  }
  
  // Use selected branch for admin, or user's branch for others
  const branchId = selectedBranchId || getCurrentBranchId()
  
  // Fail closed for non-admin users with missing branch assignment.
  if (!branchId) return user.role === 'admin' ? data : []
  
  // Filter by branch
  return data.filter(item => {
    const itemBranchId = item.branchId || item.branch_id
    return itemBranchId === branchId
  })
}

/**
 * Get admin ID for storage operations
 * This maintains backward compatibility
 */
export const getAdminIdForBranch = () => {
  const user = getCurrentUser()
  if (!user) return null
  
  // If user is admin, return their ID
  if (user.role === 'admin') return user.id
  
  // Otherwise return their createdBy (admin's ID)
  return user.createdBy || user.created_by || user.adminId || user.admin_id
}

/**
 * Prepare data for saving with branch context
 * @param {object} data - Data to prepare
 */
export const prepareDataWithBranch = (data) => {
  const user = getCurrentUser()
  if (!user) return data
  
  const branchId = getCurrentBranchId()
  const adminId = getAdminIdForBranch()
  
  return {
    ...data,
    branch_id: branchId,
    branchId: branchId, // For IndexedDB compatibility
    admin_id: adminId,
    adminId: adminId, // For IndexedDB compatibility
  }
}

/**
 * Get branch display name
 * @param {object} branch - Branch object
 */
export const getBranchDisplayName = (branch) => {
  if (!branch) return 'Unknown Branch'
  return branch.name || branch.code || 'Unnamed Branch'
}

/**
 * Sort branches by name
 * @param {array} branches - Array of branches
 */
export const sortBranchesByName = (branches) => {
  if (!Array.isArray(branches)) return []
  return [...branches].sort((a, b) => {
    const nameA = (a.name || '').toLowerCase()
    const nameB = (b.name || '').toLowerCase()
    return nameA.localeCompare(nameB)
  })
}

export default {
  getCurrentUser,
  getCurrentBranchId,
  isAdmin,
  isManager,
  isCashier,
  getUserPermissions,
  hasPermission,
  canEditData,
  canEditModule,
  canViewModule,
  filterByBranch,
  getAdminIdForBranch,
  prepareDataWithBranch,
  getBranchDisplayName,
  sortBranchesByName,
  DEFAULT_CASHIER_PERMISSIONS,
  DEFAULT_MANAGER_PERMISSIONS,
}
