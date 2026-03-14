/**
 * Branch Selector Component
 * Dropdown for admin to filter views by branch
 */

import React from 'react'
import { Building2, ChevronDown } from 'lucide-react'
import { useBranchContext } from '../contexts/BranchContext'

/**
 * Branch Selector Dropdown
 * Only visible to admin users
 */
export const BranchSelector = ({ className = '', showLabel = true }) => {
  const {
    branches,
    selectedBranchId,
    selectBranch,
    isAdmin,
    loading,
  } = useBranchContext()
  
  // Only show for admin
  if (!isAdmin) return null
  
  return (
    <div className={`branch-selector ${className}`}>
      {showLabel && (
        <label className="branch-selector-label">
          <Building2 size={16} />
          <span>Branch</span>
        </label>
      )}
      <div className="branch-selector-dropdown">
        <select
          value={selectedBranchId || ''}
          onChange={(e) => selectBranch(e.target.value || null)}
          disabled={loading}
          className="branch-select"
        >
          <option value="">All Branches</option>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </select>
        <ChevronDown size={16} className="select-icon" />
      </div>
      
      <style>{`
        .branch-selector {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        
        .branch-selector-label {
          display: flex;
          align-items: center;
          gap: 4px;
          font-size: 14px;
          font-weight: 600;
          color: #111827;
          opacity: 1;
        }
        
        .branch-selector-dropdown {
          position: relative;
          display: inline-block;
        }
        
        .branch-select {
          appearance: none;
          background: white;
          border: 2px solid #9ca3af;
          border-radius: 6px;
          padding: 8px 32px 8px 12px;
          font-size: 14px;
          color: #111827;
          cursor: pointer;
          min-width: 180px;
          transition: border-color 0.2s, box-shadow 0.2s;
        }
        
        .branch-select:hover {
          border-color: #6b7280;
        }
        
        .branch-select:focus {
          outline: none;
          border-color: #D4AF37;
          box-shadow: 0 0 0 3px rgba(212, 175, 55, 0.2);
        }
        
        .branch-select:disabled {
          background: #f3f4f6;
          cursor: not-allowed;
        }
        
        .select-icon {
          position: absolute;
          right: 10px;
          top: 50%;
          transform: translateY(-50%);
          pointer-events: none;
          color: #374151;
        }
        
        /* Dark mode support */
        @media (prefers-color-scheme: dark) {
          .branch-selector-label {
            color: #e5e7eb;
          }
          
          .branch-select {
            background: #374151;
            border-color: #4b5563;
            color: #e5e7eb;
          }
          
          .branch-select:hover {
            border-color: #6b7280;
          }
          
          .select-icon {
            color: #9ca3af;
          }
        }
      `}</style>
    </div>
  )
}

/**
 * Compact Branch Badge
 * Shows current branch name for non-admin users
 */
export const BranchBadge = ({ className = '' }) => {
  const { currentBranch, userBranchId, isAdmin, getBranchById } = useBranchContext()
  
  // Admin doesn't need a badge
  if (isAdmin) return null
  
  const branch = currentBranch || (userBranchId ? getBranchById(userBranchId) : null)
  
  if (!branch) return null
  
  return (
    <div className={`branch-badge ${className}`}>
      <Building2 size={14} />
      <span>{branch.name}</span>
      
      <style>{`
        .branch-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          background: #e0f2fe;
          color: #0369a1;
          border-radius: 16px;
          font-size: 12px;
          font-weight: 500;
        }
        
        @media (prefers-color-scheme: dark) {
          .branch-badge {
            background: #0c4a6e;
            color: #7dd3fc;
          }
        }
      `}</style>
    </div>
  )
}

/**
 * Branch Filter Header
 * Combined selector and info for page headers
 */
export const BranchFilterHeader = ({ title, className = '' }) => {
  const { isAdmin, branches, currentBranch, userBranchId, getBranchById } = useBranchContext()
  
  const userBranch = userBranchId ? getBranchById(userBranchId) : null
  
  return (
    <div className={`branch-filter-header ${className}`}>
      <h1 className="page-title">{title}</h1>
      
      {isAdmin ? (
        <BranchSelector showLabel={true} />
      ) : userBranch ? (
        <BranchBadge />
      ) : null}
      
      <style>{`
        .branch-filter-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 16px;
          margin-bottom: 24px;
        }
        
        .page-title {
          font-size: 24px;
          font-weight: 600;
          color: #111827;
          margin: 0;
        }
        
        @media (max-width: 640px) {
          .branch-filter-header {
            flex-direction: column;
            align-items: flex-start;
          }
        }
        
        @media (prefers-color-scheme: dark) {
          .page-title {
            color: #f9fafb;
          }
        }
      `}</style>
    </div>
  )
}

export default BranchSelector
