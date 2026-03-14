import React, { useState, useEffect, useMemo } from 'react'
import { Card, CardContent } from '../../components/ui/card'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Label } from '../../components/ui/label'
import { Badge } from '../../components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../components/ui/alert-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select'
import { Checkbox } from '../../components/ui/checkbox'
import { Alert, AlertDescription } from '../../components/ui/alert'
import { Users, UserPlus, Search, Edit, Trash2, Shield, Building2, RefreshCw, AlertCircle, UserCheck, Eye, EyeOff } from 'lucide-react'
import { useBranchContext } from '../contexts/BranchContext'
import { isAdmin, isManager } from '../utils/branchUtils'
import { registerUser, getAllUsers, deleteUser, updateUser, hashPassword, getAdminIdForStorage, getDefaultPermissions } from '../utils/auth'
import { addChangeListener, isRealtimeSyncActive } from '../lib/realtimeSync'
import TopBar from '../components/TopBar'

export default function UsersManagementPage({ currentUser }) {
  const { branches, selectedBranchId, user } = useBranchContext()
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [selectedUser, setSelectedUser] = useState(null)
  const [userToDelete, setUserToDelete] = useState(null)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [showPassword, setShowPassword] = useState(false)
  const [showEditPassword, setShowEditPassword] = useState(false)
  
  // Form state
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    role: 'cashier',
    branchId: '',
    permissions: getDefaultPermissions('cashier')
  })

  const adminId = getAdminIdForStorage(currentUser)
  const userIsAdmin = isAdmin(currentUser)
  const userIsManager = isManager(currentUser)

  // Load users
  useEffect(() => {
    loadUsers()
  }, [currentUser])

  // Real-time subscription for users
  useEffect(() => {
    const unsubscribeUsers = addChangeListener('users', (event) => {
      console.log('👤 UsersManagement Real-time users update:', event.eventType)
      loadUsers()
    })
    
    return () => unsubscribeUsers()
  }, [currentUser])

  const loadUsers = async () => {
    setLoading(true)
    setError(null)
    try {
      const allUsers = await getAllUsers(adminId)
      setUsers(allUsers || [])
    } catch (err) {
      console.error('Error loading users:', err)
      setError('Failed to load users')
    } finally {
      setLoading(false)
    }
  }

  // Filter users based on role and selected branch
  const filteredUsers = useMemo(() => {
    let result = users

    // Exclude admin from the list (they manage themselves)
    result = result.filter(u => u.role !== 'admin')

    // Managers can only see users in their branch
    if (userIsManager) {
      result = result.filter(u => u.branchId === currentUser.branchId)
    } else if (userIsAdmin && selectedBranchId) {
      // Admin can filter by branch
      result = result.filter(u => u.branchId === selectedBranchId)
    }

    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      result = result.filter(u => 
        u.name?.toLowerCase().includes(query) ||
        u.email?.toLowerCase().includes(query) ||
        u.role?.toLowerCase().includes(query)
      )
    }

    return result
  }, [users, userIsAdmin, userIsManager, currentUser, selectedBranchId, searchQuery])

  // Handle form changes
  const handleFormChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }))
  }

  // Handle permission toggle
  const handlePermissionToggle = (permission) => {
    setFormData(prev => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [permission]: !prev.permissions[permission]
      }
    }))
  }

  // Reset form
  const resetForm = () => {
    setFormData({
      name: '',
      email: '',
      password: '',
      role: userIsManager ? 'cashier' : 'cashier',
      branchId: userIsManager ? currentUser.branchId : '',
      permissions: getDefaultPermissions('cashier')
    })
    setShowPassword(false)
    setShowEditPassword(false)
  }

  // Open create modal
  const openCreateModal = () => {
    resetForm()
    if (userIsManager) {
      setFormData(prev => ({ ...prev, branchId: currentUser.branchId }))
    }
    setShowPassword(false)
    setShowCreateModal(true)
  }

  // Close create modal
  const closeCreateModal = () => {
    setShowCreateModal(false)
    setShowPassword(false)
    resetForm()
  }

  // Close edit modal
  const closeEditModal = () => {
    setShowEditModal(false)
    setShowEditPassword(false)
    resetForm()
  }

  // Open edit modal
  const openEditModal = (user) => {
    setSelectedUser(user)
    setFormData({
      name: user.name,
      email: user.email,
      password: '', // Don't show password
      role: user.role,
      branchId: user.branchId || '',
      permissions: user.permissions || getDefaultPermissions(user.role)
    })
    setShowEditPassword(false)
    setShowEditModal(true)
  }

  // Create user
  const handleCreateUser = async () => {
    setError(null)
    
    if (!formData.name || !formData.email || !formData.password) {
      setError('Please fill in all required fields')
      return
    }

    if (!formData.branchId) {
      setError('Please select a branch')
      return
    }

    try {
      const result = await registerUser(
        formData.name,
        formData.email,
        formData.password,
        formData.role,
        adminId,
        formData.branchId,
        formData.role === 'cashier' ? formData.permissions : null
      )

      if (result.success) {
        // Optimistically add new user to local state for instant feedback
        const newUserObj = {
          id: result.user.id,
          email: formData.email,
          name: formData.name,
          role: formData.role,
          branchId: formData.branchId,
          permissions: formData.role === 'cashier' ? formData.permissions : getDefaultPermissions(formData.role),
          isActive: true,
          createdBy: adminId,
          createdAt: new Date().toISOString()
        }
        setUsers(prev => [...prev, newUserObj])
        
        setSuccess('User created successfully')
        setShowCreateModal(false)
        resetForm()
        
        // Also refresh from server to get authoritative data (real-time will update too)
        setTimeout(() => loadUsers(), 100)
        setTimeout(() => setSuccess(null), 3000)
      } else {
        setError(result.error || 'Failed to create user')
      }
    } catch (err) {
      console.error('Error creating user:', err)
      setError('Failed to create user')
    }
  }

  // Update user
  const handleUpdateUser = async () => {
    setError(null)

    if (!formData.name || !formData.email) {
      setError('Please fill in all required fields')
      return
    }

    if (!formData.branchId) {
      setError('Please select a branch')
      return
    }

    try {
      const updateData = {
        name: formData.name,
        email: formData.email,
        role: formData.role,
        branchId: formData.branchId,
        permissions: formData.role === 'cashier' ? formData.permissions : null
      }

      // Only update password if provided
      if (formData.password) {
        updateData.password = await hashPassword(formData.password)
      }

      const result = await updateUser(selectedUser.id, updateData, adminId)

      if (result.success) {
        // Optimistically update user in local state for instant feedback
        setUsers(prev => prev.map(u => 
          u.id === selectedUser.id 
            ? {
                ...u,
                name: formData.name,
                email: formData.email,
                role: formData.role,
                branchId: formData.branchId,
                permissions: formData.role === 'cashier' ? formData.permissions : getDefaultPermissions(formData.role),
              }
            : u
        ))
        
        setSuccess('User updated successfully')
        setShowEditModal(false)
        setSelectedUser(null)
        resetForm()
        
        // Also refresh from server to get authoritative data (real-time will update too)
        setTimeout(() => loadUsers(), 100)
        setTimeout(() => setSuccess(null), 3000)
      } else {
        setError(result.error || 'Failed to update user')
      }
    } catch (err) {
      console.error('Error updating user:', err)
      setError('Failed to update user')
    }
  }

  // Delete user
  const handleDeleteUser = async () => {
    if (!userToDelete) return

    try {
      const result = await deleteUser(userToDelete.id, adminId)
      if (result.success) {
        // Optimistically remove user from local state for instant feedback
        setUsers(prev => prev.filter(u => u.id !== userToDelete.id))
        
        // Show detailed success message for admin deletion
        if (userToDelete.role === 'admin' && result.deletionStats) {
          const stats = result.deletionStats
          const statsMessage = `Admin deleted! Removed: ${stats.users} users, ${stats.branches} branches, ${stats.inventory} inventory items, ${stats.transactions} transactions, and more.`
          setSuccess(statsMessage)
        } else if (result.warning) {
          setSuccess(result.message + ' ⚠️ ' + result.warning)
        } else {
          setSuccess(result.message || 'User deleted successfully')
        }
        
        // Also refresh from server to get authoritative data (real-time will update too)
        setTimeout(() => loadUsers(), 100)
        setTimeout(() => setSuccess(null), 5000) // Longer timeout for detailed messages
      } else {
        setError(result.error || 'Failed to delete user')
      }
    } catch (err) {
      console.error('Error deleting user:', err)
      setError('Failed to delete user')
    } finally {
      setUserToDelete(null)
    }
  }

  // Available branches for selection
  const availableBranches = useMemo(() => {
    if (userIsManager) {
      return branches.filter(b => b.id === currentUser.branchId)
    }
    return branches.filter(b => b.isActive !== false)
  }, [branches, userIsManager, currentUser])

  // Roles available for creation
  const availableRoles = userIsManager 
    ? [{ value: 'cashier', label: 'Cashier' }]
    : [
        { value: 'manager', label: 'Manager' },
        { value: 'cashier', label: 'Cashier' }
      ]

  const permissionLabels = {
    can_create_purchase_orders: 'Create Purchase Orders',
    can_receive_goods: 'Receive Goods (GRN)',
    can_view_expenses: 'View Expenses',
    can_view_suppliers: 'View Suppliers',
    can_export_reports: 'Export Reports as CSV'
  }

  // Group users by branch for organized display
  const usersGroupedByBranch = useMemo(() => {
    const grouped = {}
    
    // Get all branches that have users or are active
    const relevantBranches = userIsManager 
      ? branches.filter(b => b.id === currentUser.branchId)
      : branches.filter(b => b.isActive !== false)
    
    relevantBranches.forEach(branch => {
      const branchUsers = filteredUsers.filter(u => u.branchId === branch.id)
      const manager = branchUsers.find(u => u.role === 'manager')
      const cashiers = branchUsers.filter(u => u.role === 'cashier')
      
      // Only include branches with users (or all branches if no search)
      if (branchUsers.length > 0 || !searchQuery) {
        grouped[branch.id] = {
          branch,
          manager,
          cashiers,
          totalStaff: branchUsers.length
        }
      }
    })
    
    return grouped
  }, [filteredUsers, branches, userIsManager, currentUser, searchQuery])

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar
        title={userIsManager ? 'Cashier Management' : 'User Management'}
        subtitle={userIsManager ? 'Manage cashiers in your branch' : 'Manage all users across branches'}
        actions={[
          <button
            key="refresh"
            onClick={loadUsers}
            className="group relative px-5 py-3.5 bg-linear-to-b from-white/90 to-white/70 dark:from-slate-800/90 dark:to-slate-800/70 backdrop-blur-md border border-slate-200/50 dark:border-slate-700/50 rounded-xl font-semibold text-slate-700 dark:text-slate-200 shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-[1.03] hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-2.5">
              <RefreshCw className="w-5 h-5" />
              <div className="text-left">
                <div className="text-sm font-bold leading-tight">Refresh</div>
                <div className="text-xs opacity-70 font-normal">Reload users</div>
              </div>
            </div>
            <div className="absolute inset-0 rounded-xl bg-linear-to-r from-blue-500/0 via-blue-500/5 to-blue-500/0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
          </button>,
          <button
            key="add"
            onClick={openCreateModal}
            className="group relative px-5 py-3.5 bg-linear-to-b from-[#8B6F47] to-[#6B5D52] border border-[#D4AF37]/50 rounded-xl font-semibold text-white shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-[1.03] hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-2.5">
              <UserPlus className="w-5 h-5 text-white" />
              <div className="text-left">
                <div className="text-sm font-bold leading-tight">Add {userIsManager ? 'Cashier' : 'User'}</div>
                <div className="text-xs opacity-90 font-normal">Create new user</div>
              </div>
            </div>
            <div className="absolute inset-0 rounded-xl bg-linear-to-r from-white/0 via-white/10 to-white/0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
          </button>
        ]}
      />

      <div className="p-6 flex-1 overflow-auto space-y-6">
        {/* Alerts */}
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {success && (
          <Alert className="border-[#D4AF37] bg-[#F5E6D3] dark:bg-[#8B6F47]/20">
            <AlertDescription className="text-[#2C1810] dark:text-[#D4AF37]">{success}</AlertDescription>
          </Alert>
        )}

        {/* Search Bar */}
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search users by name, email or role..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>

        {/* Users Grouped by Branch */}
        {Object.keys(usersGroupedByBranch).length === 0 ? (
          <Card className="border-0 shadow-md">
            <CardContent className="p-12">
              <div className="flex flex-col items-center justify-center text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-[#F5E6D3] dark:bg-[#8B6F47]/20 flex items-center justify-center">
                  <Users className="h-8 w-8 text-[#D4AF37]" />
                </div>
                <div>
                  <p className="font-medium text-muted-foreground">No users found</p>
                  <p className="text-sm text-muted-foreground/70">
                    {searchQuery 
                      ? 'Try adjusting your search terms' 
                      : 'Create branches first, then add staff'}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {Object.values(usersGroupedByBranch).map(({ branch, manager, cashiers, totalStaff }) => (
              <Card key={branch.id} className="border-0 shadow-md overflow-hidden">
                {/* Branch Header */}
                <div className="bg-linear-to-r from-[#8B6F47] to-[#6B5D52] px-6 py-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="bg-white/10 p-2 rounded-lg">
                        <Building2 className="h-5 w-5 text-[#D4AF37]" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-white">{branch.name}</h3>
                        <p className="text-sm text-white">
                          {totalStaff} staff member{totalStaff !== 1 ? 's' : ''}
                        </p>
                      </div>
                    </div>
                    <Badge className="bg-[#D4AF37]/20 text-[#D4AF37] border-[#D4AF37]/30">
                      {branch.is_active !== false ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                </div>

                <CardContent className="p-0">
                  {/* Branch Manager Section */}
                  <div className="border-b border-border/50">
                    <div className="px-6 py-3 bg-muted/30">
                      <div className="flex items-center gap-2">
                        <Shield className="h-4 w-4 text-amber-600" />
                        <span className="font-semibold text-sm text-amber-700 dark:text-amber-500">Branch Manager</span>
                      </div>
                    </div>
                    {manager ? (
                      <div className="px-6 py-3 flex items-center justify-between hover:bg-muted/20 transition-colors">
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                              {manager.name?.charAt(0)?.toUpperCase() || 'M'}
                            </span>
                          </div>
                          <div>
                            <p className="font-medium">{manager.name}</p>
                            <p className="text-sm text-muted-foreground">{manager.email}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge className="bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border-0">
                            Full Access
                          </Badge>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEditModal(manager)}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setUserToDelete(manager)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="px-6 py-4 text-center">
                        <p className="text-sm text-muted-foreground italic">No manager assigned</p>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="mt-2"
                          onClick={() => {
                            setFormData(prev => ({ ...prev, branchId: branch.id, role: 'manager' }))
                            setShowCreateModal(true)
                          }}
                        >
                          <UserPlus className="h-3 w-3 mr-1" />
                          Assign Manager
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Cashiers Section */}
                  <div>
                    <div className="px-6 py-3 bg-muted/30">
                      <div className="flex items-center gap-2">
                        <UserCheck className="h-4 w-4 text-emerald-600" />
                        <span className="font-semibold text-sm text-emerald-700 dark:text-emerald-500">
                          Cashiers ({cashiers.length})
                        </span>
                      </div>
                    </div>
                    {cashiers.length > 0 ? (
                      <div className="divide-y divide-border/50">
                        {cashiers.map((cashier) => (
                          <div 
                            key={cashier.id} 
                            className="px-6 py-3 flex items-center justify-between hover:bg-muted/20 transition-colors"
                          >
                            <div className="flex items-center gap-4">
                              <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                  {cashier.name?.charAt(0)?.toUpperCase() || 'C'}
                                </span>
                              </div>
                              <div>
                                <p className="font-medium">{cashier.name}</p>
                                <p className="text-sm text-muted-foreground">{cashier.email}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {cashier.permissions && (
                                <div className="flex gap-1 mr-2">
                                  {cashier.permissions.can_create_purchase_orders && (
                                    <Badge variant="outline" className="text-xs">PO</Badge>
                                  )}
                                  {cashier.permissions.can_receive_goods && (
                                    <Badge variant="outline" className="text-xs">GRN</Badge>
                                  )}
                                  {cashier.permissions.can_export_reports && (
                                    <Badge variant="outline" className="text-xs">Export</Badge>
                                  )}
                                </div>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => openEditModal(cashier)}
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="text-destructive hover:text-destructive"
                                onClick={() => setUserToDelete(cashier)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="px-6 py-4 text-center">
                        <p className="text-sm text-muted-foreground italic">No cashiers assigned</p>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="mt-2"
                          onClick={() => {
                            setFormData(prev => ({ ...prev, branchId: branch.id, role: 'cashier' }))
                            setShowCreateModal(true)
                          }}
                        >
                          <UserPlus className="h-3 w-3 mr-1" />
                          Add Cashier
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Create User Modal */}
      <Dialog open={showCreateModal} onOpenChange={setShowCreateModal}>
        <DialogContent className="max-w-md max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Add New {userIsManager ? 'Cashier' : 'User'}</DialogTitle>
            <DialogDescription>
              Create a new user account and assign them to a branch
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 overflow-y-auto pr-2 flex-1">
            <div className="space-y-2">
              <Label htmlFor="name">Name *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => handleFormChange('name', e.target.value)}
                placeholder="Enter full name"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="email">Email *</Label>
              <Input
                id="email"
                type="email"
                value={formData.email}
                onChange={(e) => handleFormChange('email', e.target.value)}
                placeholder="Enter email address"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Password *</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={formData.password}
                  onChange={(e) => handleFormChange('password', e.target.value)}
                  placeholder="Enter password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors z-10"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {!userIsManager && (
              <div className="space-y-2">
                <Label htmlFor="role">Role *</Label>
                <Select
                  value={formData.role}
                  onValueChange={(value) => {
                    handleFormChange('role', value)
                    handleFormChange('permissions', getDefaultPermissions(value))
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableRoles.map(role => (
                      <SelectItem key={role.value} value={role.value}>
                        {role.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="branch">Branch *</Label>
              <Select
                value={formData.branchId}
                onValueChange={(value) => handleFormChange('branchId', value)}
                disabled={userIsManager}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {availableBranches.map(branch => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {formData.role === 'cashier' && (
              <div className="space-y-2">
                <Label>Cashier Permissions</Label>
                <div className="space-y-2 border rounded-lg p-3">
                  {Object.entries(permissionLabels).map(([key, label]) => (
                    <div key={key} className="flex items-center space-x-2">
                      <Checkbox
                        id={key}
                        checked={formData.permissions[key]}
                        onCheckedChange={() => handlePermissionToggle(key)}
                      />
                      <Label htmlFor={key} className="text-sm font-normal cursor-pointer">
                        {label}
                      </Label>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeCreateModal}>
              Cancel
            </Button>
            <Button onClick={handleCreateUser}>
              Create User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit User Modal */}
      <Dialog open={showEditModal} onOpenChange={setShowEditModal}>
        <DialogContent className="max-w-md max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription>
              Update user information and permissions
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 overflow-y-auto pr-2 flex-1">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Name *</Label>
              <Input
                id="edit-name"
                value={formData.name}
                onChange={(e) => handleFormChange('name', e.target.value)}
                placeholder="Enter full name"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-email">Email *</Label>
              <Input
                id="edit-email"
                type="email"
                value={formData.email}
                onChange={(e) => handleFormChange('email', e.target.value)}
                placeholder="Enter email address"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-password">New Password (leave blank to keep current)</Label>
              <div className="relative">
                <Input
                  id="edit-password"
                  type={showEditPassword ? "text" : "password"}
                  value={formData.password}
                  onChange={(e) => handleFormChange('password', e.target.value)}
                  placeholder="Enter new password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowEditPassword(!showEditPassword)}
                  tabIndex={-1}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors z-10"
                >
                  {showEditPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {!userIsManager && (
              <div className="space-y-2">
                <Label htmlFor="edit-role">Role *</Label>
                <Select
                  value={formData.role}
                  onValueChange={(value) => {
                    handleFormChange('role', value)
                    handleFormChange('permissions', getDefaultPermissions(value))
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableRoles.map(role => (
                      <SelectItem key={role.value} value={role.value}>
                        {role.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="edit-branch">Branch *</Label>
              <Select
                value={formData.branchId}
                onValueChange={(value) => handleFormChange('branchId', value)}
                disabled={userIsManager}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {availableBranches.map(branch => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {formData.role === 'cashier' && (
              <div className="space-y-2">
                <Label>Cashier Permissions</Label>
                <div className="space-y-2 border rounded-lg p-3">
                  {Object.entries(permissionLabels).map(([key, label]) => (
                    <div key={key} className="flex items-center space-x-2">
                      <Checkbox
                        id={`edit-${key}`}
                        checked={formData.permissions[key]}
                        onCheckedChange={() => handlePermissionToggle(key)}
                      />
                      <Label htmlFor={`edit-${key}`} className="text-sm font-normal cursor-pointer">
                        {label}
                      </Label>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeEditModal}>
              Cancel
            </Button>
            <Button onClick={handleUpdateUser}>
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!userToDelete} onOpenChange={(open) => !open && setUserToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {userToDelete?.role === 'admin' ? '⚠️ Delete Admin & ALL Data' : 'Delete User'}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              {userToDelete?.role === 'admin' ? (
                <>
                  <p className="font-bold text-destructive">
                    WARNING: You are about to permanently delete admin <strong>{userToDelete?.name}</strong> and ALL associated data!
                  </p>
                  <p className="text-sm">
                    This will irreversibly delete:
                  </p>
                  <ul className="text-sm list-disc list-inside space-y-1 ml-2">
                    <li>All branches created by this admin</li>
                    <li>All managers and cashiers under this admin</li>
                    <li>All inventory items</li>
                    <li>All transactions and sales history</li>
                    <li>All purchase orders and GRNs</li>
                    <li>All suppliers, customers, and expenses</li>
                    <li>All settings and configurations</li>
                  </ul>
                  <p className="font-semibold text-destructive mt-2">
                    This action CANNOT be undone!
                  </p>
                </>
              ) : (
                <p>
                  Are you sure you want to delete <strong>{userToDelete?.name}</strong>? This action cannot be undone.
                </p>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteUser} 
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {userToDelete?.role === 'admin' ? 'Yes, Delete Everything' : 'Delete User'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
