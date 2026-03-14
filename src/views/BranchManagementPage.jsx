/**
 * Branch Management Page
 * Admin-only page for creating and managing branches
 */

import React, { useState, useEffect } from 'react'
import {
  Building2,
  Plus,
  Edit2,
  Trash2,
  Users,
  Package,
  MapPin,
  Phone,
  Mail,
  CheckCircle,
  XCircle,
  Search,
  RefreshCw,
  Save,
  Store,
  Globe,
} from 'lucide-react'
import { useBranchContext } from '../contexts/BranchContext'
import { supabase, isOnline, isSupabaseConfigured } from '../lib/supabaseClient'
import { toast } from 'sonner'
import { BUSINESS_INFO } from '../lib/settings'
import TopBar from '../components/TopBar'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Label } from '../../components/ui/label'
import { Textarea } from '../../components/ui/textarea'
import { BranchLimitWarning } from '../components/SubscriptionBadge'
import { loadSession } from '../utils/session'

/**
 * Branch Form Modal
 */
const BranchFormModal = ({ branch, isOpen, onClose, onSave }) => {
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
  })
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})
  
  const isEditing = !!branch?.id
  
  useEffect(() => {
    if (branch) {
      setFormData({
        name: branch.name || '',
        phone: branch.phone || '',
      })
    } else {
      setFormData({
        name: '',
        phone: '',
      })
    }
    setErrors({})
  }, [branch, isOpen])
  
  const validateForm = () => {
    const newErrors = {}
    
    if (!formData.name.trim()) {
      newErrors.name = 'Branch name is required'
    }
    
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }
  
  const handleSubmit = async (e) => {
    e.preventDefault()
    
    if (!validateForm()) return
    
    setSaving(true)
    try {
      await onSave(formData)
      toast.success(isEditing ? 'Branch updated!' : 'Branch created!')
      onClose()
    } catch (error) {
      toast.error(error.message || 'Failed to save branch')
    } finally {
      setSaving(false)
    }
  }
  
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="w-5 h-5" />
            {isEditing ? 'Edit Branch' : 'Create New Branch'}
          </DialogTitle>
          <DialogDescription>
            {isEditing ? 'Update branch information' : 'Add a new business location to your system'}
          </DialogDescription>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Branch Name *</Label>
            <Input
              id="name"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g., Main Branch"
              className={errors.name ? 'border-red-500' : ''}
            />
            {errors.name && <p className="text-sm text-red-500">{errors.name}</p>}
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="phone" className="flex items-center gap-1">
              <Phone className="w-4 h-4" />
              Phone (Optional)
            </Label>
            <Input
              id="phone"
              type="tel"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              placeholder="+254 7XX XXX XXX"
            />
          </div>
          
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button 
              type="submit" 
              disabled={saving}
              className="bg-linear-to-r from-[#8B6F47] to-[#6B5D52] hover:from-[#9B7F57] hover:to-[#7B6D62] text-white"
            >
              {saving ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 mr-2" />
                  {isEditing ? 'Update Branch' : 'Create Branch'}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Branch Card Component
 */
const BranchCard = ({ branch, stats, onEdit, onDelete }) => {
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [deleting, setDeleting] = useState(false)
  
  const handleDelete = async () => {
    setDeleting(true)
    try {
      await onDelete(branch.id)
      toast.success('Branch deleted')
      setShowDeleteDialog(false)
    } catch (error) {
      toast.error(error.message || 'Failed to delete branch')
    } finally {
      setDeleting(false)
    }
  }
  
  return (
    <div className="branch-card">
      <div className="branch-header">
        <div className="branch-info">
          <h3>{branch.name}</h3>
        </div>
        <div className={`branch-status ${branch.is_active ? 'active' : 'inactive'}`}>
          {branch.is_active ? (
            <>
              <CheckCircle size={14} />
              Active
            </>
          ) : (
            <>
              <XCircle size={14} />
              Inactive
            </>
          )}
        </div>
      </div>
      
      {branch.address && (
        <div className="branch-address">
          <MapPin size={14} />
          <span>{branch.address}</span>
        </div>
      )}
      
      <div className="branch-stats">
        <div className="stat">
          <Users size={16} />
          <span>{stats?.users || 0}</span>
          <label>Users</label>
        </div>
        <div className="stat">
          <Package size={16} />
          <span>{stats?.products || 0}</span>
          <label>Products</label>
        </div>
        <div className="stat">
          <span>{BUSINESS_INFO.currency} {(stats?.sales || 0).toLocaleString()}</span>
          <label>Sales</label>
        </div>
      </div>
      
      <div className="branch-contact">
        {branch.phone && (
          <span>
            <Phone size={12} />
            {branch.phone}
          </span>
        )}
        {branch.email && (
          <span>
            <Mail size={12} />
            {branch.email}
          </span>
        )}
      </div>
      
      <div className="branch-actions">
        <button className="btn-icon" onClick={() => onEdit(branch)} title="Edit branch">
          <Edit2 size={16} />
        </button>
        <button
          className="btn-icon danger"
          onClick={() => setShowDeleteDialog(true)}
          disabled={deleting}
          title="Delete branch"
        >
          {deleting ? <RefreshCw size={16} className="spin" /> : <Trash2 size={16} />}
        </button>
      </div>
      
      {/* Delete Confirmation Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Branch</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{branch.name}</strong>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDelete} 
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? 'Deleting...' : 'Delete Branch'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/**
 * Main Branch Management Page
 */
const BranchManagementPage = () => {
  const {
    branches,
    loading,
    error,
    isAdmin,
    adminId,
    createBranch,
    updateBranch,
    deleteBranch,
    loadBranches,
  } = useBranchContext()
  
  const [showModal, setShowModal] = useState(false)
  const [editingBranch, setEditingBranch] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [branchStats, setBranchStats] = useState({})
  
  // Get current user for subscription checks
  const session = loadSession()
  const currentUser = session?.user
  
  // Redirect if not admin
  if (!isAdmin) {
    return (
      <div className="access-denied">
        <XCircle size={48} />
        <h2>Access Denied</h2>
        <p>Only administrators can access branch management.</p>
      </div>
    )
  }
  
  // Load branch statistics
  useEffect(() => {
    const loadBranchStats = async () => {
      if (!isOnline() || !isSupabaseConfigured() || branches.length === 0) return
      
      try {
        // Get user counts per branch
        const { data: users } = await supabase
          .from('users')
          .select('branch_id')
          .not('branch_id', 'is', null)
        
        // Get transaction totals per branch
        const { data: transactions } = await supabase
          .from('transactions')
          .select('branch_id, total_amount')
          .not('branch_id', 'is', null)
        
        // Get product counts per branch
        const { data: products } = await supabase
          .from('inventory')
          .select('branch_id')
          .not('branch_id', 'is', null)
          .is('deleted_at', null)
        
        // Calculate stats per branch
        const stats = {}
        branches.forEach((branch) => {
          const branchUsers = users?.filter((u) => u.branch_id === branch.id) || []
          const branchTransactions = transactions?.filter((t) => t.branch_id === branch.id) || []
          const branchProducts = products?.filter((p) => p.branch_id === branch.id) || []
          
          stats[branch.id] = {
            users: branchUsers.length,
            sales: branchTransactions.reduce((sum, t) => sum + (t.total_amount || 0), 0),
            products: branchProducts.length,
          }
        })
        
        setBranchStats(stats)
      } catch (err) {
        console.error('Error loading branch stats:', err)
      }
    }
    
    loadBranchStats()
  }, [branches])
  
  // Filter branches by search
  const filteredBranches = branches.filter((branch) => {
    if (!searchQuery) return true
    const query = searchQuery.toLowerCase()
    return (
      branch.name?.toLowerCase().includes(query) ||
      branch.code?.toLowerCase().includes(query) ||
      branch.address?.toLowerCase().includes(query)
    )
  })
  
  const handleCreateBranch = async (data) => {
    await createBranch(data)
  }
  
  const handleUpdateBranch = async (data) => {
    await updateBranch(editingBranch.id, data)
  }
  
  const handleEdit = (branch) => {
    setEditingBranch(branch)
    setShowModal(true)
  }
  
  const handleCloseModal = () => {
    setShowModal(false)
    setEditingBranch(null)
  }
  
  return (
    <div className="branch-management-page">
      {/* TopBar Header */}
      <TopBar
        title="Branch Management"
        subtitle="Manage all your business locations from one place"
        actions={[
          <button
            key="refresh"
            onClick={loadBranches}
            disabled={loading}
            className="group relative px-5 py-3.5 bg-linear-to-b from-white/90 to-white/70 dark:from-slate-800/90 dark:to-slate-800/70 backdrop-blur-md border border-slate-200/50 dark:border-slate-700/50 rounded-xl font-semibold text-slate-700 dark:text-slate-200 shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-[1.03] hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-2.5">
              <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
              <div className="text-left">
                <div className="text-sm font-bold leading-tight">Refresh</div>
                <div className="text-xs opacity-70 font-normal">Reload data</div>
              </div>
            </div>
          </button>,
          <button
            key="add"
            onClick={() => setShowModal(true)}
            className="group relative px-5 py-3.5 bg-linear-to-b from-[#2C1810] to-[#1a0f0a] border border-[#D4AF37]/50 rounded-xl font-semibold text-white shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-[1.03] hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-2.5">
              <Plus className="w-5 h-5 text-white" />
              <div className="text-left">
                <div className="text-sm font-bold leading-tight">Add Branch</div>
                <div className="text-xs opacity-90 font-normal">Create new location</div>
              </div>
            </div>
          </button>
        ]}
      />

      <div className="page-content">
      
      {error && (
        <div className="error-banner">
          <XCircle size={18} />
          {error}
        </div>
      )}
      
      {/* Branch Limit Warning */}
      {currentUser && (
        <div className="mb-6">
          <BranchLimitWarning 
            user={currentUser} 
            currentBranchCount={branches.length}
            onUpgrade={() => {
              toast.info('Contact support to upgrade to Premium')
            }}
          />
        </div>
      )}
      
      {/* Search Bar */}
      <div className="relative max-w-md mb-6">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search branches..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10"
        />
      </div>
      
      {loading ? (
        <div className="loading-state">
          <div className="loading-spinner">
            <RefreshCw size={32} className="spin" />
          </div>
          <p>Loading branches...</p>
        </div>
      ) : filteredBranches.length === 0 ? (
        <div className="empty-state">
          <div className="empty-illustration">
            <div className="empty-icon-ring">
              <div className="empty-icon-inner">
                <Store size={48} />
              </div>
            </div>
          </div>
          <h3>{searchQuery ? 'No branches found' : 'Get Started with Branches'}</h3>
          <p>
            {searchQuery
              ? 'Try a different search term or clear the filter'
              : 'Create your first branch to start managing multiple locations'}
          </p>
          {!searchQuery && (
            <button className="btn-primary" onClick={() => setShowModal(true)}>
              <Plus size={18} />
              Create First Branch
            </button>
          )}
        </div>
      ) : (
        <div className="branches-grid">
          {filteredBranches.map((branch) => (
            <BranchCard
              key={branch.id}
              branch={branch}
              stats={branchStats[branch.id]}
              onEdit={handleEdit}
              onDelete={deleteBranch}
            />
          ))}
        </div>
      )}
      </div>
      
      <BranchFormModal
        branch={editingBranch}
        isOpen={showModal}
        onClose={handleCloseModal}
        onSave={editingBranch ? handleUpdateBranch : handleCreateBranch}
      />
      
      <style>{`
        .branch-management-page {
          display: flex;
          flex-direction: column;
          height: 100%;
          background: hsl(var(--background));
        }
        
        .page-content {
          padding: 24px;
          flex: 1;
          overflow: auto;
        }
        
        .page-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 24px;
          flex-wrap: wrap;
          gap: 16px;
        }
        
        .header-title {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        
        .header-title h1 {
          font-size: 24px;
          font-weight: 600;
          margin: 0;
          color: hsl(var(--foreground));
        }
        
        .header-actions {
          display: flex;
          gap: 8px;
        }
        
        .btn-primary {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 16px;
          background: linear-gradient(135deg, #2C1810 0%, #1a0f0a 100%);
          color: white;
          border: 1px solid rgba(212, 175, 55, 0.3);
          border-radius: 8px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        
        .btn-primary:hover {
          background: linear-gradient(135deg, #3D2318 0%, #2C1810 100%);
          box-shadow: 0 4px 12px rgba(212, 175, 55, 0.3);
        }
        
        .btn-primary:disabled {
          background: #6b5d52;
          cursor: not-allowed;
        }
        
        .btn-secondary {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 16px;
          background: hsl(var(--card));
          color: hsl(var(--foreground));
          border: 1px solid hsl(var(--border));
          border-radius: 8px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: background 0.2s;
        }
        
        .btn-secondary:hover {
          background: hsl(var(--muted));
        }
        
        .btn-refresh {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 40px;
          height: 40px;
          background: hsl(var(--card));
          border: 1px solid hsl(var(--border));
          border-radius: 8px;
          cursor: pointer;
          transition: background 0.2s;
        }
        
        .btn-refresh:hover {
          background: hsl(var(--muted));
        }
        
        .btn-refresh:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        
        .error-banner {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 12px 16px;
          background: hsl(var(--destructive) / 0.1);
          color: hsl(var(--destructive));
          border-radius: 8px;
          margin-bottom: 16px;
        }
        
        .branches-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
          gap: 20px;
        }
        
        .branch-card {
          background: hsl(var(--card));
          border: 1px solid hsl(var(--border));
          border-radius: 12px;
          padding: 20px;
          transition: box-shadow 0.2s;
        }
        
        .branch-card:hover {
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
        }
        
        .branch-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 12px;
        }
        
        .branch-info h3 {
          font-size: 18px;
          font-weight: 600;
          margin: 0 0 4px 0;
          color: hsl(var(--foreground));
        }
        
        .branch-code {
          display: inline-block;
          padding: 2px 8px;
          background: hsl(var(--muted));
          color: hsl(var(--muted-foreground));
          border-radius: 4px;
          font-size: 12px;
          font-family: monospace;
        }
        
        .branch-status {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 4px 10px;
          border-radius: 16px;
          font-size: 12px;
          font-weight: 500;
        }
        
        .branch-status.active {
          background: #F5E6D3;
          color: #8B6F47;
          border: 1px solid #D4AF37;
        }
        
        .branch-status.inactive {
          background: #fee2e2;
          color: #dc2626;
          border: 1px solid #ef4444;
        }
        
        @media (prefers-color-scheme: dark) {
          .branch-status.active {
            background: rgba(139, 111, 71, 0.2);
            color: #D4AF37;
            border: 1px solid #8B6F47;
          }
        }
        
        .branch-address {
          display: flex;
          align-items: flex-start;
          gap: 8px;
          color: hsl(var(--muted-foreground));
          font-size: 13px;
          margin-bottom: 16px;
        }
        
        .branch-stats {
          display: flex;
          gap: 16px;
          padding: 12px 0;
          border-top: 1px solid hsl(var(--border));
          border-bottom: 1px solid hsl(var(--border));
          margin-bottom: 12px;
        }
        
        .branch-stats .stat {
          display: flex;
          flex-direction: column;
          align-items: center;
          flex: 1;
        }
        
        .branch-stats .stat span {
          font-size: 16px;
          font-weight: 600;
          color: hsl(var(--foreground));
          margin: 4px 0;
        }
        
        .branch-stats .stat label {
          font-size: 11px;
          color: hsl(var(--muted-foreground));
          text-transform: uppercase;
        }
        
        .branch-contact {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 16px;
        }
        
        .branch-contact span {
          display: flex;
          align-items: center;
          gap: 4px;
          font-size: 12px;
          color: hsl(var(--muted-foreground));
        }
        
        .branch-actions {
          display: flex;
          justify-content: flex-end;
          gap: 8px;
        }
        
        .btn-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 36px;
          height: 36px;
          background: hsl(var(--muted));
          border: none;
          border-radius: 6px;
          cursor: pointer;
          color: hsl(var(--foreground));
          transition: background 0.2s;
        }
        
        .btn-icon:hover {
          background: hsl(var(--muted) / 0.8);
        }
        
        .btn-icon.danger:hover {
          background: hsl(var(--destructive) / 0.1);
          color: hsl(var(--destructive));
        }
        
        .btn-icon:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        
        /* States */
        .loading-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 80px 20px;
          text-align: center;
        }
        
        .loading-spinner {
          width: 64px;
          height: 64px;
          background: linear-gradient(135deg, #8B6F47 0%, #6B5D52 100%);
          border-radius: 16px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #D4AF37;
        }
        
        .loading-state p {
          margin: 16px 0 0;
          font-size: 14px;
          color: hsl(var(--muted-foreground));
        }
        
        .empty-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 80px 20px;
          text-align: center;
          background: hsl(var(--card));
          border-radius: 16px;
          border: 2px dashed hsl(var(--border));
        }
        
        .empty-illustration {
          margin-bottom: 24px;
        }
        
        .empty-icon-ring {
          width: 120px;
          height: 120px;
          border-radius: 50%;
          background: linear-gradient(135deg, rgba(139, 111, 71, 0.2) 0%, rgba(107, 93, 82, 0.2) 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          animation: pulse-ring 2s ease-out infinite;
        }
        
        .empty-icon-inner {
          width: 80px;
          height: 80px;
          border-radius: 50%;
          background: linear-gradient(135deg, #8B6F47 0%, #6B5D52 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #D4AF37;
        }
        
        @keyframes pulse-ring {
          0% { transform: scale(0.95); opacity: 1; }
          50% { transform: scale(1); opacity: 0.8; }
          100% { transform: scale(0.95); opacity: 1; }
        }
        
        .empty-state h3 {
          margin: 0 0 8px;
          font-size: 20px;
          font-weight: 600;
          color: hsl(var(--foreground));
        }
        
        .empty-state p {
          margin: 0 0 24px;
          font-size: 14px;
          color: hsl(var(--muted-foreground));
          max-width: 300px;
        }
        
        .empty-state .btn-primary {
          background: linear-gradient(135deg, #8B6F47 0%, #6B5D52 100%);
          padding: 12px 24px;
          font-size: 15px;
          box-shadow: 0 4px 14px rgba(139, 111, 71, 0.4);
        }
        
        .empty-state .btn-primary:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(139, 111, 71, 0.5);
        }
        
        .access-denied {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 80px 20px;
          text-align: center;
        }
        
        .access-denied h2 {
          color: hsl(var(--destructive));
          margin: 16px 0 8px;
        }
        
        .spin {
          animation: spin 1s linear infinite;
        }
        
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        
        @media (max-width: 640px) {
          .branches-grid {
            grid-template-columns: 1fr;
          }
          
          .form-row {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  )
}

export default BranchManagementPage
