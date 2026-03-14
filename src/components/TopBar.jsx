import OnlineStatus from "./OnlineStatus"
import SubscriptionBadge, { RealtimeSyncStatus } from "./SubscriptionBadge"
import { loadSession } from "../utils/session"

export default function TopBar({ title, subtitle, actions }) {
  // Get current user from session for subscription display
  const session = loadSession()
  const currentUser = session?.user

  return (
    <div className="bg-linear-to-r from-[#F5F1E8] via-[#F5F5DC] to-[#F5F1E8] dark:from-[#1a0f0a] dark:via-[#2C1810] dark:to-[#1a0f0a] border-b-2 border-[#D4AF37]/30 shadow-xl backdrop-blur-sm">
      <div className="px-8 py-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 rounded-full bg-white flex items-center justify-center shadow-xl ring-4 ring-[#D4AF37] hover:ring-[#F4D03F] transition-all p-2">
            <img 
              src="/dkposlogo.png" 
              alt="DK POS" 
              className="h-full w-full object-contain"
              onError={(e) => {
                e.target.src = '/dkposlogo.png'
              }}
            />
          </div>
          <div className="h-12 w-1 bg-linear-to-b from-[#6B0F1A] to-[#D4AF37] rounded-full shadow-lg"></div>
          <div>
            <h1 className="text-3xl font-bold bg-linear-to-r from-[#6B0F1A] to-[#8B1E2A] bg-clip-text text-transparent dark:from-[#D4AF37] dark:to-[#F4D03F] tracking-tight">{title}</h1>
            {subtitle && (
              <p className="text-[#6B0F1A] dark:text-[#D4AF37] mt-1 text-base font-medium flex items-center gap-2">
                <span className="inline-block w-2 h-2 bg-[#D4AF37] rounded-full animate-pulse shadow-lg"></span>
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-4 items-center">
          {/* Subscription Tier Badge */}
          {currentUser && <SubscriptionBadge user={currentUser} size="sm" />}
          
          {/* Real-time Sync Status */}
          {currentUser && <RealtimeSyncStatus user={currentUser} />}
          
          <OnlineStatus />
          {actions && (
            <div className="flex gap-3 items-center">
              {actions}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
