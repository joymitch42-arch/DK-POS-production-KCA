/**
 * RequireActiveShift - Guard component for POS access
 * 
 * Prevents cashiers from accessing the POS system without an active shift.
 * Redirects to cashier dashboard with a prompt to start their shift.
 */

import { useState, useEffect } from "react"
import { getActiveCashierShift } from "../utils/cashierSessions"

export default function RequireActiveShift({ currentUser, children, onRedirect }) {
  const [hasActiveShift, setHasActiveShift] = useState(null) // null = loading, true/false = result
  const [isChecking, setIsChecking] = useState(true)

  useEffect(() => {
    const checkShiftStatus = async () => {
      if (!currentUser) {
        setHasActiveShift(false)
        setIsChecking(false)
        return
      }

      // Only cashiers need shift validation
      if (currentUser.role !== 'cashier') {
        setHasActiveShift(true)
        setIsChecking(false)
        return
      }

      try {
        const result = await getActiveCashierShift(currentUser)
        const hasShift = result.success && result.shift !== null
        setHasActiveShift(hasShift)
        
        if (!hasShift) {
          console.log('🚫 No active shift found - redirecting to dashboard')
          // Redirect to cashier dashboard after a brief moment to show message
          setTimeout(() => {
            if (onRedirect) {
              onRedirect('cashier-dashboard')
            }
          }, 1500)
        }
      } catch (error) {
        console.error('Error checking shift status:', error)
        setHasActiveShift(false)
      } finally {
        setIsChecking(false)
      }
    }

    checkShiftStatus()
  }, [currentUser, onRedirect])

  // Loading state
  if (isChecking) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="text-center space-y-4">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#6B0F1A] mx-auto"></div>
          <p className="text-muted-foreground">Checking shift status...</p>
        </div>
      </div>
    )
  }

  // No active shift - show message before redirect
  if (!hasActiveShift && currentUser?.role === 'cashier') {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="max-w-md mx-auto p-8 bg-card border-2 border-destructive rounded-lg shadow-lg space-y-4 text-center">
          <div className="w-16 h-16 mx-auto bg-destructive/10 rounded-full flex items-center justify-center">
            <svg 
              className="w-8 h-8 text-destructive" 
              fill="none" 
              stroke="currentColor" 
              viewBox="0 0 24 24"
            >
              <path 
                strokeLinecap="round" 
                strokeLinejoin="round" 
                strokeWidth={2} 
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" 
              />
            </svg>
          </div>
          <h2 className="text-2xl font-bold text-foreground">Shift Required</h2>
          <p className="text-muted-foreground">
            You must start your shift before accessing the POS system.
          </p>
          <p className="text-sm text-muted-foreground">
            Redirecting to dashboard...
          </p>
        </div>
      </div>
    )
  }

  // Has active shift or not a cashier - render children
  return <>{children}</>
}
