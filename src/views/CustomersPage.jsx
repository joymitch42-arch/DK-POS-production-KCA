"use client"

import { useState, useEffect } from "react"
import { toast } from "sonner"
import TopBar from "../components/TopBar"
import { readData, writeData, readSharedData, writeSharedData } from "../utils/storage"
import { getAdminIdForStorage } from "../utils/auth"
import { parseFormValue } from "../utils/dateHelpers"
import { exportCustomersToCSV } from "../utils/csvExport"
import { BUSINESS_INFO } from '../lib/settings'

export default function CustomersPage({ currentUser }) {
  const getTransactionTimestamp = (transaction) => (
    transaction?.timestamp || transaction?.createdAt || transaction?.created_at || null
  )
  const [customers, setCustomers] = useState([])
  const [users, setUsers] = useState([]) // For cashier filter dropdown
  const [branches, setBranches] = useState([]) // For branch filter dropdown
  const [searchTerm, setSearchTerm] = useState("")
  const [filterCashierId, setFilterCashierId] = useState("") // Filter by cashier (manager/admin only)
  const [filterBranchId, setFilterBranchId] = useState("") // Filter by branch (admin only)
  const [showAddModal, setShowAddModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showDetailsModal, setShowDetailsModal] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState(null)

  // Load customers from admin-specific storage (isolated per admin)
  useEffect(() => {
    const loadCustomers = async () => {
      try {
        const userId = currentUser?.id
        if (!userId) return

        const adminId = getAdminIdForStorage(currentUser)
        const sharedData = await readSharedData(adminId)
        
        let loadedCustomers = sharedData.customers || []
        
        // MIGRATION: Add branchId to customers that don't have one
        const customersNeedingMigration = loadedCustomers.filter(c => !c.branchId)
        
        if (customersNeedingMigration.length > 0) {
          console.log(`📋 Migrating ${customersNeedingMigration.length} customers to add branchId...`)
          
          // Load users to get creator's branchId
          const { readAll } = await import('../lib/hybridStorage')
          const allUsers = await readAll('users')
          const adminUsers = allUsers.filter(u => u.adminId === adminId)
          
          // Update customers with branchId from their creator
          let migratedCount = 0
          loadedCustomers = loadedCustomers.map(customer => {
            if (customer.branchId) return customer // Already has branchId
            
            // Find the user who created this customer
            const creator = adminUsers.find(u => u.id === customer.createdBy)
            
            if (creator?.branchId) {
              migratedCount++
              return { ...customer, branchId: creator.branchId }
            }
            
            // Fallback: if creator not found or has no branchId, set to null
            return { ...customer, branchId: null }
          })
          
          // Save migrated customers
          if (migratedCount > 0) {
            await writeSharedData({
              ...sharedData,
              customers: loadedCustomers
            }, adminId)
            console.log(`✅ Successfully migrated ${migratedCount} customers with branchId`)
          }
        }
        
        setCustomers(loadedCustomers)
        setBranches(sharedData.branches || [])
      } catch (error) {
        console.error('Error loading customers:', error)
      }
    }

    loadCustomers()
  }, [currentUser])

  // Load users for cashier filter (manager/admin only)
  useEffect(() => {
    const loadUsers = async () => {
      if (currentUser?.role === 'cashier') return // Cashiers don't need user list
      
      try {
        const adminId = getAdminIdForStorage(currentUser)
        const { readAll } = await import('../lib/hybridStorage')
        const allUsers = await readAll('users')
        
        // Filter users to same admin
        const adminUsers = allUsers.filter(u => u.adminId === adminId)
        setUsers(adminUsers)
      } catch (error) {
        console.error('Error loading users:', error)
      }
    }

    loadUsers()
  }, [currentUser])

  const filteredCustomers = customers
    .filter((customer) => {
      // Role-based filtering: Cashiers see only their own customers
      if (currentUser?.role === 'cashier') {
        if (customer.createdBy !== currentUser.id) {
          console.log(`🚫 Filtering out customer - not owned by current user`)
          return false
        }
      }
      
      // Manager/Admin filters
      if (filterCashierId && customer.createdBy !== filterCashierId) return false
      if (filterBranchId && customer.branchId !== filterBranchId) return false
      
      // Search filter
      const searchLower = searchTerm.toLowerCase()
      return (
        customer.name.toLowerCase().includes(searchLower) ||
        customer.phone?.toLowerCase().includes(searchLower)
      )
    })

  const handleAddCustomer = async (newCustomer) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        toast.error('User not authenticated')
        return
      }

      const adminId = getAdminIdForStorage(currentUser)
      const sharedData = await readSharedData(adminId)
      
      const customerToAdd = {
        ...newCustomer,
        id: crypto.randomUUID(),
        balance: 0,
        createdDate: new Date().toISOString(),
        createdBy: userId, // Track which cashier created this customer for accountability
        branchId: currentUser?.branchId || null, // CRITICAL: Track customer's branch for filtering
      }

      const updatedCustomers = [...(sharedData.customers || []), customerToAdd]
      
      // Save to admin-specific storage
      await writeSharedData({
        ...sharedData,
        customers: updatedCustomers
      }, adminId)

      setCustomers(updatedCustomers)
      setShowAddModal(false)
      toast.success('Customer added successfully!')
    } catch (error) {
      console.error('Error adding customer:', error)
      toast.error('Failed to add customer')
    }
  }

  const handleEditCustomer = async (updatedCustomer) => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        toast.error('User not authenticated')
        return
      }

      const adminId = getAdminIdForStorage(currentUser)
      const sharedData = await readSharedData(adminId)
      const updatedCustomers = customers.map(c => 
        c.id === updatedCustomer.id ? updatedCustomer : c
      )

      // Save to admin-specific storage
      await writeSharedData({
        ...sharedData,
        customers: updatedCustomers
      }, adminId)

      setCustomers(updatedCustomers)
      setShowEditModal(false)
      toast.success('Customer updated successfully!')
    } catch (error) {
      console.error('Error updating customer:', error)
      toast.error('Failed to update customer')
    }
  }

  const handleViewDetails = (customer) => {
    setSelectedCustomer(customer)
    setShowDetailsModal(true)
  }

  const totalCustomers = filteredCustomers.length
  const customersWithLoans = filteredCustomers.filter(c => c.loanAmount > 0).length
  const totalLoansOwed = filteredCustomers.reduce((sum, c) => sum + (c.loanAmount || 0), 0)
  
  // Check for loans due today
  const today = new Date().toISOString().split('T')[0]
  const loansDueToday = filteredCustomers.filter(c => {
    if (!c.loanDueDate || !c.loanAmount || c.loanAmount <= 0) return false
    const dueDate = new Date(c.loanDueDate).toISOString().split('T')[0]
    return dueDate === today
  })

  const handleExportCSV = () => {
    const filename = `customers_${new Date().toISOString().split('T')[0]}.csv`
    exportCustomersToCSV(filteredCustomers, filename)
    toast.success(`Exported ${filteredCustomers.length} customer(s) to ${filename}`)
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <TopBar
        title="Customer Management"
        subtitle="Manage customers and track credit sales"
        actions={[
          <button
            key="export"
            onClick={handleExportCSV}
            className="px-4 py-2.5 bg-success hover:bg-success/90 text-white rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg mr-2"
            disabled={filteredCustomers.length === 0}
          >
            📥 Export CSV
          </button>,
          <button
            key="add"
            onClick={() => setShowAddModal(true)}
            className="px-6 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-semibold transition-colors shadow-md hover:shadow-lg"
          >
            + Add Customer
          </button>,
        ]}
      />

      <div className="flex-1 overflow-y-auto p-6">
        {/* Loan Due Today Alert */}
        {loansDueToday.length > 0 && (
          <div className="mb-4 bg-destructive/10 border-2 border-destructive rounded-lg p-4">
            <h3 className="font-semibold text-destructive mb-2 flex items-center gap-2">
              🔔 Loan Payment Due Today
            </h3>
            <div className="space-y-2">
              {loansDueToday.map(customer => (
                <div key={customer.id} className="flex justify-between items-center text-sm bg-card rounded p-2">
                  <div>
                    <span className="font-semibold text-foreground">{customer.name}</span>
                    <span className="text-muted-foreground ml-2">📞 {customer.phone || 'No phone'}</span>
                  </div>
                  <span className="font-bold text-destructive">{BUSINESS_INFO.currency} {(customer.loanAmount || 0).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">Total Customers</div>
            <div className="text-3xl font-bold text-primary">{totalCustomers}</div>
          </div>
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">Customers with Loans</div>
            <div className="text-3xl font-bold text-yellow-600">{customersWithLoans}</div>
          </div>
          <div className="bg-card border-2 border-border rounded-lg p-4 shadow-sm">
            <div className="text-sm text-muted-foreground mb-1">Total Loans Outstanding</div>
            <div className="text-3xl font-bold text-destructive">{BUSINESS_INFO.currency} {totalLoansOwed.toLocaleString()}</div>
          </div>
        </div>

        {/* Search and Filters  */}
        <div className="mb-6 space-y-3">
          <input
            type="text"
            placeholder="Search customers by name or phone number..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
          />
          
          {/* Filters (Manager/Admin only) */}
          {(currentUser?.role === 'manager' || currentUser?.role === 'admin') && (
            <div className="flex gap-3 flex-wrap">
              {/* Cashier Filter */}
              <select
                value={filterCashierId}
                onChange={(e) => setFilterCashierId(e.target.value)}
                className="px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              >
                <option value="">All Cashiers</option>
                {users.map(user => (
                  <option key={user.id} value={user.id}>
                    {user.name} ({user.role})
                  </option>
                ))}
              </select>
              
              {/* Branch Filter (Admin only) */}
              {currentUser?.role === 'admin' && (
                <select
                  value={filterBranchId}
                  onChange={(e) => setFilterBranchId(e.target.value)}
                  className="px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                >
                  <option value="">All Branches</option>
                  {branches.map(branch => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              )}
              
              {(filterCashierId || filterBranchId) && (
                <button
                  onClick={() => {
                    setFilterCashierId('')
                    setFilterBranchId('')
                  }}
                  className="px-4 py-2 bg-muted hover:bg-muted/80 text-foreground rounded-lg font-medium transition-colors"
                >
                  Clear Filters
                </button>
              )}
            </div>
          )}
          
          {/* Role Badge for Cashiers */}
          {currentUser?.role === 'cashier' && (
            <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-300 dark:border-blue-700 rounded-lg p-3">
              <p className="text-sm text-blue-800 dark:text-blue-200 font-medium mb-1">
                👤 Your Customers Only ({filteredCustomers.length})
              </p>
              <p className="text-xs text-blue-700 dark:text-blue-300">
                For accountability, you can only view and manage customers you've created. Other cashiers' customers are hidden.
              </p>
            </div>
          )}
        </div>

        {/* Customers Table */}
        <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-muted/50 border-b border-border sticky top-0">
                <tr>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-foreground">Name</th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-foreground">Phone</th>
                  {(currentUser?.role === 'manager' || currentUser?.role === 'admin') && (
                    <th className="px-6 py-3 text-left text-sm font-semibold text-foreground">Created By</th>
                  )}
                  <th className="px-6 py-3 text-right text-sm font-semibold text-foreground">Loan Amount</th>
                  <th className="px-6 py-3 text-right text-sm font-semibold text-foreground">Loan Due Date</th>
                  <th className="px-6 py-3 text-center text-sm font-semibold text-foreground">Actions</th>
                </tr>
              </thead>
              <tbody>
            {filteredCustomers.length > 0 ? (
              filteredCustomers.map((customer, idx) => {
                const isLoanDueToday = customer.loanDueDate && new Date(customer.loanDueDate).toISOString().split('T')[0] === new Date().toISOString().split('T')[0]
                const isLoanOverdue = customer.loanDueDate && new Date(customer.loanDueDate) < new Date() && customer.loanAmount > 0
                const createdByUser = users.find(u => u.id === customer.createdBy)
                
                return (
                  <tr key={customer.id} className={idx % 2 === 0 ? "bg-card" : "bg-muted/20 hover:bg-muted/40 transition-colors"}>
                    <td className="px-6 py-4 text-sm">
                      <div className="font-medium text-foreground">{customer.name}</div>
                      <div className="text-xs text-muted-foreground">
                        Joined: {new Date(customer.createdDate).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm">
                      <div className="font-semibold text-foreground flex items-center gap-2">
                        📞 {customer.phone || '-'}
                      </div>
                      {customer.address && (
                        <div className="text-xs text-muted-foreground">{customer.address}</div>
                      )}
                    </td>
                    {(currentUser?.role === 'manager' || currentUser?.role === 'admin') && (
                      <td className="px-6 py-4 text-sm">
                        <div className="font-medium text-foreground">{createdByUser?.name || 'Unknown'}</div>
                        <div className="text-xs text-muted-foreground">{createdByUser?.role || ''}</div>
                      </td>
                    )}
                    <td className="px-6 py-4 text-right text-sm">
                      <span className={`font-semibold ${customer.loanAmount > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                        {BUSINESS_INFO.currency} {(customer.loanAmount || 0).toLocaleString()}
                      </span>
                      {customer.loanDate && customer.loanAmount > 0 && (
                        <div className="text-xs text-muted-foreground">
                          Taken: {new Date(customer.loanDate).toLocaleDateString()}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right text-sm">
                      {customer.loanDueDate && customer.loanAmount > 0 ? (
                        <div>
                          <div className={`font-medium ${
                            isLoanOverdue ? 'text-destructive' : 
                            isLoanDueToday ? 'text-yellow-600' : 
                            'text-foreground'
                          }`}>
                            {new Date(customer.loanDueDate).toLocaleDateString()}
                          </div>
                          {isLoanOverdue && (
                            <div className="text-xs text-destructive font-semibold">⚠️ Overdue</div>
                          )}
                          {isLoanDueToday && !isLoanOverdue && (
                            <div className="text-xs text-yellow-600 font-semibold">📅 Due Today</div>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-center text-sm">
                      <div className="flex gap-2 justify-center">
                        <button
                          onClick={() => handleViewDetails(customer)}
                          className="px-3 py-1 bg-primary/10 hover:bg-primary/20 text-primary rounded-lg transition-colors text-xs font-semibold"
                        >
                          View
                        </button>
                        <button
                          onClick={() => {
                            setSelectedCustomer(customer)
                            setShowEditModal(true)
                          }}
                          className="px-3 py-1 bg-secondary/10 hover:bg-secondary/20 text-secondary rounded-lg transition-colors text-xs font-semibold"
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            ) : (
              <tr>
                <td colSpan="5" className="px-6 py-8 text-center text-muted-foreground">
                  {searchTerm ? 'No customers found matching your search' : 'No customers yet. Add your first customer!'}
                </td>
              </tr>
            )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modals */}
      {showAddModal && (
        <AddCustomerModal onAdd={handleAddCustomer} onClose={() => setShowAddModal(false)} />
      )}

      {showEditModal && selectedCustomer && (
        <EditCustomerModal
          customer={selectedCustomer}
          onSave={handleEditCustomer}
          onClose={() => setShowEditModal(false)}
        />
      )}

      {showDetailsModal && selectedCustomer && (
        <CustomerDetailsModal
          customer={selectedCustomer}
          currentUser={currentUser}
          onClose={() => setShowDetailsModal(false)}
          onBalanceUpdate={(updatedCustomer) => {
            const updatedCustomers = customers.map(c => 
              c.id === updatedCustomer.id ? updatedCustomer : c
            )
            setCustomers(updatedCustomers)
          }}
        />
      )}
    </div>
  )
}

// Add Customer Modal Component
function AddCustomerModal({ onAdd, onClose }) {
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    address: "",
    loanAmount: 0,
    loanDate: "",
    loanDueDate: "",
    creditLimit: 0,
    specialPricing: false,
    discountRate: 0,
  })

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData({
      ...formData,
      [name]: parseFormValue(name, value, type, checked),
    })
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!formData.name) {
      toast.error("Customer name is required")
      return
    }
    onAdd(formData)
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
      <div className="bg-card rounded-lg shadow-2xl max-w-md w-full border-2 border-border max-h-[90vh] flex flex-col">
        <div className="p-6 border-b border-border">
          <h2 className="text-2xl font-bold text-foreground">Add New Customer</h2>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Customer Name *</label>
            <input
              type="text"
              name="name"
              value={formData.name}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              placeholder="e.g., John Doe"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Phone Number *</label>
            <input
              type="tel"
              name="phone"
              value={formData.phone}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              placeholder="e.g., 0712345678"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Address</label>
            <textarea
              name="address"
              value={formData.address}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground resize-none"
              rows="2"
              placeholder="Customer address"
            />
          </div>

          <div className="bg-blue-50 dark:bg-blue-950/30 border-2 border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-foreground">💳 Credit & Pricing Settings</h3>
            
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">Credit Limit ({BUSINESS_INFO.currency})</label>
              <input
                type="number"
                name="creditLimit"
                value={formData.creditLimit}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                min="0"
                step="1000"
                placeholder="0"
              />
              <p className="text-xs text-muted-foreground mt-1">Maximum amount customer can purchase on credit</p>
            </div>

            <div className="flex items-center gap-3 p-3 bg-card border border-border rounded-lg">
              <input
                type="checkbox"
                name="specialPricing"
                id="specialPricing"
                checked={formData.specialPricing}
                onChange={handleChange}
                className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
              <label htmlFor="specialPricing" className="text-sm font-medium text-foreground cursor-pointer">
                Enable Special Pricing (Lower prices for this customer)
              </label>
            </div>

            {formData.specialPricing && (
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">Discount Rate (%)</label>
                <input
                  type="number"
                  name="discountRate"
                  value={formData.discountRate}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                  min="0"
                  max="100"
                  step="1"
                  placeholder="0"
                />
                <p className="text-xs text-muted-foreground mt-1">Percentage discount applied to all products for this customer</p>
              </div>
            )}
          </div>

          <div className="bg-muted/30 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-foreground">💰 Loan Information (Optional)</h3>
            
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">Loan Amount ({BUSINESS_INFO.currency})</label>
              <input
                type="number"
                name="loanAmount"
                value={formData.loanAmount}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                min="0"
                step="100"
                placeholder="0"
              />
            </div>

            {formData.loanAmount > 0 && (
              <>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-2">Loan Date</label>
                  <input
                    type="date"
                    name="loanDate"
                    value={formData.loanDate}
                    onChange={handleChange}
                    className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-2">Payment Due Date</label>
                  <input
                    type="date"
                    name="loanDueDate"
                    value={formData.loanDueDate}
                    onChange={handleChange}
                    className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                    min={new Date().toISOString().split('T')[0]}
                  />
                </div>
              </>
            )}
          </div>
          </div>

          <div className="flex gap-3 p-6 border-t border-border bg-card">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border-2 border-border text-foreground font-semibold rounded-lg hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-lg transition-colors shadow-lg"
            >
              Add Customer
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// Edit Customer Modal Component
function EditCustomerModal({ customer, onSave, onClose }) {
  const [formData, setFormData] = useState({ 
    ...customer,
    creditLimit: customer.creditLimit || 0,
    specialPricing: customer.specialPricing || false,
    discountRate: customer.discountRate || 0,
  })

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData({
      ...formData,
      [name]: parseFormValue(name, value, type, checked),
    })
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!formData.name) {
      toast.error("Customer name is required")
      return
    }
    onSave(formData)
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
      <div className="bg-card rounded-lg shadow-2xl max-w-md w-full border-2 border-border max-h-[90vh] flex flex-col">
        <div className="p-6 border-b border-border">
          <h2 className="text-2xl font-bold text-foreground">Edit Customer</h2>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Customer Name *</label>
            <input
              type="text"
              name="name"
              value={formData.name}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Phone Number *</label>
            <input
              type="tel"
              name="phone"
              value={formData.phone || ""}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Address</label>
            <textarea
              name="address"
              value={formData.address || ""}
              onChange={handleChange}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground resize-none"
              rows="2"
            />
          </div>

          <div className="bg-blue-50 dark:bg-blue-950/30 border-2 border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-foreground">💳 Credit & Pricing Settings</h3>
            
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">Credit Limit ({BUSINESS_INFO.currency})</label>
              <input
                type="number"
                name="creditLimit"
                value={formData.creditLimit}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                min="0"
                step="1000"
                placeholder="0"
              />
              <p className="text-xs text-muted-foreground mt-1">Maximum amount customer can purchase on credit</p>
            </div>

            <div className="flex items-center gap-3 p-3 bg-card border border-border rounded-lg">
              <input
                type="checkbox"
                name="specialPricing"
                id="specialPricingEdit"
                checked={formData.specialPricing}
                onChange={handleChange}
                className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
              <label htmlFor="specialPricingEdit" className="text-sm font-medium text-foreground cursor-pointer">
                Enable Special Pricing (Lower prices for this customer)
              </label>
            </div>

            {formData.specialPricing && (
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">Discount Rate (%)</label>
                <input
                  type="number"
                  name="discountRate"
                  value={formData.discountRate}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                  min="0"
                  max="100"
                  step="1"
                  placeholder="0"
                />
                <p className="text-xs text-muted-foreground mt-1">Percentage discount applied to all products for this customer</p>
              </div>
            )}
          </div>

          <div className="bg-muted/30 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-foreground">💰 Loan Information</h3>
            
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">Loan Amount ({BUSINESS_INFO.currency})</label>
              <input
                type="number"
                name="loanAmount"
                value={formData.loanAmount || 0}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                min="0"
                step="100"
              />
            </div>

            {formData.loanAmount > 0 && (
              <>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-2">Loan Date</label>
                  <input
                    type="date"
                    name="loanDate"
                    value={formData.loanDate || ""}
                    onChange={handleChange}
                    className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-2">Payment Due Date</label>
                  <input
                    type="date"
                    name="loanDueDate"
                    value={formData.loanDueDate || ""}
                    onChange={handleChange}
                    className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                    min={new Date().toISOString().split('T')[0]}
                  />
                </div>
              </>
            )}
          </div>
          </div>

          <div className="flex gap-3 p-6 border-t border-border bg-card">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border-2 border-border text-foreground font-semibold rounded-lg hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-lg transition-colors shadow-lg"
            >
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// Customer Details Modal Component
function CustomerDetailsModal({ customer, currentUser, onClose, onBalanceUpdate }) {
  const [transactions, setTransactions] = useState([])
  const [showPaymentModal, setShowPaymentModal] = useState(false)

  useEffect(() => {
    const loadCustomerTransactions = async () => {
      try {
        const userId = currentUser?.id
        if (!userId) return

        // Read from admin-specific storage
        const adminId = getAdminIdForStorage(currentUser)
        const sharedData = await readSharedData(adminId)
        // Filter transactions for this customer
        const customerTransactions = (sharedData.transactions || []).filter(
          t => t.customerId === customer.id
        )
        setTransactions(customerTransactions)
      } catch (error) {
        console.error('Error loading customer transactions:', error)
      }
    }

    loadCustomerTransactions()
  }, [customer, currentUser])

  const handleRecordPayment = async (paymentAmount, paymentMethod = 'cash') => {
    try {
      const userId = currentUser?.id
      if (!userId) {
        toast.error('User not authenticated')
        return
      }

      // Use admin-specific storage
      const adminId = getAdminIdForStorage(currentUser)
      const sharedData = await readSharedData(adminId)
      
      // Calculate new loan and balance amounts
      const newLoanAmount = Math.max(0, (customer.loanAmount || 0) - paymentAmount)
      const newBalance = Math.max(0, (customer.balance || 0) - paymentAmount)
      const isFullyPaid = newLoanAmount === 0
      
      // Update customer loan amount AND balance
      const updatedCustomers = (sharedData.customers || []).map(c =>
        c.id === customer.id
          ? { 
              ...c, 
              loanAmount: newLoanAmount,
              balance: newBalance,
              // Clear loan dates if fully paid
              ...(isFullyPaid ? { loanDate: "", loanDueDate: "" } : {})
            }
          : c
      )

      // Update transaction payment status - mark transactions as paid in order (FIFO)
      // CRITICAL: Properly tracks partial payments using paidAmount field
      let remainingPayment = paymentAmount
      const updatedTransactions = (sharedData.transactions || []).map(t => {
        if (remainingPayment > 0 && 
            t.customerId === customer.id && 
            t.paymentMethod === 'credit' && 
            t.paymentStatus === 'pending') {
          
          const currentlyPaid = t.paidAmount || 0
          const remainingDebt = t.total - currentlyPaid
          
          if (remainingPayment >= remainingDebt) {
            // Full payment for this transaction (or remainder of partial)
            remainingPayment -= remainingDebt
            return { 
              ...t, 
              paidAmount: t.total, 
              paymentStatus: 'completed', 
              paidDate: new Date().toISOString() 
            }
          } else {
            // Partial payment - update paidAmount but keep as 'pending'
            const newPaidAmount = currentlyPaid + remainingPayment
            remainingPayment = 0
            return { 
              ...t, 
              paidAmount: newPaidAmount,
              paymentStatus: 'pending' // Still pending until fully paid
            }
          }
        }
        return t
      })

      // Get business day date from payment timestamp
      const paymentTimestamp = new Date()
      const businessDayDate = paymentTimestamp.toISOString().split('T')[0]

      // CRITICAL: Record payment transaction with ALL required fields for proper tracking
      const paymentTransaction = {
        id: crypto.randomUUID(), // MUST be UUID for Supabase compatibility
        timestamp: paymentTimestamp.toISOString(),
        businessDayDate: businessDayDate, // Required for business day filtering
        branchId: currentUser?.branchId || null, // CRITICAL: Required for branch filtering
        userId: userId,
        cashier: currentUser?.name || 'Unknown',
        cashierId: userId, // Required for cashier filtering
        customerId: customer.id,
        customerName: customer.name,
        type: 'loan_payment', // Special type to identify as customer debt payment
        items: [], // Empty items array (this is a payment, not a sale)
        itemCount: 0,
        subtotal: paymentAmount,
        discount: 0,
        discountAmount: 0,
        vatAmount: 0,
        vatRate: 0,
        amount: paymentAmount,
        total: paymentAmount,
        recordedBy: currentUser?.name || currentUser?.email || 'Unknown',
        paymentMethod: paymentMethod, // Cash or M-Pesa
        paymentStatus: 'completed',
        createdBy: userId // For accountability
      }

      // Read user-specific data for expenses
      const userData = await readData(userId)
      
      // Create income entry for loan payment (money received)
      const incomeEntry = {
        id: `INC-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
        date: new Date().toISOString(),
        category: 'Loan Repayment',
        description: `Loan payment from ${customer.name} via ${paymentMethod === 'mpesa' ? 'M-Pesa' : 'Cash'}`,
        amount: paymentAmount,
        paymentMethod: paymentMethod === 'mpesa' ? 'M-Pesa' : 'Cash',
        notes: `Customer loan payment - ${isFullyPaid ? 'Fully paid' : `Remaining: ${BUSINESS_INFO.currency} ${newLoanAmount.toLocaleString()}`}`,
        customerId: customer.id,
        createdBy: userId,
        type: 'income' // Mark as income to distinguish from expenses
      }
      
      // Update expenses array with the income entry
      const updatedExpenses = [...(userData.expenses || []), incomeEntry]

      // Save to admin-specific storage
      await writeSharedData({
        ...sharedData,
        customers: updatedCustomers,
        transactions: [...updatedTransactions, paymentTransaction]
      }, adminId)
      
      // Save income entry to user-specific storage
      await writeData({
        ...userData,
        expenses: updatedExpenses
      }, userId)

      const updatedCustomer = updatedCustomers.find(c => c.id === customer.id)
      onBalanceUpdate(updatedCustomer)
      setShowPaymentModal(false)
      toast.success(`Payment of ${BUSINESS_INFO.currency} ${paymentAmount.toLocaleString()} recorded successfully!`)
      onClose()
    } catch (error) {
      console.error('Error recording payment:', error)
      toast.error('Failed to record payment')
    }
  }

  const creditTransactions = transactions.filter(t => t.paymentMethod === 'credit')
  const totalCreditSales = creditTransactions.reduce((sum, t) => sum + (t.total || 0), 0)

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm overflow-y-auto">
      <div className="bg-card rounded-lg shadow-2xl max-w-2xl w-full p-6 border-2 border-border my-8">
        <h2 className="text-2xl font-bold text-foreground mb-2">Customer Details</h2>
        <p className="text-sm text-muted-foreground mb-6">{customer.name}</p>

        {/* Customer Info */}
        <div className="bg-muted/30 rounded-lg p-4 mb-6 space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-muted-foreground">Phone:</span>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-foreground">📞 {customer.phone || 'N/A'}</span>
              {customer.phone && (
                <a 
                  href={`tel:${customer.phone}`}
                  className="px-2 py-1 bg-primary/10 hover:bg-primary/20 text-primary rounded text-xs font-semibold"
                >
                  Call
                </a>
              )}
            </div>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Address:</span>
            <span className="font-semibold text-foreground">{customer.address || 'N/A'}</span>
          </div>
          
          {/* Credit Limit */}
          {customer.creditLimit > 0 && (
            <>
              <div className="flex justify-between pt-2 border-t border-border">
                <span className="text-muted-foreground">Credit Limit:</span>
                <span className="font-semibold text-primary">{BUSINESS_INFO.currency} {(customer.creditLimit || 0).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Current Balance:</span>
                <span className={`font-semibold ${customer.balance > 0 ? 'text-destructive' : 'text-success'}`}>
                  {BUSINESS_INFO.currency} {(customer.balance || 0).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Available Credit:</span>
                <span className="font-bold text-success">
                  {BUSINESS_INFO.currency} {(customer.creditLimit - (customer.balance || 0)).toLocaleString()}
                </span>
              </div>
            </>
          )}
          
          {/* Special Pricing */}
          {customer.specialPricing && customer.discountRate > 0 && (
            <div className="flex justify-between pt-2 border-t border-border bg-green-50 dark:bg-green-950/30 rounded px-2 py-1">
              <span className="text-green-700 dark:text-green-300 font-medium">💰 Special Pricing:</span>
              <span className="font-bold text-green-700 dark:text-green-300">{customer.discountRate}% Discount</span>
            </div>
          )}
          
          <div className="flex justify-between pt-2 border-t border-border">
            <span className="text-muted-foreground">Loan Amount:</span>
            <span className={`font-bold text-lg ${customer.loanAmount > 0 ? 'text-destructive' : 'text-success'}`}>
              {BUSINESS_INFO.currency} {(customer.loanAmount || 0).toLocaleString()}
            </span>
          </div>
          {customer.loanAmount > 0 && (
            <>
              {customer.loanDate && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Loan Date:</span>
                  <span className="font-semibold text-foreground">{new Date(customer.loanDate).toLocaleDateString()}</span>
                </div>
              )}
              {customer.loanDueDate && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Payment Due:</span>
                  <span className={`font-semibold ${
                    new Date(customer.loanDueDate) < new Date() ? 'text-destructive' :
                    new Date(customer.loanDueDate).toISOString().split('T')[0] === new Date().toISOString().split('T')[0] ? 'text-yellow-600' :
                    'text-foreground'
                  }`}>
                    {new Date(customer.loanDueDate).toLocaleDateString()}
                    {new Date(customer.loanDueDate) < new Date() && ' ⚠️ Overdue'}
                    {new Date(customer.loanDueDate).toISOString().split('T')[0] === new Date().toISOString().split('T')[0] && ' 📅 Today'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Payment Button */}
        {customer.loanAmount > 0 && (
          <button
            onClick={() => setShowPaymentModal(true)}
            className="w-full px-4 py-2.5 bg-success hover:bg-success/90 text-white font-semibold rounded-lg transition-colors shadow-lg mb-6"
          >
            💰 Record Loan Payment
          </button>
        )}

        {/* Loan Payment History */}
        <div className="mb-6">
          <h3 className="text-lg font-semibold text-foreground mb-3">Loan Payment History</h3>
          {transactions.filter(t => t.type === 'loan_payment').length > 0 ? (
            <div className="space-y-2">
              {transactions
                .filter(t => t.type === 'loan_payment')
                .sort((a, b) => new Date(getTransactionTimestamp(b) || 0) - new Date(getTransactionTimestamp(a) || 0))
                .map((payment) => (
                  <div key={payment.id} className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-lg p-3">
                    <div className="flex justify-between items-center">
                      <div>
                        <div className="font-semibold text-foreground">
                          {new Date(getTransactionTimestamp(payment) || 0).toLocaleDateString()} {new Date(getTransactionTimestamp(payment) || 0).toLocaleTimeString()}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Recorded by: {payment.recordedBy || 'Unknown'}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-lg text-green-600 dark:text-green-400">
                          {BUSINESS_INFO.currency} {(payment.amount || 0).toLocaleString()}
                        </div>
                        <div className="text-xs text-muted-foreground">Payment</div>
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          ) : (
            <div className="bg-muted/30 rounded-lg p-4 text-center text-muted-foreground">
              No loan payments recorded yet
            </div>
          )}
        </div>

        {/* Purchase History */}
        <div className="mb-6">
          <h3 className="text-lg font-semibold text-foreground mb-3">Purchase History on Credit</h3>
          <div className="bg-muted/30 rounded-lg p-4">
            <div className="flex justify-between mb-2">
              <span className="text-muted-foreground">Total Credit Purchases:</span>
              <span className="font-semibold text-foreground">{creditTransactions.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Amount:</span>
              <span className="font-semibold text-primary">{BUSINESS_INFO.currency} {totalCreditSales.toLocaleString()}</span>
            </div>
          </div>

          {creditTransactions.length > 0 && (
            <div className="mt-4 max-h-80 overflow-y-auto">
              <div className="space-y-3">
                {creditTransactions.map((t) => (
                  <div key={t.id} className="bg-card border border-border rounded-lg p-3">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <div className="font-semibold text-foreground">
                          {new Date(getTransactionTimestamp(t) || 0).toLocaleDateString()} {new Date(getTransactionTimestamp(t) || 0).toLocaleTimeString()}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Transaction ID: {t.id}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-lg text-primary">{BUSINESS_INFO.currency} {(t.total || 0).toLocaleString()}</div>
                        <div className="text-xs text-muted-foreground">Credit Sale</div>
                      </div>
                    </div>
                    
                    {/* Itemized List */}
                    {t.items && t.items.length > 0 && (
                      <div className="mt-2 border-t border-border pt-2">
                        <div className="text-xs font-semibold text-muted-foreground mb-2">Items Purchased:</div>
                        <div className="space-y-1">
                          {t.items.map((item, idx) => (
                            <div key={idx} className="flex justify-between text-sm bg-muted/20 rounded px-2 py-1">
                              <div className="flex-1">
                                <span className="font-medium text-foreground">{item.name}</span>
                                <span className="text-muted-foreground ml-2">({item.sku})</span>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="text-muted-foreground">Qty: {item.quantity}</span>
                                <span className="text-muted-foreground">@ {BUSINESS_INFO.currency} {(item.price || 0).toLocaleString()}</span>
                                <span className="font-semibold text-foreground">
                                  {BUSINESS_INFO.currency} {((item.quantity || 0) * (item.price || 0)).toLocaleString()}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                        
                        {/* Transaction Summary */}
                        <div className="mt-2 pt-2 border-t border-border space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Subtotal:</span>
                            <span className="font-medium">{BUSINESS_INFO.currency} {(t.subtotal || t.total || 0).toLocaleString()}</span>
                          </div>
                          {(t.discountAmount || 0) > 0 && (
                            <div className="flex justify-between text-xs">
                              <span className="text-muted-foreground">Discount ({t.discount || 0}%):</span>
                              <span className="font-medium text-destructive">-{BUSINESS_INFO.currency} {(t.discountAmount || 0).toLocaleString()}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-sm font-bold pt-1 border-t border-border">
                            <span className="text-foreground">Total:</span>
                            <span className="text-primary">{BUSINESS_INFO.currency} {(t.total || 0).toLocaleString()}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Close Button */}
        <button
          onClick={onClose}
          className="w-full px-4 py-2.5 border-2 border-border text-foreground font-semibold rounded-lg hover:bg-muted transition-colors"
        >
          Close
        </button>

        {/* Payment Modal */}
        {showPaymentModal && (
          <PaymentModal
            customer={customer}
            onRecord={handleRecordPayment}
            onClose={() => setShowPaymentModal(false)}
          />
        )}
      </div>
    </div>
  )
}

// Payment Modal Component
function PaymentModal({ customer, onRecord, onClose }) {
  const [paymentAmount, setPaymentAmount] = useState(customer.loanAmount || 0)
  const [paymentMethod, setPaymentMethod] = useState('cash')

  const handleSubmit = (e) => {
    e.preventDefault()
    if (paymentAmount <= 0) {
      toast.error('Payment amount must be greater than 0')
      return
    }
    if (paymentAmount > customer.loanAmount) {
      toast.error(`Payment amount cannot exceed loan amount of ${BUSINESS_INFO.currency} ${(customer.loanAmount || 0).toLocaleString()}`)
      return
    }
    onRecord(paymentAmount, paymentMethod)
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-60 backdrop-blur-sm">
      <div className="bg-card rounded-lg shadow-2xl max-w-md w-full p-6 border-2 border-border">
        <h2 className="text-2xl font-bold text-foreground mb-2">Record Loan Payment</h2>
        <p className="text-sm text-muted-foreground mb-6">
          Customer: <span className="font-semibold text-foreground">{customer.name}</span>
          <br />
          Loan Amount: <span className="font-semibold text-destructive">{BUSINESS_INFO.currency} {(customer.loanAmount || 0).toLocaleString()}</span>
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Payment Amount ({BUSINESS_INFO.currency})</label>
            <input
              type="number"
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(Number.parseFloat(e.target.value) || 0)}
              className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              min="0"
              step="0.01"
              required
            />
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => setPaymentAmount(customer.loanAmount / 2)}
                className="text-xs px-3 py-1 bg-muted hover:bg-muted/80 rounded-lg"
              >
                50%
              </button>
              <button
                type="button"
                onClick={() => setPaymentAmount(customer.loanAmount)}
                className="text-xs px-3 py-1 bg-muted hover:bg-muted/80 rounded-lg"
              >
                Full Payment
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">Payment Method</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`px-4 py-3 rounded-lg font-semibold transition-all ${
                  paymentMethod === 'cash'
                    ? 'bg-green-500 text-white shadow-lg'
                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                }`}
              >
                💵 Cash
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('mpesa')}
                className={`px-4 py-3 rounded-lg font-semibold transition-all ${
                  paymentMethod === 'mpesa'
                    ? 'bg-green-500 text-white shadow-lg'
                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                }`}
              >
                📱 M-Pesa
              </button>
            </div>
          </div>

          {paymentAmount > 0 && (
            <div className="bg-muted/30 rounded-lg p-4">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Remaining Loan:</span>
                <span className="font-bold text-lg text-primary">
                  {BUSINESS_INFO.currency} {((customer.loanAmount || 0) - paymentAmount).toLocaleString()}
                </span>
              </div>
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border-2 border-border text-foreground font-semibold rounded-lg hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2.5 bg-success hover:bg-success/90 text-white font-semibold rounded-lg transition-colors shadow-lg"
            >
              Record Payment
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
