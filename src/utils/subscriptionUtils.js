/**
 * Subscription & Feature Management Utilities
 * Handles checking user subscriptions and feature access
 */

/**
 * Check if user has realtime sync access
 * @param {Object} user - User object with subscription info
 * @returns {boolean}
 */
export function hasRealtimeAccess(user) {
  if (!user) return false;
  const realtimeFlag = user.has_realtime_access ?? user.hasRealtimeAccess;

  // Primary entitlement flag
  if (realtimeFlag === true || realtimeFlag === 'true') return true;

  // Fallback for stale session payloads where feature flags may be missing
  if (user.is_super_admin === true || user.isSuperAdmin === true) return true;
  if (user.subscription_tier === 'premium' || user.subscriptionTier === 'premium') return true;

  return false;
}

/**
 * Check if user has unlimited branches
 * @param {Object} user - User object with subscription info
 * @returns {boolean}
 */
export function hasUnlimitedBranches(user) {
  if (!user) return false;
  return user.has_unlimited_branches === true;
}

/**
 * Check if user is super admin
 * @param {Object} user - User object with subscription info
 * @returns {boolean}
 */
export function isSuperAdmin(user) {
  if (!user) return false;
  return user.is_super_admin === true;
}

/**
 * Get the maximum number of branches a user can create
 * @param {Object} user - User object with subscription info
 * @returns {number}
 */
export function getMaxBranches(user) {
  if (!user) return 2;
  if (user.has_unlimited_branches) return Infinity;
  return user.max_branches || 2;
}

/**
 * Check if user can create more branches
 * @param {Object} user - User object with subscription info
 * @param {number} currentBranchCount - Current number of branches
 * @returns {boolean}
 */
export function canCreateBranch(user, currentBranchCount) {
  const maxBranches = getMaxBranches(user);
  return currentBranchCount < maxBranches;
}

/**
 * Get user's subscription tier display name
 * @param {Object} user - User object with subscription info
 * @returns {string}
 */
export function getSubscriptionTier(user) {
  if (!user) return 'Standard';
  return user.subscription_tier === 'premium' ? 'Premium' : 'Standard';
}

/**
 * Get user's feature list
 * @param {Object} user - User object with subscription info
 * @returns {Object}
 */
export function getUserFeatures(user) {
  return {
    realtimeSync: hasRealtimeAccess(user),
    unlimitedBranches: hasUnlimitedBranches(user),
    maxBranches: getMaxBranches(user),
    tier: getSubscriptionTier(user),
  };
}

/**
 * Determine storage mode based on user subscription
 * @param {Object} user - User object with subscription info
 * @returns {'supabase'|'indexeddb'|'hybrid'}
 */
export function getStorageMode(user) {
  if (hasRealtimeAccess(user)) {
    return 'hybrid'; // Both Supabase and IndexedDB
  }
  return 'indexeddb'; // Local only
}

/**
 * Get subscription status badge info
 * @param {Object} user - User object with subscription info
 * @returns {Object} Badge color and text
 */
export function getSubscriptionBadge(user) {
  const features = getUserFeatures(user);
  
  if (features.realtimeSync && features.unlimitedBranches) {
    return { color: 'green', text: 'Premium Plus', icon: '🌟' };
  }
  
  if (features.realtimeSync) {
    return { color: 'blue', text: 'Realtime', icon: '☁️' };
  }
  
  if (features.unlimitedBranches) {
    return { color: 'purple', text: 'Multi-Branch', icon: '🏢' };
  }
  
  return { color: 'gray', text: 'Standard', icon: '📱' };
}

/**
 * Check if a feature is available for the user
 * @param {Object} user - User object with subscription info
 * @param {string} featureName - Feature to check ('realtime', 'branches', etc.)
 * @returns {boolean}
 */
export function hasFeature(user, featureName) {
  const features = getUserFeatures(user);
  
  switch (featureName) {
    case 'realtime':
    case 'realtimeSync':
      return features.realtimeSync;
    case 'unlimited_branches':
    case 'unlimitedBranches':
      return features.unlimitedBranches;
    default:
      return false;
  }
}

/**
 * Get upgrade message for a feature
 * @param {string} featureName - Feature name
 * @returns {string}
 */
export function getUpgradeMessage(featureName) {
  const messages = {
    realtime: 'Upgrade to enable cloud sync and remote monitoring across all devices.',
    branches: 'Upgrade to create unlimited branches for your business.',
    default: 'Upgrade to unlock premium features.',
  };
  
  return messages[featureName] || messages.default;
}
