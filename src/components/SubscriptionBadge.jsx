import React from 'react';
import { Crown, Zap } from 'lucide-react';
import { getSubscriptionTier, hasRealtimeAccess, hasUnlimitedBranches, getMaxBranches } from '../utils/subscriptionUtils';

/**
 * Subscription Tier Badge Component
 * Displays user's subscription tier with visual indicator
 */
export default function SubscriptionBadge({ user, showDetails = false, size = 'md' }) {
  if (!user) return null;

  const tier = getSubscriptionTier(user);
  const isPremium = tier === 'Premium';
  const realtimeEnabled = hasRealtimeAccess(user);
  const unlimitedBranches = hasUnlimitedBranches(user);
  const maxBranches = getMaxBranches(user);

  // Size variants
  const sizeClasses = {
    sm: 'px-2 py-0.5 text-xs',
    md: 'px-3 py-1 text-sm',
    lg: 'px-4 py-1.5 text-base',
  };

  const iconSizes = {
    sm: 12,
    md: 14,
    lg: 16,
  };

  const badgeClasses = isPremium
    ? 'bg-gradient-to-r from-yellow-400 to-yellow-600 text-black border-yellow-700'
    : 'bg-gradient-to-r from-gray-600 to-gray-700 text-white border-gray-800';

  return (
    <div className="inline-flex items-center gap-2">
      {/* Main Tier Badge */}
      <span
        className={`
          ${sizeClasses[size]}
          ${badgeClasses}
          rounded-full font-semibold tracking-wide
          border shadow-lg flex items-center gap-1.5
          transition-all hover:scale-105
        `}
        title={`Subscription Tier: ${tier}`}
      >
        {isPremium ? (
          <Crown size={iconSizes[size]} className="text-black" />
        ) : (
          <Zap size={iconSizes[size]} className="text-white" />
        )}
        {tier}
      </span>

      {/* Details (optional) */}
      {showDetails && (
        <div className="flex flex-col gap-0.5 text-xs text-gray-600 dark:text-gray-400">
          <div className="flex items-center gap-1">
            <span className={realtimeEnabled ? 'text-green-600' : 'text-gray-400'}>
              {realtimeEnabled ? '✓' : '✗'}
            </span>
            <span>Real-time Sync</span>
          </div>
          <div className="flex items-center gap-1">
            <span className={unlimitedBranches ? 'text-green-600' : 'text-gray-400'}>
              {unlimitedBranches ? '✓' : '✗'}
            </span>
            <span>
              {unlimitedBranches ? 'Unlimited' : `Max ${maxBranches}`} Branches
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Subscription Feature Lock Component  
 * Shows when a feature is locked behind Premium tier
 */
export function FeatureLock({ feature, message, onUpgrade }) {
  return (
    <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 border-2 border-yellow-200 dark:border-yellow-700 rounded-lg">
      <div className="flex items-start gap-3">
        <div className="shrink-0 w-10 h-10 bg-yellow-100 dark:bg-yellow-800 rounded-full flex items-center justify-center">
          <Crown className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
        </div>
        <div className="flex-1">
          <h4 className="text-sm font-semibold text-yellow-900 dark:text-yellow-100 mb-1">
            Premium Feature: {feature}
          </h4>
          <p className="text-sm text-yellow-800 dark:text-yellow-200 mb-3">
            {message || `${feature} is available in the Premium tier.`}
          </p>
          {onUpgrade && (
            <button
              onClick={onUpgrade}
              className="px-4 py-2 bg-linear-to-r from-yellow-400 to-yellow-600 text-black font-medium rounded-lg hover:from-yellow-500 hover:to-yellow-700 transition-all shadow-md hover:shadow-lg"
            >
              <Crown className="w-4 h-4 inline-block mr-2" />
              Upgrade to Premium
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Branch Limit Warning Component
 * Shows when user is approaching or has reached branch limit
 */
export function BranchLimitWarning({ user, currentBranchCount, onUpgrade }) {
  if (!user) return null;

  const maxBranches = getMaxBranches(user);
  const unlimited = hasUnlimitedBranches(user);
  
  if (unlimited) return null; // Premium users have no limit

  const isAtLimit = currentBranchCount >= maxBranches;
  const isNearLimit = currentBranchCount === maxBranches - 1;

  if (!isAtLimit && !isNearLimit) return null;

  return (
    <div
      className={`p-4 border-2 rounded-lg ${
        isAtLimit
          ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-700'
          : 'bg-orange-50 dark:bg-orange-900/20 border-orange-200 dark:border-orange-700'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${
            isAtLimit
              ? 'bg-red-100 dark:bg-red-800'
              : 'bg-orange-100 dark:bg-orange-800'
          }`}
        >
          <span className="text-2xl">{isAtLimit ? '⛔' : '⚠️'}</span>
        </div>
        <div className="flex-1">
          <h4
            className={`text-sm font-semibold mb-1 ${
              isAtLimit
                ? 'text-red-900 dark:text-red-100'
                : 'text-orange-900 dark:text-orange-100'
            }`}
          >
            {isAtLimit ? 'Branch Limit Reached' : 'Approaching Branch Limit'}
          </h4>
          <p
            className={`text-sm mb-3 ${
              isAtLimit
                ? 'text-red-800 dark:text-red-200'
                : 'text-orange-800 dark:text-orange-200'
            }`}
          >
            {isAtLimit
              ? `You've reached the maximum of ${maxBranches} branches for the Standard tier.`
              : `You have ${currentBranchCount} of ${maxBranches} branches. Upgrade for unlimited branches.`}
          </p>
          {onUpgrade && (
            <button
              onClick={onUpgrade}
              className="px-4 py-2 bg-linear-to-r from-yellow-400 to-yellow-600 text-black font-medium rounded-lg hover:from-yellow-500 hover:to-yellow-700 transition-all shadow-md hover:shadow-lg"
            >
              <Crown className="w-4 h-4 inline-block mr-2" />
              Upgrade for Unlimited Branches
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Realtime Sync Status Indicator
 * Shows if real-time sync is enabled/disabled
 */
export function RealtimeSyncStatus({ user }) {
  if (!user) return null;

  const enabled = hasRealtimeAccess(user);

  return (
    <div
      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium ${
        enabled
          ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border border-green-300 dark:border-green-700'
          : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border border-gray-300 dark:border-gray-700'
      }`}
      title={enabled ? 'Real-time sync enabled' : 'Offline-first mode (Standard tier)'}
    >
      <div className={`w-2 h-2 rounded-full ${enabled ? 'bg-green-500 animate-pulse' : 'bg-gray-400'}`}></div>
      <span>{enabled ? 'Real-time Sync' : 'Local Mode'}</span>
    </div>
  );
}
