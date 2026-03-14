/**
 * Data Migration Utilities
 * Handles syncing existing IndexedDB data to Supabase when upgrading to Premium
 */

import { supabase } from '../lib/supabaseClient';
import { getAllItems } from './indexedDBStorage';

/**
 * Legacy function - redirects to autoMigrateOnLogin
 * @deprecated Use autoMigrateOnLogin instead
 */
export async function promptAndMigrate(adminId) {
  return autoMigrateOnLogin(adminId, true);
}

const MIGRATION_TABLES = [
  'inventory',
  'transactions',
  'transaction_items',
  'customers',
  'suppliers',
  'purchase_orders',
  'purchase_order_items',
  'goods_received_notes',
  'goods_received_items',
  'supplier_payments',
  'stock_adjustments',
  'expenses',
  'branches',
];

/**
 * Migrate all IndexedDB data to Supabase
 * Called when user upgrades from Standard to Premium tier
 */
export async function migrateIndexedDBToSupabase(adminId) {
  console.log('🔄 Starting data migration to Supabase for admin:', adminId);
  
  const results = {
    success: true,
    migrated: {},
    errors: {},
    totalItems: 0,
    migratedItems: 0,
  };

  for (const table of MIGRATION_TABLES) {
    try {
      console.log(`📦 Migrating ${table}...`);
      
      // Get all items from IndexedDB - handle missing tables gracefully
      let items;
      try {
        items = await getAllItems(table, adminId);
      } catch (getAllError) {
        // Table doesn't exist in IndexedDB yet (common for new users)
        if (getAllError.name === 'NotFoundError' || 
            getAllError.message?.includes('object stores was not found') ||
            getAllError.message?.includes('Object store not found')) {
          console.log(`  ⏭️ Skipping ${table} - table doesn't exist in IndexedDB yet`);
          results.migrated[table] = 0;
          continue;
        }
        // Re-throw other errors
        throw getAllError;
      }
      
      if (!items || items.length === 0) {
        console.log(`  ⏭️ Skipping ${table} - no data`);
        results.migrated[table] = 0;
        continue;
      }

      console.log(`  📊 Found ${items.length} items in ${table}`);
      results.totalItems += items.length;

      // Filter items that belong to this admin
      const adminItems = items.filter(item => {
        // For transactions and related tables, check cashier_id or admin_id
        if (table === 'transactions') {
          return item.admin_id === adminId || item.cashier_admin_id === adminId;
        }
        
        // For other tables, check admin_id
        return item.admin_id === adminId;
      });

      if (adminItems.length === 0) {
        console.log(`  ⏭️ Skipping ${table} - no items for this admin`);
        results.migrated[table] = 0;
        continue;
      }

      console.log(`  🔄 Uploading ${adminItems.length} items to Supabase...`);

      // Upload to Supabase with upsert (insert or update)
      const { data, error } = await supabase
        .from(table)
        .upsert(adminItems, {
          onConflict: 'id', // Use 'id' as the conflict column
          ignoreDuplicates: false, // Update if exists
        });

      if (error) {
        console.error(`  ❌ Error migrating ${table}:`, error);
        results.errors[table] = error.message;
        // Don't mark overall success as false for Supabase errors - continue with other tables
      } else {
        console.log(`  ✅ Successfully migrated ${adminItems.length} items to ${table}`);
        results.migrated[table] = adminItems.length;
        results.migratedItems += adminItems.length;
      }

      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));

    } catch (error) {
      console.error(`  ❌ Exception migrating ${table}:`, error);
      results.errors[table] = error.message;
      // Don't fail entire migration for one table - continue with others
    }
  }

  console.log('✅ Migration complete:', {
    totalTables: MIGRATION_TABLES.length,
    totalItems: results.totalItems,
    migratedItems: results.migratedItems,
    tablesWithErrors: Object.keys(results.errors).length,
  });

  // Mark success if we migrated at least some items, even if some tables failed
  results.success = results.migratedItems > 0 || results.totalItems === 0;

  return results;
}

/**
 * Check if migration is needed
 * (This can be called after premium upgrade)
 */
