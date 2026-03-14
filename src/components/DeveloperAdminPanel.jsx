import React, { useState, useEffect } from 'react';
import { 
  X, Search, User, Check, Loader2, TrendingUp, Users, Crown, 
  Building2, Phone, MapPin, Calendar, Activity, DollarSign, BarChart3,
  Package, Zap, Sparkles, UserCheck, Clock, LogIn, Store, Grid3x3, List,
  ChevronLeft, ChevronRight, Filter, Eye, Trash2, Upload
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { isSuperAdmin, getUserFeatures } from '../utils/subscriptionUtils';
import SubscriptionManager from './SubscriptionManager';
import { BUSINESS_INFO } from '../lib/settings';
import { addChangeListener } from '../lib/realtimeSync';
import { deleteUser } from '../utils/auth';
import { promptAndMigrate } from '../utils/migrationUtils';

/**
 * Developer Admin Panel - Secret panel for managing subscriptions
 * Triggered by Ctrl+Shift+D keyboard shortcut
 */
export default function DeveloperAdminPanel({ isOpen, onClose, currentUser }) {
  const [adminUsers, setAdminUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showViewModal, setShowViewModal] = useState(false);
  const [viewUser, setViewUser] = useState(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [userToDelete, setUserToDelete] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [activeTab, setActiveTab] = useState('users'); // 'users' or 'analytics'
  const [viewMode, setViewMode] = useState('table'); // 'table' or 'cards'
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [tierFilter, setTierFilter] = useState('all'); // 'all', 'premium', 'standard'
  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'active', 'inactive'
  const [analytics, setAnalytics] = useState({
    totalUsers: 0,
    premiumUsers: 0,
    standardUsers: 0,
    realtimeEnabled: 0,
    unlimitedBranches: 0,
    recentSignups: [],
    activeUsers: 0,
    totalRevenue: 0
  });

  // Verify super admin access
  const canAccess = isSuperAdmin(currentUser);

  // Debug logging
  useEffect(() => {
    if (isOpen) {
      console.log('🔧 DeveloperAdminPanel opened', {
        currentUser: currentUser?.email,
        isSuperAdmin: currentUser?.is_super_admin,
        canAccess,
        userObject: currentUser
      });
    }
  }, [isOpen, currentUser, canAccess]);

  useEffect(() => {
    if (isOpen && canAccess) {
      loadAdminUsers();
      
      // Set up real-time listener for user changes
      const unsubscribeUsers = addChangeListener('users', () => {
        console.log('🔧 DeveloperAdminPanel: User update from Supabase')
        loadAdminUsers()
      })
      
      // Refresh every 30 seconds for live activity status
      const interval = setInterval(() => {
        loadAdminUsers()
      }, 30000)
      
      return () => {
        unsubscribeUsers()
        clearInterval(interval)
      }
    }
  }, [isOpen, canAccess]);

  const loadAdminUsers = async () => {
    setLoading(true);
    try {
      // Get all admin users (business owners) with complete subscription and activity data
      const { data, error } = await supabase
        .from('users')
        .select('id, email, name, phone, role, admin_id, is_super_admin, subscription_tier, max_branches, has_realtime_access, has_unlimited_branches, realtime_enabled_at, subscription_notes, last_login_at, is_active, created_at')
        .eq('role', 'admin')
        .order('created_at', { ascending: false });
      
      if (error) {
        console.error('❌ Supabase query error:', error);
        throw error;
      }
      
      setAdminUsers(data || []);
      
      // Calculate analytics
      const total = data?.length || 0;
      const premium = data?.filter(u => u.subscription_tier === 'premium').length || 0;
      const standard = data?.filter(u => u.subscription_tier === 'standard').length || 0;
      const realtime = data?.filter(u => u.has_realtime_access).length || 0;
      const unlimited = data?.filter(u => u.has_unlimited_branches).length || 0;
      const recent = data?.slice(0, 5) || [];
      
      // Calculate active users (logged in within last 24 hours)
      const now = new Date();
      const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000);
      const activeUsers = data?.filter(u => 
        u.is_active && u.last_login_at && new Date(u.last_login_at) > oneDayAgo
      ).length || 0;
      
      // Calculate total revenue potential (if we had pricing)
      // For now, just count subscriptions
      const totalRevenue = premium * 100 + standard * 50; // Example pricing
      
      setAnalytics({
        totalUsers: total,
        premiumUsers: premium,
        standardUsers: standard,
        realtimeEnabled: realtime,
        unlimitedBranches: unlimited,
        recentSignups: recent,
        activeUsers,
        totalRevenue
      });
    } catch (error) {
      console.error('Error loading admin users:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleEditUser = (user) => {
    setSelectedUser(user);
    setShowEditModal(true);
  };

  const handleViewUser = (user) => {
    setViewUser(user);
    setShowViewModal(true);
  };

  const handleDeleteUser = async () => {
    if (!userToDelete) return;

    setDeleteLoading(true);
    setDeleteError('');
    setDeleteSuccess('');

    try {
      console.log('🗑️ Deleting admin:', userToDelete.name, userToDelete.id);
      const result = await deleteUser(userToDelete.id, currentUser);

      if (result.error) {
        setDeleteError(result.error);
        console.error('❌ Delete failed:', result.error);
      } else {
        const isPremium = userToDelete.subscription_tier === 'premium' || userToDelete.has_realtime_access;
        
        // Build tier-specific success message
        let successMsg = `Admin "${userToDelete.name}" deleted successfully! `;
        
        if (result.deletionStats) {
          const stats = result.deletionStats;
          const totalRecords = stats.users + stats.branches + stats.inventory + 
                             stats.transactions + stats.purchase_orders + stats.suppliers +
                             stats.customers + stats.expenses;
          
          if (isPremium) {
            successMsg += `🗑️ PREMIUM TIER: Removed ${totalRecords} total records from Supabase database. `;
            successMsg += `Details: ${stats.users || 0} users, ${stats.branches || 0} branches, ${stats.inventory || 0} inventory items, ${stats.transactions || 0} transactions.`;
          } else {
            successMsg += `📱 STANDARD TIER: Removed ${stats.users || 0} user record(s) from Supabase. `;
            successMsg += `Note: Their local browser data is now orphaned (they can't login).`;
          }
        } else {
          if (!isPremium) {
            successMsg += `📱 STANDARD TIER: Login disabled. Local data remains in admin's browser.`;
          }
        }

        setDeleteSuccess(successMsg);
        console.log('✅ Delete successful:', result);

        // Close dialog and refresh list
        setTimeout(() => {
          setShowDeleteDialog(false);
          setUserToDelete(null);
          setDeleteSuccess('');
          loadAdminUsers(); // Refresh the list
        }, 6000); // Longer timeout for detailed message
      }
    } catch (err) {
      setDeleteError(`Failed to delete user: ${err.message}`);
      console.error('❌ Delete error:', err);
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleSaveSubscription = async () => {
    setShowEditModal(false);
    setSelectedUser(null);
    await loadAdminUsers(); // Refresh the list
  };

  const handleMigrateData = async () => {
    if (!currentUser?.id) {
      alert('Error: No user session found');
      return;
    }

    try {
      await promptAndMigrate(currentUser.id);
      // Refresh after migration
      await loadAdminUsers();
    } catch (error) {
      console.error('Migration error:', error);
      alert(`Migration failed: ${error.message}`);
    }
  };

  // Advanced filtering with tier and status
  const filteredUsers = adminUsers.filter(user => {
    // Search filter
    const matchesSearch = 
      user.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.admin_id?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.business_name?.toLowerCase().includes(searchTerm.toLowerCase());
    
    // Tier filter
    const matchesTier = tierFilter === 'all' || 
      (tierFilter === 'premium' && user.subscription_tier === 'premium') ||
      (tierFilter === 'standard' && user.subscription_tier !== 'premium');
    
    // Status filter
    const matchesStatus = statusFilter === 'all' ||
      (statusFilter === 'active' && user.is_active) ||
      (statusFilter === 'inactive' && !user.is_active);
    
    return matchesSearch && matchesTier && matchesStatus;
  });

  // Pagination
  const totalPages = Math.ceil(filteredUsers.length / pageSize);
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const paginatedUsers = filteredUsers.slice(startIndex, endIndex);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, tierFilter, statusFilter, pageSize]);

  if (!isOpen) return null;

  if (!canAccess) {
    console.warn('⚠️ DeveloperAdminPanel: Access denied - user is not super admin', {
      email: currentUser?.email,
      is_super_admin: currentUser?.is_super_admin
    });
    return null; // Silently hide if not super admin
  }

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 bg-black bg-opacity-70 z-50" onClick={onClose} />
      
      {/* Panel - Full Screen with Brown/Gold Theme */}
      <div className="fixed inset-0 bg-[#3d2817] text-white z-50 overflow-hidden flex flex-col">
        {/* Header - Brown/Gold Theme matching system */}
        <div className="bg-linear-to-r from-[#d4af37] to-[#f4c542] p-2 sm:p-3 border-b border-[#d4af37] shadow-lg">
          <div className="flex items-center justify-between">
            <div className="flex-1">
              <h2 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-[#3d2817]">
                <Crown className="text-[#8b4513]" size={20} />
                Super Admin Dashboard
              </h2>
              <p className="text-[#6b4423] text-xs mt-0.5 flex items-center gap-1">
                <User size={12} />
                System overview and business management
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-[#8b4513]/20 rounded-lg transition-all duration-200"
            >
              <X size={20} className="text-[#3d2817]" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex gap-1.5 mt-2 items-center justify-between">
            <div className="flex gap-1.5">
              <button
                onClick={() => setActiveTab('users')}
                className={`px-3 sm:px-4 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 flex items-center gap-1.5 ${
                  activeTab === 'users'
                    ? 'bg-[#5c3a21] text-white shadow-lg border border-[#d4af37]'
                    : 'bg-[#6b4423] text-white hover:bg-[#5c3a21]'
                }`}
              >
                <Users size={16} />
                <span className="hidden sm:inline">Business Owners</span>
                <span className="sm:hidden">Users</span>
              </button>
              <button
                onClick={() => setActiveTab('analytics')}
                className={`px-3 sm:px-4 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 flex items-center gap-1.5 ${
                  activeTab === 'analytics'
                    ? 'bg-[#5c3a21] text-white shadow-lg border border-[#d4af37]'
                    : 'bg-[#6b4423] text-white hover:bg-[#5c3a21]'
                }`}
              >
                <BarChart3 size={16} />
                <span className="hidden sm:inline">Analytics</span>
                <span className="sm:hidden">Stats</span>
              </button>
            </div>
            
            {/* Migration Tool */}
            <button
              onClick={handleMigrateData}
              className="px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 flex items-center gap-1.5 bg-blue-600 text-white hover:bg-blue-700 border border-blue-400"
              title="Migrate IndexedDB data to Supabase"
            >
              <Upload size={16} />
              <span className="hidden sm:inline">Migrate Data</span>
            </button>
          </div>
        </div>

        {activeTab === 'analytics' && (
          <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-black">
            <AnalyticsDashboardView analytics={analytics} adminUsers={adminUsers} />
          </div>
        )}

        {activeTab === 'users' && (
          <>
            {/* Search & Filters */}
            <div className="p-2 sm:p-3 bg-[#2C1810] border-b border-[#d4af37]/30 space-y-2">
              {/* Search Bar */}
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 transform -translate-y-1/2 text-[#d4af37]" size={16} />
                <input
                  type="text"
                  placeholder="Search by name, email, business..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-[#2d1810] text-white text-sm pl-9 pr-3 py-2 rounded-lg border border-[#d4af37]/50 focus:border-[#d4af37] focus:outline-none transition-all placeholder-[#d4af37]/50"
                />
              </div>

              {/* Filters Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Tier Filter */}
                  <select
                    value={tierFilter}
                    onChange={(e) => setTierFilter(e.target.value)}
                    className="px-2.5 py-1.5 bg-[#2d1810] text-white rounded-lg border border-[#d4af37]/50 focus:border-[#d4af37] focus:outline-none text-xs"
                  >
                    <option value="all">All Tiers</option>
                    <option value="premium">Premium Only</option>
                    <option value="standard">Standard Only</option>
                  </select>

                  {/* Status Filter */}
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-2.5 py-1.5 bg-[#2d1810] text-white rounded-lg border border-[#d4af37]/50 focus:border-[#d4af37] focus:outline-none text-xs"
                  >
                    <option value="all">All Status</option>
                    <option value="active">Active Only</option>
                    <option value="inactive">Inactive Only</option>
                  </select>

                  {/* Page Size */}
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="px-2.5 py-1.5 bg-[#2d1810] text-white rounded-lg border border-[#d4af37]/50 focus:border-[#d4af37] focus:outline-none text-xs"
                  >
                    <option value={10}>10 per page</option>
                    <option value={20}>20 per page</option>
                    <option value={50}>50 per page</option>
                    <option value={100}>100 per page</option>
                  </select>
                </div>

                {/* View Mode Toggle */}
                <div className="flex items-center gap-1 bg-[#2d1810] rounded-lg p-0.5 border border-[#d4af37]/50">
                  <button
                    onClick={() => setViewMode('table')}
                    className={`px-2 py-1.5 rounded-lg transition-all flex items-center gap-1.5 text-xs ${
                      viewMode === 'table'
                        ? 'bg-[#d4af37] text-[#3d2817] font-bold'
                        : 'text-[#d4af37] hover:bg-[#d4af37]/20'
                    }`}
                  >
                    <List size={14} />
                    <span className="hidden sm:inline">Table</span>
                  </button>
                  <button
                    onClick={() => setViewMode('cards')}
                    className={`px-2 py-1.5 rounded-lg transition-all flex items-center gap-1.5 text-xs ${
                      viewMode === 'cards'
                        ? 'bg-[#d4af37] text-[#3d2817] font-bold'
                        : 'text-[#d4af37] hover:bg-[#d4af37]/20'
                    }`}
                  >
                    <Grid3x3 size={14} />
                    <span className="hidden sm:inline">Cards</span>
                  </button>
                </div>
              </div>

              {/* Results Summary */}
              <div className="flex items-center justify-between text-xs text-[#d4af37]">
                <span>
                  Showing {startIndex + 1}-{Math.min(endIndex, filteredUsers.length)} of {filteredUsers.length} users
                </span>
                <span className="px-2 py-0.5 bg-[#d4af37]/20 rounded-lg font-medium">
                  {adminUsers.length} total
                </span>
              </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-black">
              {loading ? (
                <div className="flex items-center justify-center py-12">
                  <div className="text-center">
                    <Loader2 className="animate-spin mx-auto mb-4 text-[#d4af37]" size={48} />
                    <p className="text-[#d4af37]">Loading businesses...</p>
                  </div>
                </div>
              ) : viewMode === 'table' ? (
                <UserTable 
                  users={paginatedUsers} 
                  onEdit={handleEditUser} 
                  onView={handleViewUser}
                  onDelete={(user) => {
                    setUserToDelete(user);
                    setShowDeleteDialog(true);
                  }}
                />
              ) : (
                <div className="space-y-3">
                  {paginatedUsers.map((user) => {
                    const features = getUserFeatures(user);
                    return (
                      <CompactUserCard
                        key={user.id}
                        user={user}
                        features={features}
                        onEdit={() => handleEditUser(user)}
                        onView={() => handleViewUser(user)}
                        onDelete={() => {
                          setUserToDelete(user);
                          setShowDeleteDialog(true);
                        }}
                      />
                    );
                  })}

                  {paginatedUsers.length === 0 && (
                    <div className="text-center py-12 text-[#d4af37] bg-[#2d1810]/50 rounded-xl border-2 border-[#d4af37]/30 border-dashed">
                      <Building2 size={48} className="mx-auto mb-4 opacity-50" />
                      <p>No businesses found</p>
                    </div>
                  )}
                </div>
              )}

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="mt-6 flex items-center justify-center gap-2">
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-4 py-2 bg-[#2d1810] text-[#d4af37] rounded-lg border-2 border-[#d4af37]/50 hover:bg-[#d4af37] hover:text-[#3d2817] disabled:opacity-30 disabled:cursor-not-allowed transition-all font-bold"
                  >
                    <ChevronLeft size={20} />
                  </button>
                  
                  <span className="px-6 py-2 bg-[#d4af37] text-[#3d2817] rounded-lg font-bold">
                    Page {currentPage} of {totalPages}
                  </span>

                  <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="px-4 py-2 bg-[#2d1810] text-[#d4af37] rounded-lg border-2 border-[#d4af37]/50 hover:bg-[#d4af37] hover:text-[#3d2817] disabled:opacity-30 disabled:cursor-not-allowed transition-all font-bold"
                  >
                    <ChevronRight size={20} />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Edit Modal */}
      {showEditModal && selectedUser && (
        <SubscriptionManager
          user={selectedUser}
          onClose={() => setShowEditModal(false)}
          onSave={handleSaveSubscription}
          currentUser={currentUser}
        />
      )}

      {/* View Modal */}
      {showViewModal && viewUser && (
        <ViewUserDetailsModal
          user={viewUser}
          onClose={() => {
            setShowViewModal(false);
            setViewUser(null);
          }}
          onEdit={() => {
            setShowViewModal(false);
            handleEditUser(viewUser);
          }}
        />
      )}

      {/* Delete Confirmation Dialog */}
      {showDeleteDialog && userToDelete && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="bg-[#2d1810] border-2 border-[#d4af37] rounded-lg p-6 max-w-md w-full">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-red-600 flex items-center justify-center">
                <Trash2 size={24} className="text-white" />
              </div>
              <div className="flex-1">
                <h3 className="text-xl font-bold text-[#d4af37]">
                  Delete Admin & ALL Data?
                </h3>
                <div className="flex items-center gap-2 mt-1">
                  <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                    userToDelete.subscription_tier === 'premium'
                      ? 'bg-[#d4af37] text-[#3d2817]'
                      : 'bg-[#5c3a21] text-[#d4af37]'
                  }`}>
                    {userToDelete.subscription_tier?.toUpperCase() || 'STANDARD'}
                  </span>
                  <p className="text-xs text-[#d4af37]/70">This action CANNOT be undone!</p>
                </div>
              </div>
            </div>

            <div className="mb-4 p-4 bg-[#1a0f08] border border-red-600/30 rounded">
              <p className="font-bold text-red-400 mb-2">
                ⚠️ WARNING: Deleting admin "{userToDelete.name}"
              </p>
              
              {userToDelete.subscription_tier === 'premium' || userToDelete.has_realtime_access ? (
                <>
                  <p className="text-sm text-[#d4af37]/90 mb-2">
                    <strong className="text-[#d4af37]">Premium Tier:</strong> This will permanently delete from Supabase:
                  </p>
                  <ul className="list-disc list-inside text-sm text-[#d4af37]/80 space-y-1 mb-2">
                    <li>Admin user account</li>
                    <li>All branches created by this admin</li>
                    <li>All users (managers, cashiers) under this admin</li>
                    <li>All inventory items (cloud database)</li>
                    <li>All transactions and sales records (cloud database)</li>
                    <li>All purchase orders, GRNs, suppliers</li>
                    <li>All customers, expenses, and settings</li>
                  </ul>
                  <p className="text-xs text-red-400 font-bold">
                    ✅ COMPLETE REMOVAL: All cloud data will be deleted permanently!
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm text-[#d4af37]/90 mb-2">
                    <strong className="text-[#d4af37]">Standard Tier:</strong> This will delete:
                  </p>
                  <ul className="list-disc list-inside text-sm text-[#d4af37]/80 space-y-1 mb-2">
                    <li>Admin user account from Supabase (login disabled)</li>
                    <li>Any synced user records</li>
                  </ul>
                  <p className="text-xs text-yellow-400 font-bold mb-2">
                    ⚠️ NOTE: Standard tier data is stored locally in the admin's browser.
                  </p>
                  <p className="text-xs text-[#d4af37]/70">
                    Their local data (inventory, transactions) will become orphaned but inaccessible since they can't login. This is expected behavior for offline-first architecture.
                  </p>
                </>
              )}
            </div>

            {deleteError && (
              <div className="mb-4 p-3 bg-red-900/30 border border-red-600 rounded">
                <p className="text-red-400 text-sm">{deleteError}</p>
              </div>
            )}

            {deleteSuccess && (
              <div className="mb-4 p-3 bg-green-900/30 border border-green-600 rounded">
                <p className="text-green-400 text-sm">{deleteSuccess}</p>
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setShowDeleteDialog(false);
                  setUserToDelete(null);
                  setDeleteError('');
                  setDeleteSuccess('');
                }}
                className="flex-1 px-4 py-2 bg-[#5c3a21] hover:bg-[#3d2817] text-[#d4af37] rounded font-bold transition-all"
                disabled={deleteLoading}
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteUser}
                className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded font-bold transition-all flex items-center justify-center gap-2"
                disabled={deleteLoading}
              >
                {deleteLoading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 size={16} />
                    Yes, Delete Everything
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * User Table Component - Compact view for large datasets
 */
function UserTable({ users, onEdit, onView, onDelete }) {
  const getTimeAgo = (lastLoginDate) => {
    if (!lastLoginDate) return 'Never';
    const diff = new Date() - new Date(lastLoginDate);
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (days > 0) return `${days}d ago`;
    if (hours > 0) return `${hours}h ago`;
    if (minutes > 0) return `${minutes}m ago`;
    return 'Just now';
  };

  return (
    <div className="overflow-x-auto rounded-xl border-2 border-[#d4af37]/30">
      <table className="w-full text-sm">
        <thead className="bg-[#2d1810] text-[#d4af37] sticky top-0">
          <tr>
            <th className="px-3 py-2 text-left font-bold">Business / Name</th>
            <th className="px-3 py-2 text-left font-bold hidden md:table-cell">Email</th>
            <th className="px-3 py-2 text-center font-bold">Tier</th>
            <th className="px-3 py-2 text-center font-bold hidden lg:table-cell">Features</th>
            <th className="px-3 py-2 text-center font-bold hidden sm:table-cell">Last Login</th>
            <th className="px-3 py-2 text-center font-bold">Status</th>
            <th className="px-3 py-2 text-center font-bold">Actions</th>
          </tr>
        </thead>
        <tbody className="bg-[#1a0f08] divide-y divide-[#d4af37]/20">
          {users.map((user) => {
            const features = getUserFeatures(user);
            const lastLoginDate = user.last_login_at ? new Date(user.last_login_at) : null;
            const isActiveNow = lastLoginDate && (new Date() - lastLoginDate) < 24 * 60 * 60 * 1000;

            return (
              <tr key={user.id} className="hover:bg-[#2d1810]/50 transition-all">
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-linear-to-br from-[#d4af37] to-[#f4c542] flex items-center justify-center relative">
                      <User size={14} className="text-[#3d2817]" />
                      {isActiveNow && user.is_active && (
                        <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 border border-[#1a0f08] rounded-full"></span>
                      )}
                    </div>
                    <div>
                      <div className="text-white text-xs font-bold">{user.name}</div>
                      <div className="text-[#d4af37]/60 text-xs">{user.email?.split('@')[0]}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 text-[#d4af37]/70 text-xs hidden md:table-cell">
                  {user.email}
                </td>
                <td className="px-3 py-2 text-center">
                  <span className={`px-2 py-1 rounded text-xs font-bold ${
                    features.tier === 'Premium'
                      ? 'bg-[#d4af37] text-[#3d2817]'
                      : 'bg-[#5c3a21] text-[#d4af37]'
                  }`}>
                    {features.tier}
                  </span>
                </td>
                <td className="px-3 py-2 text-center hidden lg:table-cell">
                  <div className="flex items-center justify-center gap-1">
                    {features.realtimeSync && (
                      <span className="w-2 h-2 bg-[#d4af37] rounded-full" title="Realtime"></span>
                    )}
                    {features.unlimitedBranches && (
                      <span className="w-2 h-2 bg-purple-500 rounded-full" title="Unlimited Branches"></span>
                    )}
                    {!features.realtimeSync && !features.unlimitedBranches && (
                      <span className="text-[#d4af37]/50 text-xs">Basic</span>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2 text-center text-[#d4af37]/70 text-xs hidden sm:table-cell">
                  {getTimeAgo(user.last_login_at)}
                </td>
                <td className="px-3 py-2 text-center">
                  {user.is_active ? (
                    <span className="px-2 py-1 bg-green-500/20 text-green-400 rounded text-xs font-bold">
                      Active
                    </span>
                  ) : (
                    <span className="px-2 py-1 bg-red-500/20 text-red-400 rounded text-xs font-bold">
                      Inactive
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-center">
                  <div className="flex items-center justify-center gap-1.5">
                    <button
                      onClick={() => onView(user)}
                      className="px-2.5 py-1 bg-[#2d1810] hover:bg-[#3d2817] text-[#d4af37] border border-[#d4af37]/50 hover:border-[#d4af37] rounded text-xs font-bold transition-all"
                      title="View Details"
                    >
                      <Eye size={14} />
                    </button>
                    <button
                      onClick={() => onEdit(user)}
                      className="px-2.5 py-1 bg-[#d4af37] hover:bg-[#f4c542] text-[#3d2817] rounded text-xs font-bold transition-all"
                      title="Edit Subscription"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => onDelete(user)}
                      className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-xs font-bold transition-all"
                      title="Delete Admin & All Data"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Compact User Card Component - Smaller version for better scalability
 */
function CompactUserCard({ user, features, onEdit, onView, onDelete }) {
  const lastLoginDate = user.last_login_at ? new Date(user.last_login_at) : null;
  const isActiveNow = lastLoginDate && (new Date() - lastLoginDate) < 24 * 60 * 60 * 1000;
  
  const getTimeAgo = () => {
    if (!lastLoginDate) return 'Never';
    const diff = new Date() - lastLoginDate;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (days > 0) return `${days}d ago`;
    if (hours > 0) return `${hours}h ago`;
    if (minutes > 0) return `${minutes}m ago`;
    return 'Just now';
  };

  return (
    <div className="bg-linear-to-br from-[#2d1810] to-[#3d2817] rounded-lg p-3 border border-[#d4af37]/30 hover:border-[#d4af37] transition-all">
      <div className="flex items-center justify-between gap-3">
        {/* User Info */}
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-10 h-10 rounded-full bg-linear-to-br from-[#d4af37] to-[#f4c542] flex items-center justify-center relative shrink-0">
            <User size={18} className="text-[#3d2817]" />
            {isActiveNow && user.is_active && (
              <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-green-500 border border-[#3d2817] rounded-full"></span>
            )}
          </div>
          
          <div className="flex-1 min-w-0">
            <div className="text-white text-xs font-bold truncate">{user.name}</div>
            <div className="text-[#d4af37]/60 text-xs truncate">{user.email}</div>
          </div>
        </div>

        {/* Badges & Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <span className={`px-2 py-1 rounded text-xs font-bold ${
            features.tier === 'Premium'
              ? 'bg-[#d4af37] text-[#3d2817]'
              : 'bg-[#5c3a21] text-[#d4af37]'
          }`}>
            {features.tier}
          </span>
          
          {features.realtimeSync && (
            <span className="w-2 h-2 bg-[#d4af37] rounded-full" title="Realtime Enabled"></span>
          )}
          
          <button
            onClick={onView}
            className="px-2.5 py-1.5 bg-[#2d1810] hover:bg-[#3d2817] text-[#d4af37] border border-[#d4af37]/50 hover:border-[#d4af37] rounded text-xs font-bold transition-all"
            title="View Details"
          >
            <Eye size={14} />
          </button>
          
          <button
            onClick={onEdit}
            className="px-2.5 py-1.5 bg-[#d4af37] hover:bg-[#f4c542] text-[#3d2817] rounded text-xs font-bold transition-all"
            title="Edit"
          >
            Edit
          </button>
          
          <button
            onClick={onDelete}
            className="px-2.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded text-xs font-bold transition-all"
            title="Delete"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Status Row */}
      <div className="mt-2 pt-2 border-t border-[#d4af37]/20 flex items-center justify-between text-xs text-[#d4af37]/70">
        <span>Last: {getTimeAgo()}</span>
        {user.is_active ? (
          <span className="text-green-400 font-medium">Active</span>
        ) : (
          <span className="text-red-400 font-medium">Inactive</span>
        )}
      </div>
    </div>
  );
}

/**
 * User Card Component - Brown/Gold Theme (Legacy - kept for reference)
 */
function UserCard({ user, features, onEdit }) {
  const lastLogin = user.last_login_at ? new Date(user.last_login_at).toLocaleString() : 'Never logged in';
  const lastLoginDate = user.last_login_at ? new Date(user.last_login_at) : null;
  
  // Calculate if user is currently active (logged in within last 24 hours)
  const isActiveNow = lastLoginDate && (new Date() - lastLoginDate) < 24 * 60 * 60 * 1000;
  
  // Format time ago
  const getTimeAgo = () => {
    if (!lastLoginDate) return 'Never';
    const diff = new Date() - lastLoginDate;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (days > 0) return `${days}d ago`;
    if (hours > 0) return `${hours}h ago`;
    if (minutes > 0) return `${minutes}m ago`;
    return 'Just now';
  };
  
  return (
    <div className="bg-linear-to-br from-[#2d1810] to-[#3d2817] rounded-xl p-4 sm:p-6 border-2 border-[#d4af37]/30 hover:border-[#d4af37] transition-all duration-300 hover:shadow-xl hover:shadow-[#d4af37]/20">
      <div className="flex items-start justify-between mb-4">
        <div className="flex items-center gap-4 flex-1">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-linear-to-br from-[#d4af37] to-[#f4c542] flex items-center justify-center shadow-lg relative">
            <User size={24} className="text-[#3d2817]" />
            {isActiveNow && user.is_active && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-green-500 border-2 border-[#3d2817] rounded-full animate-pulse" title="Active now"></span>
            )}
          </div>
          <div className="flex-1">
            {user.business_name && (
              <h4 className="font-bold text-lg sm:text-xl text-[#d4af37] mb-1">{user.business_name}</h4>
            )}
            <p className="text-sm font-medium text-white">{user.name}</p>
            <p className="text-xs text-[#d4af37]/70">{user.email}</p>
          </div>
        </div>

        <button
          onClick={onEdit}
          className="px-4 sm:px-6 py-2 bg-linear-to-r from-[#d4af37] to-[#f4c542] hover:from-[#f4c542] hover:to-[#d4af37] text-[#3d2817] rounded-lg text-sm font-bold transition-all duration-200 shadow-lg hover:shadow-xl hover:scale-105"
        >
          Edit
        </button>
      </div>

      {/* Business Location (if exists) */}
      {(user.business_location || user.business_city) && (
        <div className="mb-4 p-3 bg-[#1a0f08] border border-[#d4af37]/30 rounded-lg">
          <div className="flex items-start gap-2">
            <MapPin size={16} className="text-[#d4af37] mt-0.5" />
            <div className="flex-1">
              <p className="text-sm text-white font-medium">
                {[user.business_location, user.business_city, user.business_country]
                  .filter(Boolean)
                  .join(', ') || 'Location not set'}
              </p>
              {user.business_address && (
                <p className="text-xs text-[#d4af37]/60 mt-1">{user.business_address}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Contact & Activity Details */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 p-4 bg-[#1a0f08]/50 rounded-lg border border-[#d4af37]/20">
        <div className="flex items-center gap-2 text-sm">
          <Phone size={16} className="text-[#d4af37]" />
          <span className="text-[#d4af37]/70">Phone:</span>
          <span className="text-white font-medium">{user.phone || 'Not set'}</span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Calendar size={16} className="text-[#d4af37]" />
          <span className="text-[#d4af37]/70">Joined:</span>
          <span className="text-white">{new Date(user.created_at).toLocaleDateString()}</span>
        </div>
        <div className="flex items-center gap-2 text-sm col-span-1 sm:col-span-2">
          <LogIn size={16} className="text-[#d4af37]" />
          <span className="text-[#d4af37]/70">Last Login:</span>
          <span className="text-white font-medium">{getTimeAgo()}</span>
          {isActiveNow && user.is_active && (
            <span className="ml-2 px-2 py-0.5 bg-green-500/20 text-green-400 rounded text-xs font-bold flex items-center gap-1">
              <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>
              Active
            </span>
          )}
        </div>
      </div>

      {/* Subscription Badges */}
      <div className="flex flex-wrap gap-2 mb-4">
        <span className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 ${
          features.tier === 'Premium' 
            ? 'bg-[#d4af37] text-[#3d2817] shadow-lg' 
            : 'bg-[#5c3a21] text-[#d4af37] border border-[#d4af37]/30'
        }`}>
          {features.tier === 'Premium' && <Crown size={14} />}
          {features.tier.toUpperCase()}
        </span>

        <FeatureBadge
          enabled={features.realtimeSync}
          label="Realtime Sync"
          icon={<Zap size={14} />}
        />
        <FeatureBadge
          enabled={features.unlimitedBranches}
          label="Unlimited Branches"
          icon={<Package size={14} />}
        />
        {!features.unlimitedBranches && (
          <span className="px-3 py-2 rounded-lg text-xs bg-[#5c3a21] text-white border border-[#d4af37]/30 font-medium">
            Max {features.maxBranches} branches
          </span>
        )}
      </div>

      {/* Notes */}
      {user.subscription_notes && (
        <div className="p-3 bg-[#1a0f08] border border-[#d4af37]/30 rounded-lg mb-4">
          <p className="text-xs text-[#d4af37] flex items-start gap-2">
            <span className="text-lg">📝</span>
            <span>{user.subscription_notes}</span>
          </p>
        </div>
      )}

      {/* Status Footer */}
      <div className="mt-4 pt-4 border-t-2 border-[#d4af37]/20 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 text-[#d4af37]/80">
          <Activity size={14} className="text-[#d4af37]" />
          Status: {user.is_active ? (
            <span className="text-green-400 font-medium">Active Account</span>
          ) : (
            <span className="text-red-400 font-medium">Inactive</span>
          )}
        </div>
        {features.tier === 'Premium' && (
          <span className="px-3 py-1 bg-[#d4af37]/20 text-[#d4af37] rounded-lg flex items-center gap-1 border border-[#d4af37]/30">
            <Check size={12} />
            Premium
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Feature Badge Component - Brown/Gold Theme
 */
function FeatureBadge({ enabled, label, icon }) {
  return (
    <span className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1 transition-all ${
      enabled
        ? 'bg-[#d4af37]/20 text-[#d4af37] border border-[#d4af37]/50'
        : 'bg-[#8b4513]/20 text-[#8b4513]/70 border border-[#8b4513]/30'
    }`}>
      {icon}
      {enabled ? <Check size={12} /> : <X size={12} />}
      {label}
    </span>
  );
}

/**
 * Stat Card Component - Colorful Cards like Reports Page
 */
function StatCard({ title, value, subtitle, icon, bgColor, textColor = 'text-white' }) {
  return (
    <div className={`bg-linear-to-br ${bgColor} rounded-xl p-4 sm:p-6 shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 ${textColor}`}>
      <div className="flex items-start justify-between mb-3">
        <div className="text-2xl sm:text-3xl opacity-90">
          {icon}
        </div>
      </div>
      <div>
        <p className="text-sm mb-1 font-medium opacity-90">{title}</p>
        <p className="text-3xl sm:text-4xl font-bold mb-1">{value}</p>
        {subtitle && (
          <p className="text-xs opacity-80">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

/**
 * Analytics Dashboard View - Dark Theme with Brown/Gold Accents
 */
function AnalyticsDashboardView({ analytics, adminUsers }) {
  const premiumPercentage = analytics.totalUsers > 0 
    ? Math.round((analytics.premiumUsers / analytics.totalUsers) * 100)
    : 0;

  const activePercentage = analytics.totalUsers > 0
    ? Math.round((analytics.activeUsers / analytics.totalUsers) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <h3 className="text-2xl font-bold mb-6 flex items-center gap-2 text-[#d4af37]">
        <BarChart3 className="text-[#d4af37]" size={28} />
        System Analytics
      </h3>

      {/* Main Stats - Colorful Cards like Reports Page */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-6">
        <StatCard
          title="Total Businesses"
          value={analytics.totalUsers}
          icon="🏢"
          bgColor="from-blue-500 to-blue-600"
          subtitle="Registered"
        />
        <StatCard
          title="Premium Users"
          value={analytics.premiumUsers}
          icon="👑"
          bgColor="from-purple-500 to-purple-600"
          subtitle={`${premiumPercentage}% of total`}
        />
        <StatCard
          title="Active Users (24h)"
          value={analytics.activeUsers}
          icon="⚡"
          bgColor="from-green-500 to-green-600"
          subtitle={`${activePercentage}% active`}
        />
        <StatCard
          title="Standard Users"
          value={analytics.standardUsers}
          icon="📦"
          bgColor="from-orange-500 to-orange-600"
          subtitle="Basic tier"
        />
      </div>

      {/* Feature Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
        <StatCard
          title="Realtime Enabled"
          value={analytics.realtimeEnabled}
          icon="🔄"
          bgColor="from-cyan-500 to-cyan-600"
          subtitle="Live sync active"
        />
        <StatCard
          title="Unlimited Branches"
          value={analytics.unlimitedBranches}
          icon="🌟"
          bgColor="from-pink-500 to-pink-600"
          subtitle="No limits"
        />
        <StatCard
          title="Revenue Potential"
          value={`${BUSINESS_INFO.currency} ${(analytics.totalRevenue || 0).toLocaleString()}`}
          icon="💰"
          bgColor="from-emerald-500 to-emerald-600"
          subtitle="Monthly estimate"
        />
      </div>

      {/* Recent Signups */}
      <div className="bg-gray-900 rounded-xl p-4 sm:p-6 border-2 border-gray-700">
        <h4 className="text-lg font-bold mb-4 flex items-center gap-2 text-[#d4af37]">
          <Users className="text-[#d4af37]" size={20} />
          Recent Business Signups
        </h4>
        
        <div className="space-y-3">
          {analytics.recentSignups.map((user) => {
            const lastLoginDate = user.last_login_at ? new Date(user.last_login_at) : null;
            const isActiveNow = lastLoginDate && (new Date() - lastLoginDate) < 24 * 60 * 60 * 1000;
            
            return (
              <div key={user.id} className="flex items-center justify-between p-3 bg-gray-800 rounded-lg border border-gray-700">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-linear-to-br from-[#d4af37] to-[#f4c542] flex items-center justify-center relative">
                    <User size={18} className="text-[#3d2817]" />
                    {isActiveNow && user.is_active && (
                      <span className="absolute -top-1 -right-1 w-3 h-3 bg-green-500 border-2 border-gray-900 rounded-full animate-pulse"></span>
                    )}
                  </div>
                  <div>
                    <p className="font-medium text-white">{user.name}</p>
                    <p className="text-xs text-[#d4af37]/70">{user.email}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className={`text-xs font-bold ${
                    user.subscription_tier === 'premium' ? 'text-[#d4af37]' : 'text-white'
                  }`}>
                    {user.subscription_tier?.toUpperCase()}
                  </p>
                  <p className="text-xs text-[#d4af37]/50">
                    {new Date(user.created_at).toLocaleDateString()}
                  </p>
                  {isActiveNow && user.is_active && (
                    <span className="inline-flex items-center gap-1 text-xs text-green-400 mt-1">
                      <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>
                      Active
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          
          {analytics.recentSignups.length === 0 && (
            <div className="text-center py-8 text-[#d4af37]/70">
              <Users size={48} className="mx-auto mb-2 opacity-50" />
              <p>No recent signups</p>
            </div>
          )}
        </div>
      </div>

      {/* Business Insights */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-gray-900 rounded-xl p-6 border-2 border-gray-700">
          <h4 className="text-lg font-bold mb-4 flex items-center gap-2 text-[#d4af37]">
            <TrendingUp className="text-[#d4af37]" size={20} />
            Conversion Rate
          </h4>
          <div className="text-center">
            <p className="text-5xl font-bold text-[#d4af37] mb-2">{premiumPercentage}%</p>
            <p className="text-sm text-white/70">to Premium tier</p>
            <div className="mt-4 h-2 bg-gray-800 rounded-full overflow-hidden">
              <div 
                className="h-full bg-linear-to-r from-[#d4af37] to-[#f4c542] transition-all duration-500"
                style={{ width: `${premiumPercentage}%` }}
              ></div>
            </div>
          </div>
        </div>

        <div className="bg-gray-900 rounded-xl p-6 border-2 border-gray-700">
          <h4 className="text-lg font-bold mb-4 flex items-center gap-2 text-[#d4af37]">
            <Activity className="text-[#d4af37]" size={20} />
            User Activity
          </h4>
          <div className="text-center">
            <p className="text-5xl font-bold text-[#d4af37] mb-2">{activePercentage}%</p>
            <p className="text-sm text-white/70">active in last 24h</p>
            <div className="mt-4 h-2 bg-gray-800 rounded-full overflow-hidden">
              <div 
                className="h-full bg-linear-to-r from-green-500 to-green-400 transition-all duration-500"
                style={{ width: `${activePercentage}%` }}
              ></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * ViewUserDetailsModal - Shows full details for a user account
 */
function ViewUserDetailsModal({ user, onClose, onEdit }) {
  if (!user) return null;
  const features = getUserFeatures(user);
  const lastLogin = user.last_login_at ? new Date(user.last_login_at).toLocaleString() : 'Never logged in';
  
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-[#2d1810] text-[#d4af37] rounded-xl shadow-2xl border-2 border-[#d4af37]/40 w-full max-w-md p-6 relative animate-fadeIn max-h-[90vh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute top-3 right-3 text-[#d4af37] hover:text-white transition-colors"
          title="Close"
        >
          <X size={22} />
        </button>
        
        {/* Header */}
        <div className="flex items-center gap-4 mb-6 pb-4 border-b border-[#d4af37]/20">
          <div className="w-14 h-14 rounded-full bg-linear-to-br from-[#d4af37] to-[#f4c542] flex items-center justify-center relative shrink-0">
            <User size={28} className="text-[#3d2817]" />
            {user.is_active && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-green-500 border-2 border-[#2d1810] rounded-full"></span>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-xl text-white truncate">{user.business_name || user.name}</div>
            <div className="text-[#d4af37]/80 text-sm truncate">{user.email}</div>
            <div className="text-xs text-[#d4af37]/60 truncate">ID: {user.admin_id || user.id}</div>
          </div>
        </div>
        
        {/* Details */}
        <div className="space-y-3 text-sm mb-6">
          <div className="flex items-center justify-between">
            <span className="font-bold text-white">Tier:</span>
            <span className={`px-2.5 py-1 rounded text-xs font-bold ${features.tier === 'Premium' ? 'bg-[#d4af37] text-[#3d2817]' : 'bg-[#5c3a21] text-[#d4af37]'}`}>
              {features.tier}
            </span>
          </div>
          
          <div className="flex items-center justify-between">
            <span className="font-bold text-white">Status:</span>
            {user.is_active ? (
              <span className="px-2.5 py-1 bg-green-500/20 text-green-400 rounded text-xs font-bold">Active</span>
            ) : (
              <span className="px-2.5 py-1 bg-red-500/20 text-red-400 rounded text-xs font-bold">Inactive</span>
            )}
          </div>
          
          <div className="flex items-center justify-between">
            <span className="font-bold text-white">Last Login:</span>
            <span className="text-[#d4af37]/80 text-xs">{lastLogin}</span>
          </div>
          
          {user.phone && (
            <div className="flex items-center justify-between">
              <span className="font-bold text-white">Phone:</span>
              <span className="text-[#d4af37]/80">{user.phone}</span>
            </div>
          )}
          
          {user.business_name && (
            <div className="flex flex-col gap-1 pt-2 border-t border-[#d4af37]/20">
              <span className="font-bold text-white">Business Information:</span>
              <div className="pl-3 space-y-1 text-[#d4af37]/80">
                <div><span className="text-white/70">Name:</span> {user.business_name}</div>
                {user.business_location && <div><span className="text-white/70">Location:</span> {user.business_location}</div>}
                {user.business_address && <div><span className="text-white/70">Address:</span> {user.business_address}</div>}
                {user.business_city && <div><span className="text-white/70">City:</span> {user.business_city}</div>}
                {user.business_country && <div><span className="text-white/70">Country:</span> {user.business_country}</div>}
              </div>
            </div>
          )}
          
          <div className="flex flex-col gap-1 pt-2 border-t border-[#d4af37]/20">
            <span className="font-bold text-white">Subscription Features:</span>
            <div className="pl-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-white/70">Realtime Sync:</span>
                <span className={features.realtimeSync ? 'text-green-400 font-bold' : 'text-red-400'}>
                  {features.realtimeSync ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-white/70">Unlimited Branches:</span>
                <span className={features.unlimitedBranches ? 'text-green-400 font-bold' : 'text-[#d4af37]/60'}>
                  {features.unlimitedBranches ? 'Yes' : 'No'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-white/70">Max Branches:</span>
                <span className="text-[#d4af37]">{user.max_branches || 2}</span>
              </div>
            </div>
          </div>
          
          <div className="flex items-center justify-between pt-2 border-t border-[#d4af37]/20">
            <span className="font-bold text-white">Account Created:</span>
            <span className="text-[#d4af37]/80 text-xs">{user.created_at ? new Date(user.created_at).toLocaleString() : 'Unknown'}</span>
          </div>
          
          {user.subscription_notes && (
            <div className="flex flex-col gap-1 pt-2 border-t border-[#d4af37]/20">
              <span className="font-bold text-white">Notes:</span>
              <div className="pl-3 text-[#d4af37]/80 text-xs italic">{user.subscription_notes}</div>
            </div>
          )}
        </div>
        
        {/* Actions */}
        <div className="flex gap-2">
          <button
            onClick={onEdit}
            className="flex-1 px-4 py-2.5 bg-[#d4af37] hover:bg-[#f4c542] text-[#3d2817] rounded-lg text-sm font-bold transition-all shadow-lg hover:shadow-xl"
          >
            Edit Subscription
          </button>
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 bg-[#2d1810] hover:bg-[#3d2817] text-[#d4af37] border-2 border-[#d4af37]/50 hover:border-[#d4af37] rounded-lg text-sm font-bold transition-all"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
