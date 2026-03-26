# 🔧 Branch Filtering Issues - Complete Fix Guide

## Problems Identified

### Issue 1: Inventory Shows Same Products Across All Branches ❌
**What you reported:** When admin switches from Nakuru to M ombasa branch, inventory still shows KC ginger and Hunters (should be empty for Mombasa).

**Root Cause:** Inventory items have `branch_id = NULL`, making them "shared" and visible to ALL branches.

**Why it happened:** When PO was marked as "Received" and inventory items were auto-created, the `branchId` field was NOT set (bug in PurchaseOrdersPage.jsx lines 418-431).

### Issue 2: Admin Can't See Manager's Purchase Order ❌
**What you reported:** Joy (manager) created PO-23833 in Nakuru, but Daudi (admin) doesn't see it when filtering by Nakuru branch.

**Possible Causes:**
1. PO wasn't synced to Supabase (only in IndexedDB)
2. PO has `branch_id = NULL` instead of Nakuru's ID
3. Admin's IndexedDB cache is empty (needs refresh)

---

## Fixes Applied

### ✅ Fix 1: Code Update - Add branchId to Inventory Items

**File:** [PurchaseOrdersPage.jsx](../src/views/PurchaseOrdersPage.jsx)

**Changes:**
```javascript
// BEFORE (Bug):
updatedInventory.push({
  id: crypto.randomUUID(),
  name: item.productName,
  // ... other fields ...
  barcode: generatedBarcode,
  // ❌ NO branchId - items show in all branches!
})

// AFTER (Fixed):
updatedInventory.push({
  id: crypto.randomUUID(),
  name: item.productName,
  // ... other fields ...
  barcode: generatedBarcode,
  branchId: po.branchId || currentUser?.branchId || selectedBranchId || null, // ✅ Inherit from PO
})

// ALSO ADDED: Update existing items to have correct branchId
if (!updatedInventory[inventoryIndex].branchId && po.branchId) {
  updatedInventory[inventoryIndex].branchId = po.branchId
}
```

**Impact:** Future POs will correctly assign branch to inventory items.

---

## Step-by-Step Resolution

### Step 1: Check Purchase Order in Supabase

**File:** [DEBUG-PO-VISIBILITY.sql](DEBUG-PO-VISIBILITY.sql)

Run all 5 queries to diagnose the PO visibility issue:

```sql
-- Query 1: Does PO-23833 exist?
SELECT id, po_number, branch_id, admin_id 
FROM purchase_orders 
WHERE po_number = 'PO-23833';
```

**Expected Results:**
- ✅ **If PO exists with Nakuru branch_id:** Sync worked, admin cache issue
- ❌ **If PO has NULL branch_id:** Frontend set it to NULL (need manual update)
- ❌ **If PO doesn't exist:** Sync failed completely (only in IndexedDB)

### Step 2: Fix Existing Inventory Branch IDs

**File:** [FIX-INVENTORY-BRANCH-IDS.sql](FIX-INVENTORY-BRANCH-IDS.sql)

Run the UPDATE queries to assign KC ginger and Hunters to Nakuru:

```sql
-- This will update inventory items to have correct branch_id
-- Based on their purchase orders
```

**After running:**
- KC ginger → assigned to Nakuru
- Hunters → assigned to Nakuru  
- whatsapp → remains shared (NULL) or can be manually assigned

### Step 3: Restart PWA to Apply Code Changes

1. **Stop the dev server** (Ctrl+C in terminal)
2. **Restart:**
   ```bash
   ./go
   ```
3. **Hard refresh browser:** Ctrl+Shift+R
4. **Clear IndexedDB if needed:**
   - F12 → Application → IndexedDB → Right-click SmartBiz-POS-DB → Delete
   - Refresh again

### Step 4: Test Branch Filtering

**As Admin (Daudi):**

1. **Login as admin**
2. **Select Nakuru branch** from dropdown
3. **Go to Inventory:**
   - Should show: KC ginger (20), Hunters (30), whatsapp (0)
4. **Switch to Mombasa branch**
5. **Check Inventory:**
   - Should show: whatsapp (0) ONLY (or empty if whatsapp is Nakuru-specific)
6. **Go to Purchase Orders with Nakuru selected:**
   - Should show: PO-23833 (Received, KES 29,000)
7. **Switch to Mombasa:**
   - Should show: Empty (no POs yet)

**As Manager (Joy - Nakuru):**

1. **Login as Joy**
2. **Check Purchase Orders:**
   - Should show: PO-23833 (auto-filtered to Nakuru)
