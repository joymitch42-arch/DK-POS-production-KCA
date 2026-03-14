import React, { useState } from 'react';
import { X, Save, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { refreshUserSession, cascadeSubscriptionUpdate } from '../utils/auth';
import { loadSession, saveSession } from '../utils/session';
import { stopRealtimeSync, initializeRealtimeSync } from '../lib/realtimeSync';
import { promptAndMigrate } from '../utils/migrationUtils';

/**
 * Subscription Manager Modal
 * Edit subscription and feature settings for a user
 */
export default function SubscriptionManager({ user, onClose, onSave, currentUser }) {
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    has_realtime_access: user.has_realtime_access || false,
    has_unlimited_branches: user.has_unlimited_branches || false,
    max_branches: user.max_branches || 2,
    subscription_tier: user.subscription_tier || 'standard',
    subscription_notes: user.subscription_notes || '',
    // Business details
    business_name: user.business_name || '',
    business_location: user.business_location || '',
    business_address: user.business_address || '',
    business_city: user.business_city || '',
    business_country: user.business_country || 'Kenya',
    phone: user.phone || '',
  });

  const handleToggle = (field) => {
    setFormData(prev => ({
      ...prev,
      [field]: !prev[field],
    }));
  };

  const handleChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSave = async () => {
    // Detect if this is a downgrade (premium → standard)
    const isDowngrade = user.has_realtime_access && !formData.has_realtime_access;
    
    // Warn about downgrade implications
    if (isDowngrade && user.role === 'admin') {
      const confirmDowngrade = window.confirm(
        `⚠️ DOWNGRADE WARNING\n\n` +
        `You are downgrading ${user.email} from Premium to Standard tier.\n\n` +
        `This will:\n` +
        `✗ Disable real-time Supabase sync\n` +
        `✗ Disable remote data access\n` +
        `✗ Apply to ALL users under this admin (${user.email})\n` +
        `✗ Stop real-time collaboration\n` +
        `✓ Keep existing data in Supabase (no data loss)\n` +
        `✓ Data will be saved to IndexedDB only\n\n` +
        `Are you sure you want to continue?`
      );
      
      if (!confirmDowngrade) {
        setSaving(false);
        return;
      }
    }
    
    setSaving(true);
    try {
      // Prepare update data (only subscription fields, not business details)
      const updateData = {
        has_realtime_access: formData.has_realtime_access,
        has_unlimited_branches: formData.has_unlimited_branches,
        max_branches: formData.has_unlimited_branches ? 999 : formData.max_branches,
        subscription_tier: (formData.has_realtime_access || formData.has_unlimited_branches) ? 'premium' : 'standard',
        subscription_notes: formData.subscription_notes.trim(),
        phone: formData.phone.trim(),
      };

      // Update realtime timestamps
      if (formData.has_realtime_access && !user.has_realtime_access) {
        updateData.realtime_enabled_at = new Date().toISOString();
        updateData.realtime_disabled_at = null;
      } else if (!formData.has_realtime_access && user.has_realtime_access) {
        updateData.realtime_disabled_at = new Date().toISOString();
        // Also clear realtime_enabled_at on downgrade for clarity
        updateData.realtime_enabled_at = null;
      }

      // Update user
      const { error: updateError } = await supabase
        .from('users')
        .update(updateData)
        .eq('id', user.id);

      if (updateError) throw updateError;

      // Log the subscription change
      const changes = [];
      if (formData.has_realtime_access !== user.has_realtime_access) {
        changes.push({
          change_type: formData.has_realtime_access ? 'enable_realtime' : 'disable_realtime',
          old_value: { has_realtime_access: user.has_realtime_access },
          new_value: { has_realtime_access: formData.has_realtime_access },
        });
      }
      if (formData.has_unlimited_branches !== user.has_unlimited_branches) {
        changes.push({
          change_type: formData.has_unlimited_branches ? 'enable_unlimited_branches' : 'disable_unlimited_branches',
          old_value: { has_unlimited_branches: user.has_unlimited_branches, max_branches: user.max_branches },
          new_value: { has_unlimited_branches: formData.has_unlimited_branches, max_branches: updateData.max_branches },
        });
      }

      // Insert subscription logs
      for (const change of changes) {
        await supabase.from('subscription_log').insert({
          user_id: user.id,
          admin_id: user.admin_id,
          change_type: change.change_type,
          old_value: change.old_value,
          new_value: change.new_value,
          changed_by: currentUser.id,
          changed_by_email: currentUser.email,
          notes: formData.subscription_notes.trim(),
        });
      }

      // CRITICAL FIX: Refresh session if we're updating the current user's subscription
      const session = loadSession();
      if (session && session.user && session.user.id === user.id) {
        console.log('🔄 Refreshing current user session after subscription update...');
        const refreshedUser = await refreshUserSession(user.id);
        if (refreshedUser) {
          // Update the session with fresh subscription data
          session.user = refreshedUser;
          saveSession(session.userRole, session.currentPage, refreshedUser);
          console.log('✅ Session refreshed with new subscription:', {
            has_realtime_access: refreshedUser.has_realtime_access,
            subscription_tier: refreshedUser.subscription_tier
          });
          
          // CRITICAL: If downgraded to standard, stop real-time sync immediately
          if (isDowngrade) {
            console.log('🛑 Downgrade detected - stopping real-time sync...');
            try {
              stopRealtimeSync();
              console.log('✅ Real-time sync stopped (now in IndexedDB-only mode)');
            } catch (stopError) {
              console.warn('⚠️ Error stopping real-time sync:', stopError);
            }
          } else if (formData.has_realtime_access && !user.has_realtime_access) {
            // CRITICAL: If upgraded to premium, reinitialize real-time sync
            console.log('🚀 Upgrade detected - reinitializing real-time sync...');
            try {
              initializeRealtimeSync(true); // Force reinit with fresh session
              console.log('✅ Real-time sync reinitialized (Premium features now active)');
            } catch (initError) {
              console.warn('⚠️ Error initializing real-time sync:', initError);
            }
          }
        }
      }

      // CRITICAL FIX: If this is an admin, cascade subscription update to all their users
      if (user.role === 'admin') {
        const action = isDowngrade ? 'downgrade' : 'upgrade';
        console.log(`🔄 Cascading subscription ${action} to all users under admin:`, user.email);
        const cascadeResult = await cascadeSubscriptionUpdate(user.id, updateData);
        if (cascadeResult.success) {
          if (isDowngrade) {
            console.log(`✅ Cascaded downgrade to ${cascadeResult.updatedCount} users - they are now Standard tier`);
          } else {
            console.log(`✅ Cascaded upgrade to ${cascadeResult.updatedCount} users - they are now Premium tier`);
          }
        } else {
          console.warn('⚠️ Failed to cascade subscription:', cascadeResult.error);
        }
        
        // CRITICAL: If upgraded to premium, offer to migrate existing data to Supabase
        if (!isDowngrade && formData.has_realtime_access && !user.has_realtime_access) {
          console.log('📦 Checking if data migration is needed...');
          try {
            // Run migration asynchronously (don't block the UI)
            setTimeout(async () => {
              await promptAndMigrate(user.id);
            }, 1000); // Small delay to let UI update first
          } catch (migrationError) {
            console.warn('⚠️ Error during migration:', migrationError);
          }
        }
      }

      onSave();
    } catch (error) {
      console.error('Error updating subscription:', error);
      alert('Failed to update subscription. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 bg-black bg-opacity-70 z-60" onClick={onClose} />

      {/* Modal */}
      <div className="fixed left-1/2 top-1/2 transform -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl bg-gray-800 text-white rounded-lg shadow-2xl z-61 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="bg-gray-900 p-6 border-b border-gray-700 flex items-center justify-between">
          <div>
            <h3 className="text-xl font-bold">Edit Subscription</h3>
            <p className="text-sm text-gray-400 mt-1">
              {user.name} ({user.email})
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-700 rounded-lg transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6">
          {/* Business Details Section */}
          <div className="bg-gray-900 rounded-lg p-6 border border-gray-700">
            <h4 className="font-semibold text-lg mb-4 flex items-center gap-2">
              🏢 Business Information
            </h4>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Business Name
                </label>
                <input
                  type="text"
                  value={formData.business_name}
                  onChange={(e) => handleChange('business_name', e.target.value)}
                  placeholder="e.g., ABC Supermarket"
                  className="w-full bg-gray-700 text-white px-4 py-2 rounded-lg border border-gray-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => handleChange('phone', e.target.value)}
                  placeholder="e.g., +254 712 345 678"
                  className="w-full bg-gray-700 text-white px-4 py-2 rounded-lg border border-gray-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  City/Town
                </label>
                <input
                  type="text"
                  value={formData.business_city}
                  onChange={(e) => handleChange('business_city', e.target.value)}
                  placeholder="e.g., Nairobi"
                  className="w-full bg-gray-700 text-white px-4 py-2 rounded-lg border border-gray-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Location/Area
                </label>
                <input
                  type="text"
                  value={formData.business_location}
                  onChange={(e) => handleChange('business_location', e.target.value)}
                  placeholder="e.g., Westlands"
                  className="w-full bg-gray-700 text-white px-4 py-2 rounded-lg border border-gray-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Street Address
                </label>
                <input
                  type="text"
                  value={formData.business_address}
                  onChange={(e) => handleChange('business_address', e.target.value)}
                  placeholder="e.g., Waiyaki Way, ABC Building"
                  className="w-full bg-gray-700 text-white px-4 py-2 rounded-lg border border-gray-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Country
                </label>
                <input
                  type="text"
                  value={formData.business_country}
                  onChange={(e) => handleChange('business_country', e.target.value)}
                  placeholder="e.g., Kenya"
                  className="w-full bg-gray-700 text-white px-4 py-2 rounded-lg border border-gray-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Realtime Sync Feature */}
          <div className="bg-gray-900 rounded-lg p-6 border border-gray-700">
            <div className="flex items-start justify-between mb-4">
              <div className="flex-1">
                <h4 className="font-semibold text-lg flex items-center gap-2">
                  ☁️ Realtime Sync Access
                </h4>
                <p className="text-sm text-gray-400 mt-1">
                  Enables cloud synchronization and remote monitoring across all devices
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.has_realtime_access}
                  onChange={() => handleToggle('has_realtime_access')}
                  className="sr-only peer"
                />
                <div className="w-14 h-7 bg-gray-700 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-blue-500 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-1 after:bg-white after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-green-600"></div>
              </label>
            </div>
            {formData.has_realtime_access && (
              <div className="bg-green-500/10 border border-green-500/30 rounded p-3 text-sm text-green-400">
                ✓ User will have access to cloud sync and remote monitoring
              </div>
            )}
          </div>

          {/* Unlimited Branches Feature */}
          <div className="bg-gray-900 rounded-lg p-6 border border-gray-700">
            <div className="flex items-start justify-between mb-4">
              <div className="flex-1">
                <h4 className="font-semibold text-lg flex items-center gap-2">
                  🏢 Unlimited Branches
                </h4>
                <p className="text-sm text-gray-400 mt-1">
                  {formData.has_unlimited_branches
                    ? 'User can create unlimited branches'
                    : `User limited to ${formData.max_branches} branches`}
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.has_unlimited_branches}
                  onChange={() => handleToggle('has_unlimited_branches')}
                  className="sr-only peer"
                />
                <div className="w-14 h-7 bg-gray-700 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-blue-500 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-1 after:bg-white after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-green-600"></div>
              </label>
            </div>
            {!formData.has_unlimited_branches && (
              <div className="mt-4">
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Maximum Branches
                </label>
                <select
                  value={formData.max_branches}
                  onChange={(e) => setFormData(prev => ({ ...prev, max_branches: parseInt(e.target.value) }))}
                  className="w-full bg-gray-700 text-white px-4 py-2 rounded-lg border border-gray-600 focus:border-blue-500 focus:outline-none"
                >
                  <option value="1">1 branch</option>
                  <option value="2">2 branches</option>
                  <option value="3">3 branches</option>
                  <option value="5">5 branches</option>
                  <option value="10">10 branches</option>
                </select>
              </div>
            )}
            {formData.has_unlimited_branches && (
              <div className="bg-green-500/10 border border-green-500/30 rounded p-3 text-sm text-green-400">
                ✓ User can create unlimited branches
              </div>
            )}
          </div>

          {/* Subscription Notes */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">
              Notes (optional)
            </label>
            <textarea
              value={formData.subscription_notes}
              onChange={(e) => setFormData(prev => ({ ...prev, subscription_notes: e.target.value }))}
              placeholder="e.g., Paid via M-Pesa on 2026-03-09, Transaction ref: ABC123"
              rows={3}
              className="w-full bg-gray-700 text-white px-4 py-3 rounded-lg border border-gray-600 focus:border-blue-500 focus:outline-none resize-none"
            />
          </div>

          {/* Summary */}
          <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4">
            <h5 className="font-semibold text-blue-400 mb-2">Summary</h5>
            <div className="space-y-1 text-sm">
              <p>
                <span className="text-gray-400">Tier:</span>{' '}
                <span className="font-medium">
                  {(formData.has_realtime_access || formData.has_unlimited_branches) ? 'Premium' : 'Standard'}
                </span>
              </p>
              <p>
                <span className="text-gray-400">Realtime Sync:</span>{' '}
                <span className={formData.has_realtime_access ? 'text-green-400' : 'text-red-400'}>
                  {formData.has_realtime_access ? 'Enabled' : 'Disabled'}
                </span>
              </p>
              <p>
                <span className="text-gray-400">Branches:</span>{' '}
                <span className="font-medium">
                  {formData.has_unlimited_branches ? 'Unlimited' : `Max ${formData.max_branches}`}
                </span>
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-gray-900 p-6 border-t border-gray-700 flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            disabled={saving}
            className="px-6 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg font-medium transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-6 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-medium transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="animate-spin" size={16} />
                Saving...
              </>
            ) : (
              <>
                <Save size={16} />
                Save Changes
              </>
            )}
          </button>
        </div>
      </div>
    </>
  );
}