export async function needsMigration(adminId) {
  try {
    // Check if there's data in IndexedDB but not in Supabase
    let localTransactions;
    try {
      localTransactions = await getAllItems('transactions', adminId);
    } catch (getAllError) {
      // Table doesn't exist yet - no migration needed
      if (getAllError.name === 'NotFoundError' || 
          getAllError.message?.includes('object stores was not found') ||
          getAllError.message?.includes('Object store not found')) {
        console.log('📊 Migration check: No local transactions table yet');
        return false;
      }
      // Re-throw other errors
      throw getAllError;
    }
    
    if (!localTransactions || localTransactions.length === 0) {
      console.log('📊 Migration check: No local transactions');
      return false; // No local data to migrate
    }

    // Check how many transactions are in Supabase
    const { data: supabaseTransactions, error } = await supabase
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .or(`admin_id.eq.${adminId},cashier_admin_id.eq.${adminId}`);

    if (error) {
      console.warn('Could not check Supabase transactions:', error);
      return true; // Assume migration needed if we can't check
    }

    const localCount = localTransactions.length;
    const supabaseCount = supabaseTransactions?.length || 0;

    console.log(`📊 Migration check: ${localCount} local, ${supabaseCount} in Supabase`);

    // If local has more data than Supabase, migration is needed
    return localCount > supabaseCount;

  } catch (error) {
    console.error('Error checking migration status:', error);
    return false; // Don't trigger migration if we can't check properly
  }
}

/**
 * Silently check and migrate data in the background
 * Used for automatic migration on login
 * @param {string} adminId - Admin user ID
 * @param {boolean} showPrompt - Whether to show confirmation prompt
 * @returns {Promise<Object>} Migration results
 */
export async function autoMigrateOnLogin(adminId, showPrompt = true) {
  try {
    console.log('🔍 Checking if auto-migration is needed for admin:', adminId);
    
    const needs = await needsMigration(adminId);
    
    if (!needs) {
      console.log('✅ No migration needed - data already in sync');
      return { skipped: true, reason: 'no_data_to_migrate' };
    }

    // If showPrompt is false, run silently in background
    if (!showPrompt) {
      console.log('🚀 Auto-migrating data in background...');
      const results = await migrateIndexedDBToSupabase(adminId);
      
      if (results.success && results.migratedItems > 0) {
        // Update user record to mark migration complete
        await supabase
          .from('users')
          .update({ data_migrated_at: new Date().toISOString() })
          .eq('id', adminId);
        
        console.log(`✅ Auto-migration complete: ${results.migratedItems} items synced to cloud`);
      } else if (results.totalItems === 0) {
        // No data to migrate - mark as complete anyway
        await supabase
          .from('users')
          .update({ data_migrated_at: new Date().toISOString() })
          .eq('id', adminId);
        
        console.log('✅ No existing data - Premium features active, future data will sync');
      } else {
        console.log('⚠️ Auto-migration completed with warnings:', results.errors);
      }
      
      return results;
    }

    // Show prompt and migrate
    const confirmed = window.confirm(
      `🔄 WELCOME TO PREMIUM!\n\n` +
      `Your account has been upgraded to Premium tier.\n\n` +
      `Would you like to upload your existing business data to the cloud now?\n\n` +
      `This will:\n` +
      `✓ Backup all your data to Supabase\n` +
      `✓ Enable access from multiple devices\n` +
      `✓ Enable real-time sync with your team\n` +
      `✓ Take about 1-2 minutes\n\n` +
      `You can skip this and do it later from Settings.`
    );

    if (!confirmed) {
      console.log('⏭️ User skipped auto-migration');
      return { skipped: true, userCancelled: true };
    }

    console.log('🚀 Starting auto-migration...');
    const results = await migrateIndexedDBToSupabase(adminId);

    if (results.success && results.migratedItems > 0) {
      // Mark migration as complete
      await supabase
        .from('users')
        .update({ data_migrated_at: new Date().toISOString() })
        .eq('id', adminId);

      alert(
        `✅ Migration Complete!\n\n` +
        `Successfully uploaded ${results.migratedItems} items to cloud storage.\n\n` +
        `Your data is now synced across all devices!`
      );
    } else if (results.migratedItems === 0 && results.totalItems === 0) {
      // No data to migrate - mark as complete anyway
      await supabase
        .from('users')
        .update({ data_migrated_at: new Date().toISOString() })
        .eq('id', adminId);
      
      console.log('ℹ️ No existing data to migrate - Premium features active');
      alert(
        `✅ Premium Activated!\n\n` +
        `Your account is now Premium.\n\n` +
        `All new data will automatically sync to the cloud!`
      );
    } else if (Object.keys(results.errors).length > 0) {
      alert(
        `⚠️ Migration Completed with Warnings\n\n` +
        `Migrated: ${results.migratedItems} items\n` +
        `Errors: ${Object.keys(results.errors).length} tables\n\n` +
        `Check console for details.`
      );
    }

    return results;

  } catch (error) {
    console.error('❌ Auto-migration error:', error);
    return { success: false, error: error.message };
  }
}