3. **Check Inventory:**
   - Should show: KC ginger (20), Hunters (30), whatsapp (0)

---

## Branch Visibility Design

### How It SHOULD Work ✅

**Inventory Filtering:**
```javascript
// Manager sees: Their branch + shared (NULL) items
items.filter(i => !i.branchId || i.branchId === managerBranchId)

// Admin sees: Selected branch + shared (NULL) items
items.filter(i => !i.branchId || i.branchId === selectedBranchId)

// Admin without filter: ALL items
items (no filtering)
```

**Purchase Order Filtering:**
```javascript
// Manager sees: Their branch + shared (NULL) POs
pos.filter(po => !po.branchId || po.branchId === managerBranchId)

// Admin sees: Selected branch + shared (NULL) POs (can see ALL branches!)
pos.filter(po => !po.branchId || po.branchId === selectedBranchId)
```

**Key Point:** Admin has **global visibility** across all branches (by design for oversight).

### Shared Items (branch_id = NULL)

Items with `NULL` branchId are intentionally "shared" across all branches:
- Useful for centralized inventory (e.g., office supplies, shared products)
- Visible to all branches regardless of filter
- Can be converted to branch-specific by setting branchId

### Branch-Specific Items

Items with a specific branchId:
- Only visible to that branch's users
- Admin can see them when filtering by that branch
- Recommended forlocation-specific stock

---

## Troubleshooting

### If Admin Still Can't See PO:

1. **Check Supabase directly:**
   - Run Query 1 from DEBUG-PO-VISIBILITY.sql
   - If PO doesn't exist → Sync failed, need to recreate
   - If PO has NULL branch_id → Run manual update:
     ```sql
     UPDATE purchase_orders
     SET branch_id = 'ef35acaa-4408-4b45-8361-6ab95251ae4b'
     WHERE po_number = 'PO-23833';
     ```

2. **Force data refresh:**
   - Admin logs out and logs back in
   - Or clear IndexedDB (F12 → Application → IndexedDB → Delete database)

3. **Check real-time sync:**
   - Verify admin has Premium subscription (real-time enabled)
   - Check console logs for "✅ Successfully subscribed to purchase_orders"

### If Inventory Still Shows Same Items:

1. **Run FIX-INVENTORY-BRANCH-IDS.sql** to update existing items
2. **Check inventory table in Supabase:**
   ```sql
   SELECT name, branch_id FROM inventory;
   ```
3. **Manually update if needed:**
   ```sql
   UPDATE inventory
   SET branch_id = 'ef35acaa-4408-4b45-8361-6ab95251ae4b' -- Nakuru
   WHERE name IN ('KC ginger 750ml', 'Hunters 750ml');
   ```

### If You Want Complete Branch Isolation (No Shared Items):

Current design allows items with `NULL` branchId to show everywhere. To disable:

**Option A:** Never create items with NULL branchId (always assign a branch)
**Option B:** Change filtering logic to exclude NULL items:
```javascript
// Strict filtering (no shared items):
items.filter(i => i.branchId === selectedBranchId)

// Current (includes shared):
items.filter(i => !i.branchId || i.branchId === selectedBranchId)
```

---

## Expected Outcome

After completing all steps:

✅ **Inventory Filtering:**
- Nakuru: KC ginger, Hunters, (+ whatsapp if shared)
- Mombasa: whatsapp only (if shared) or empty

✅ **Purchase Order Filtering:**
- Nakuru: PO-23833 visible
- Mombasa: Empty

✅ **Manager View:**
- Joy (Nakuru) sees only Nakuru's POs and inventory
- Cannot see Mombasa data

✅ **Admin View:**
- Daudi sees ALL branches when no filter selected
- Sees branch-specific data when branch filter applied
- Can switch between branches and see different data

---

## Summary

1. ✅ **Code fixed** - branchId now assigned to inventory items
2. ⏳ **SQL needed** - Update existing inventory items with correct branch
3. ⏳ **Debug needed** - Check if PO exists in Supabase with correct branch_id
4. ⏳ **Testing needed** - Verify branch filtering works after fixes

**Next Actions:**
1. Run [DEBUG-PO-VISIBILITY.sql](DEBUG-PO-VISIBILITY.sql) and share results
2. Run [FIX-INVENTORY-BRANCH-IDS.sql](FIX-INVENTORY-BRANCH-IDS.sql)
3. Restart PWA and test
4. Report if issues persist

---

**Created:** March 20, 2026  
**Status:** Code fixed, database updates pending
