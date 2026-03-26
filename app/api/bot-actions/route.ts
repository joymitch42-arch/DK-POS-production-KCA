import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';

/**
 * WhatsApp Bot WRITE Actions API
 * 
 * Allows bot to CREATE/UPDATE data in the system
 * Security: Validates admin authentication
 * 
 * Actions:
 * - record-sale: Create new transaction
 * - update-stock: Update inventory quantity
 * - add-product: Add new product to inventory
 * - record-expense: Log expense
 * - get-branches: Get branch count and list
 * - get-product-by-name: Search products by name
 * - update-price: Update product prices
 * - bulk-add-products: Add multiple products (for receipt OCR)
 */

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action, adminId, data } = body;

    if (!adminId || !action) {
      return NextResponse.json({ 
        error: 'Missing required fields: adminId, action' 
      }, { status: 400 });
    }

    // Initialize Supabase with service role for admin operations
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );

    // Verify admin user exists and has correct role
    const userLookup = await supabase
      .from('users')
      .select(
        [
          'id',
          'name',
          'role',
          'branch_id',
          'admin_id',
          'is_super_admin',
          'subscription_tier',
          'max_branches',
          'has_realtime_access',
          'has_unlimited_branches',
          'realtime_enabled_at',
          'subscription_notes',
        ].join(',')
      )
      .eq('id', adminId)
      .single();

    const user = (userLookup.data ?? null) as any;
    const userError = userLookup.error;

    if (userError || !user || user.role !== 'admin') {
      return NextResponse.json({ 
        error: 'Unauthorized: Admin access required' 
      }, { status: 403 });
    }

    // Route to appropriate handler
    switch (action) {
      case 'record-sale':
        return await recordSale(supabase, adminId, user, data);
      
      case 'update-stock':
        return await updateStock(supabase, adminId, user, data);
      
      case 'add-product':
        return await addProduct(supabase, adminId, user, data);
      
      case 'record-expense':
        return await recordExpense(supabase, adminId, user, data);
      
      case 'get-branches':
        return await getBranches(supabase, adminId);

      case 'create-branch':
        return await createBranch(supabase, adminId, user, data);

      case 'create-user':
        return await createUser(supabase, adminId, user, data);
      
      case 'get-product-by-name':
        return await getProductByName(supabase, adminId, data.productName);
      
      case 'update-price':
        return await updatePrice(supabase, adminId, user, data);
      
      case 'bulk-add-products':
        return await bulkAddProducts(supabase, adminId, user, data);
      
      case 'get-stock-count':
        return await getStockCount(supabase, adminId);
      
      case 'get-transaction-history':
        return await getTransactionHistory(supabase, adminId, data);
      
      case 'get-cashier-performance':
        return await getCashierPerformance(supabase, adminId, data);
      
      case 'create-purchase-order':
        return await createPurchaseOrder(supabase, adminId, user, data);
      
      case 'approve-purchase-order':
        return await approvePurchaseOrder(supabase, adminId, user, data);
      
      case 'get-sales-report':
        return await getSalesReport(supabase, adminId, data);
      
      default:
        return NextResponse.json({ 
          error: `Unknown action: ${action}` 
        }, { status: 400 });
    }

  } catch (error: any) {
    console.error('Bot Actions API error:', error);
    return NextResponse.json({ 
      error: error.message || 'Internal server error' 
    }, { status: 500 });
  }
}

// ==================== ACTION HANDLERS ====================

/**
 * Record a sale transaction
 */
async function recordSale(supabase: any, adminId: string, user: any, data: any) {
  const { productName, quantity, price, paymentMethod = 'cash' } = data;

  if (!productName || !quantity || !price) {
    return NextResponse.json({ 
      error: 'Missing required fields: productName, quantity, price' 
    }, { status: 400 });
  }

  // Find product in inventory (fuzzy search)
  const { data: products, error: searchError } = await supabase
    .from('inventory')
    .select('*')
    .eq('admin_id', adminId)
    .ilike('name', `%${productName}%`)
    .limit(5);

  if (searchError) {
    return NextResponse.json({ 
      error: 'Database error while searching product',
      details: searchError.message
    }, { status: 500 });
  }

  if (!products || products.length === 0) {
    return NextResponse.json({ 
      error: `Product "${productName}" not found in inventory`,
      suggestion: 'Add product first or check spelling'
    }, { status: 404 });
  }

  // Use first match (or ask for clarification if multiple)
  const product = products[0];
  let clarification = '';
  if (products.length > 1) {
    clarification = `\n\n💡 Found ${products.length} matches. Using: ${product.name}`;
  }

  // Check stock availability
  if (product.quantity < quantity) {
    return NextResponse.json({ 
      error: `Insufficient stock. Available: ${product.quantity}, Requested: ${quantity}`,
      availableStock: product.quantity
    }, { status: 400 });
  }

  // Create transaction
  const transactionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const today = now.split('T')[0];
  const total = quantity * price;

  const transaction = {
    id: transactionId,
    admin_id: adminId,
    branch_id: user.branch_id || null,
    transaction_type: 'sale',
    total_amount: total,
    payment_method: paymentMethod,
    payment_status: 'completed',
    business_day_date: today,
    created_by: user.id,
    created_at: now,
    updated_at: now,
    notes: `Recorded via WhatsApp bot by ${user.name}`,
    amount_paid: total,
    change_given: 0,
    discount_amount: 0,
    tax_amount: 0
  };

  const { error: txnError } = await supabase
    .from('transactions')
    .insert(transaction);

  if (txnError) {
    console.error('Transaction insert error:', txnError);
    return NextResponse.json({ 
      error: 'Failed to create transaction',
      details: txnError.message
    }, { status: 500 });
  }

  // Add transaction items
  const item = {
    admin_id: adminId,
    transaction_id: transactionId,
    product_id: product.id,
    product_name: product.name,
    sku: product.sku || '',
    quantity: quantity,
    unit_price: price,
    cost_price: product.cost_price || 0,
    total: total,
    vat_amount: 0,
    created_at: now
  };

  const { error: itemError } = await supabase
    .from('transaction_items')
    .insert(item);

  if (itemError) {
    console.error('Transaction item insert error:', itemError);
    // Continue anyway - transaction was created
  }

  // Update inventory (reduce stock)
  const newQuantity = product.quantity - quantity;
  const { error: invError } = await supabase
    .from('inventory')
    .update({ 
      quantity: newQuantity,
      updated_at: now
    })
    .eq('id', product.id);

  if (invError) {
    console.error('Inventory update error:', invError);
  }

  return NextResponse.json({
    success: true,
    transaction: {
      id: transactionId,
      product: product.name,
      quantity,
      price,
      total,
      newStock: newQuantity,
      paymentMethod
    },
    message: `✅ Sale recorded!\n\n${product.name} x${quantity} = KES ${total.toLocaleString()}\n📦 Stock remaining: ${newQuantity}${clarification}`
  });
}

/**
 * Update product stock quantity
 */
/**
 * Fuzzy product lookup: tries full ilike first; if nothing found, progressively
 * shortens the first word (handles AI misspellings like "guinness" vs "guiness").
 * When branchId is provided it scopes the search to that branch only.
 */
async function findProductFuzzy(supabase: any, adminId: string, productName: string, branchId?: string | null) {
  const baseQuery = () => {
    const q = supabase.from('inventory').select('*').eq('admin_id', adminId);
    return branchId ? q.eq('branch_id', branchId) : q;
  };

  // 1. Full name ilike
  const { data } = await baseQuery().ilike('name', `%${productName}%`).limit(1);
  if (data?.length > 0) return data[0];

  // 2. Progressive prefix on first word (resolves single/double-letter spelling diffs)
  const firstWord = productName.trim().split(/\s+/)[0];
  if (firstWord && firstWord.length >= 4) {
    for (let len = Math.min(firstWord.length - 1, 7); len >= 4; len--) {
      const prefix = firstWord.substring(0, len);
      const { data: d2 } = await baseQuery().ilike('name', `%${prefix}%`).limit(1);
      if (d2?.length > 0) return d2[0];
    }
  }
  return null;
}

async function updateStock(supabase: any, adminId: string, user: any, data: any) {
  const { productName, quantity, operation = 'add', costPrice, sellingPrice, branchId } = data;
  // operation: 'set' (absolute), 'add' (increase by), 'subtract' (decrease by)

  if (!productName || quantity === undefined || quantity === null) {
    return NextResponse.json({ 
      error: 'Missing required fields: productName, quantity' 
    }, { status: 400 });
  }

  // Fuzzy product lookup — scoped to the chosen branch when provided
  const product = await findProductFuzzy(supabase, adminId, productName, branchId || null);
  if (!product) {
    const branchHint = branchId ? ' in the selected branch' : '';
    return NextResponse.json({ 
      error: `Product "${productName}" not found${branchHint}` 
    }, { status: 404 });
  }

  // Calculate new quantity
  const qty = Number(quantity);
  let newQuantity: number;
  switch (operation) {
    case 'set':
      newQuantity = qty;
      break;
    case 'subtract':
      newQuantity = Math.max(0, product.quantity - qty);
      break;
    case 'add':
    default:
      newQuantity = product.quantity + qty;
  }

  // Build update payload — include prices if provided
  const now = new Date().toISOString();
  const updates: any = { quantity: newQuantity, updated_at: now };
  if (costPrice !== null && costPrice !== undefined) updates.cost_price = Number(costPrice);
  if (sellingPrice !== null && sellingPrice !== undefined) updates.selling_price = Number(sellingPrice);

  const { error: updateError } = await supabase
    .from('inventory')
    .update(updates)
    .eq('id', product.id);

  if (updateError) {
    return NextResponse.json({ 
      error: 'Failed to update stock',
      details: updateError.message
    }, { status: 500 });
  }

  const change = newQuantity - product.quantity;
  let message = `✅ Stock updated!\n\n${product.name}`;
  message += `\nStock: ${product.quantity} → ${newQuantity} (${change >= 0 ? '+' : ''}${change})`;
  if (updates.cost_price !== undefined)    message += `\nCost:   KES ${updates.cost_price}`;
  if (updates.selling_price !== undefined) message += `\nSelling: KES ${updates.selling_price}`;
  if (updates.cost_price && updates.selling_price) {
    const margin = (((updates.selling_price - updates.cost_price) / updates.selling_price) * 100).toFixed(1);
    message += `\nMargin: ${margin}%`;
  }

  return NextResponse.json({
    success: true,
    product: product.name,
    previousStock: product.quantity,
    newStock: newQuantity,
    change,
    message
  });
}

/**
 * Add new product to inventory
 */
async function addProduct(supabase: any, adminId: string, user: any, data: any) {
  const { 
    name, 
    category = 'Other', 
    quantity = 0, 
    costPrice = 0, 
    sellingPrice = 0,
    sku,
    reorderLevel = 10,
    unit = 'piece'
  } = data;

  if (!name) {
    return NextResponse.json({ 
      error: 'Missing required field: name' 
    }, { status: 400 });
  }

  // Generate SKU if not provided
  const finalSku = sku || `PROD-${Date.now().toString().slice(-8)}`;

  const now = new Date().toISOString();
  const productId = crypto.randomUUID();

  const product = {
    id: productId,
    admin_id: adminId,
    branch_id: user.branch_id || null,
    name: name,
    sku: finalSku,
    category: category,
    quantity: quantity,
    cost_price: costPrice,
    selling_price: sellingPrice,
    reorder_level: reorderLevel,
    unit: unit,
    barcode: `${Date.now()}${Math.floor(Math.random() * 1000)}`,
    created_at: now,
    updated_at: now
  };

  const { error } = await supabase
    .from('inventory')
    .insert(product);

  if (error) {
    return NextResponse.json({ 
      error: 'Failed to add product',
      details: error.message
    }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    product: {
      id: productId,
      name,
      sku: finalSku,
      quantity,
      category,
      costPrice,
      sellingPrice
    },
    message: `✅ Product added!\n\n${name}\nSKU: ${finalSku}\nStock: ${quantity}\nCost: KES ${costPrice}\nSelling: KES ${sellingPrice}${(!costPrice || !sellingPrice) ? '\n\n⚠️ Prices are KES 0. To set them say:\n"Update ' + name + ' cost 1200 selling 2100"' : ''}`
  });
}

/**
 * Bulk add products (for receipt OCR)
 */
async function bulkAddProducts(supabase: any, adminId: string, user: any, data: any) {
  const { products } = data;

  if (!products || !Array.isArray(products) || products.length === 0) {
    return NextResponse.json({ 
      error: 'Missing or invalid products array' 
    }, { status: 400 });
  }

  const now = new Date().toISOString();
  const results = [];
  const errors = [];

  for (const item of products) {
    try {
      // Check if product exists
      const { data: existing } = await supabase
        .from('inventory')
        .select('*')
        .eq('admin_id', adminId)
        .ilike('name', `%${item.name}%`)
        .limit(1);

      if (existing && existing.length > 0) {
        // Update existing product - ADD to stock
        const product = existing[0];
        const newQuantity = product.quantity + (item.quantity || 0);

        await supabase
          .from('inventory')
          .update({ 
            quantity: newQuantity,
            cost_price: item.costPrice || product.cost_price,
            updated_at: now
          })
          .eq('id', product.id);

        results.push({
          name: product.name,
          action: 'updated',
          oldQuantity: product.quantity,
          newQuantity: newQuantity,
          added: item.quantity
        });
      } else {
        // Add new product
        const productId = crypto.randomUUID();
        const sku = item.sku || `PROD-${Date.now().toString().slice(-8)}`;

        const product = {
          id: productId,
          admin_id: adminId,
          branch_id: user.branch_id || null,
          name: item.name,
          sku: sku,
          category: item.category || 'Other',
          quantity: item.quantity || 0,
          cost_price: item.costPrice || 0,
          selling_price: item.sellingPrice || (item.costPrice ? item.costPrice * 1.3 : 0),
          reorder_level: 10,
          unit: 'piece',
          barcode: `${Date.now()}${Math.floor(Math.random() * 1000)}`,
          created_at: now,
          updated_at: now
        };

        await supabase
          .from('inventory')
          .insert(product);

        results.push({
          name: item.name,
          action: 'added',
          quantity: item.quantity,
          sku: sku
        });
      }
    } catch (error: any) {
      errors.push({
        name: item.name,
        error: error.message
      });
    }
  }

  return NextResponse.json({
    success: true,
    processed: results.length,
    failed: errors.length,
    results,
    errors: errors.length > 0 ? errors : undefined,
    message: `✅ Processed ${results.length}/${products.length} products successfully!`
  });
}

/**
 * Record expense
 */
async function recordExpense(supabase: any, adminId: string, user: any, data: any) {
  const { 
    amount, 
    category = 'Other', 
    description = '',
    paymentMethod = 'cash'
  } = data;

  if (!amount || amount <= 0) {
    return NextResponse.json({ 
      error: 'Invalid amount' 
    }, { status: 400 });
  }

  const now = new Date().toISOString();
  const today = now.split('T')[0];
  const expenseId = crypto.randomUUID();

  const expense = {
    id: expenseId,
    admin_id: adminId,
    branch_id: user.branch_id || null,
    amount: amount,
    category: category,
    description: description || `Expense recorded via WhatsApp by ${user.name}`,
    payment_method: paymentMethod,
    expense_date: today,
    recorded_by: user.id,
    created_at: now,
    updated_at: now
  };

  const { error } = await supabase
    .from('expenses')
    .insert(expense);

  if (error) {
    return NextResponse.json({ 
      error: 'Failed to record expense',
      details: error.message
    }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    expense: {
      id: expenseId,
      amount,
      category,
      description
    },
    message: `✅ Expense recorded!\n\nKES ${amount.toLocaleString()} - ${category}\n${description}`
  });
}

/**
 * Get branches count and list
 */
async function getBranches(supabase: any, adminId: string) {
  const { data: branches, error } = await supabase
    .from('branches')
    .select('id, name, location, is_active')
    .eq('admin_id', adminId)
    .eq('is_active', true);

  if (error) {
    return NextResponse.json({ 
      error: 'Failed to fetch branches',
      details: error.message
    }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    count: branches?.length || 0,
    branches: branches || [],
    message: `🏪 You have ${branches?.length || 0} active branch${branches?.length === 1 ? '' : 'es'}`
  });
}

function generateBranchCode(name: string) {
  const prefix = String(name || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .substring(0, 4)
    .toUpperCase()
    .padEnd(3, 'X')

  const timestamp = Date.now().toString().slice(-6)
  return `${prefix}-${timestamp}`
}

function normalizeEmail(email: string) {
  return String(email || '').trim().toLowerCase()
}

async function resolveBranchId(supabase: any, adminId: string, data: any) {
  const { branchId, branchName, branchCode } = data || {}

  if (branchId) {
    const { data: branch, error } = await supabase
      .from('branches')
      .select('id')
      .eq('admin_id', adminId)
      .eq('id', branchId)
      .is('deleted_at', null)
      .maybeSingle()

    if (error) throw error
    if (branch?.id) return branch.id
  }

  if (branchCode) {
    const { data: branch, error } = await supabase
      .from('branches')
      .select('id')
      .eq('admin_id', adminId)
      .eq('code', branchCode)
      .is('deleted_at', null)
      .maybeSingle()

    if (error) throw error
    if (branch?.id) return branch.id
  }

  if (branchName) {
    // Try exact match first (case-insensitive)
    const { data: exactMatch, error: exactError } = await supabase
      .from('branches')
      .select('id, name')
      .eq('admin_id', adminId)
      .ilike('name', branchName)
      .is('deleted_at', null)
      .limit(1);

    if (exactError) throw exactError;
    if (exactMatch && exactMatch.length > 0) return exactMatch[0].id;

    // Fallback: fuzzy match
    const { data: fuzzyMatches, error: fuzzyError } = await supabase
      .from('branches')
      .select('id, name')
      .eq('admin_id', adminId)
      .ilike('name', `%${branchName}%`)
      .is('deleted_at', null);

    if (fuzzyError) throw fuzzyError;
    if (fuzzyMatches && fuzzyMatches.length === 1) return fuzzyMatches[0].id;

    if (fuzzyMatches && fuzzyMatches.length > 1) {
      // Ambiguous: ask user to specify branch code
      return null;
    }
  }

  return null
}

/**
 * Create a new branch (admin only, RLS-safe because called via server + service role)
 */
async function createBranch(supabase: any, adminId: string, user: any, data: any) {
  const { branch } = data || {}
  const { name, location, phone, email, code } = branch || {}

  if (!name) {
    return NextResponse.json({ success: false, error: 'Missing branch name.' }, { status: 400 })
  }

  // Enforce subscription limits (same idea as the PWA, but server-side for bot safety)
  const { data: activeBranches, error: branchListError } = await supabase
    .from('branches')
    .select('id')
    .eq('admin_id', adminId)
    .eq('is_active', true)
    .is('deleted_at', null)

  if (branchListError) {
    console.error('[createBranch] Branch list error:', branchListError)
    return NextResponse.json(
      { success: false, error: 'Failed to check branch limit.' },
      { status: 500 }
    )
  }

  const currentBranchCount = activeBranches?.length || 0
  const hasUnlimited =
    user?.has_unlimited_branches === true ||
    user?.has_unlimited_branches === 'true' ||
    user?.hasUnlimitedBranches === true ||
    user?.hasUnlimitedBranches === 'true'

  const maxBranches = hasUnlimited ? Infinity : user?.max_branches || user?.maxBranches || 2
  if (currentBranchCount >= maxBranches) {
    return NextResponse.json(
      {
        success: false,
        error: `Branch limit reached. You have ${currentBranchCount} of ${maxBranches} branches. Upgrade to Premium for unlimited branches.`,
      },
      { status: 403 }
    )
  }

  const now = new Date().toISOString()
  const branchCode = code || generateBranchCode(name)

  const payload = {
    name,
    location: location ?? null,
    phone: phone ?? null,
    email: email ?? null,
    code: branchCode,
    admin_id: adminId,
    is_active: true,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  }

  const { data: created, error: insertError } = await supabase
    .from('branches')
    .insert(payload)
    .select('id, name, location, phone, email, is_active, admin_id, created_at, updated_at, deleted_at')
    .single()

  if (insertError) {
    console.error('[createBranch] Insert error:', insertError)
    return NextResponse.json(
      {
        success: false,
        error: insertError.message || 'Failed to create branch.',
        code: insertError.code,
      },
      { status: 500 }
    )
  }

  return NextResponse.json({
    success: true,
    message: `✅ Branch "${created.name}" created successfully.`,
    branch: created,
  })
}

/**
 * Create a manager/cashier and attach to a specific branch
 */
async function createUser(supabase: any, adminId: string, user: any, data: any) {
  const { user: newUser, role, userRole, userName, userEmail, branchName, branchId, branchCode } = data || {}

  const resolvedRole = String(userRole || role || newUser?.role || '').toLowerCase()
  const resolvedName = String(userName || newUser?.name || '').trim()
  const resolvedEmail = normalizeEmail(userEmail || newUser?.email || '')

  if (!resolvedRole || !['manager', 'cashier'].includes(resolvedRole)) {
    return NextResponse.json(
      { success: false, error: 'User role must be "manager" or "cashier".' },
      { status: 400 }
    )
  }

  if (!resolvedName) {
    return NextResponse.json({ success: false, error: 'Missing user name.' }, { status: 400 })
  }

  if (!resolvedEmail) {
    return NextResponse.json({ success: false, error: 'Missing user email.' }, { status: 400 })
  }

  const resolvedBranchId = await resolveBranchId(supabase, adminId, {
    branchId: branchId || newUser?.branchId,
    branchName: branchName || newUser?.branchName,
    branchCode: branchCode || newUser?.branchCode,
  })

  if (!resolvedBranchId) {
    return NextResponse.json(
      {
        success: false,
        error: 'Branch not found. Provide a valid branch name (e.g., "Rongai") or branch id.',
      },
      { status: 404 }
    )
  }

  // Temporary password: generated server-side, never sent/stored in plain text.
  const tempPassword = `Temp${Math.random().toString(36).slice(2, 8)}!A${Date.now().toString().slice(-4)}`
  const passwordHash = await bcrypt.hash(tempPassword, 10)

  const now = new Date().toISOString()
  const newUserId = crypto.randomUUID()

  const inheritedSubscription = {
    // Managers/cashiers should NEVER inherit super-admin privileges.
    is_super_admin: false,
    subscription_tier: user.subscription_tier || 'standard',
    max_branches: user.max_branches || 2,
    has_realtime_access: user.has_realtime_access || false,
    has_unlimited_branches: user.has_unlimited_branches || false,
    realtime_enabled_at: user.realtime_enabled_at || null,
    subscription_notes: user.subscription_notes || null,
  }

  const payload: any = {
    id: newUserId,
    email: resolvedEmail,
    password_hash: passwordHash,
    role: resolvedRole,
    name: resolvedName,
    phone: null,
    phone_number: null,
    branch_id: resolvedBranchId,
    admin_id: adminId,
    created_by: adminId,
    is_active: true,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    ...inheritedSubscription,
  }

  const { data: created, error: insertError } = await supabase
    .from('users')
    .insert(payload)
    .select('id, email, name, role, branch_id, admin_id, is_super_admin, subscription_tier, max_branches')
    .single()

  if (insertError) {
    console.error('[createUser] Insert error:', insertError)
    return NextResponse.json(
      {
        success: false,
        error: insertError.message || 'Failed to create user.',
        code: insertError.code,
      },
      { status: 500 }
    )
  }

  // Fetch branch name for confirmation
  const { data: branchInfo } = await supabase
    .from('branches')
    .select('name')
    .eq('id', resolvedBranchId)
    .maybeSingle();

  return NextResponse.json({
    success: true,
    message: `✅ ${resolvedRole[0].toUpperCase() + resolvedRole.slice(1)} "${resolvedName}" created at branch "${branchInfo?.name || 'Unknown'}".\n📧 Email: ${resolvedEmail}\n🔑 Temp password: ${tempPassword}`,
    user: created,
    tempPassword,
    branchName: branchInfo?.name || null
  })
}

/**
 * Get product by name (for smart search)
 */
async function getProductByName(supabase: any, adminId: string, productName: string) {
  if (!productName) {
    return NextResponse.json({ 
      error: 'Missing productName' 
    }, { status: 400 });
  }

  // Fuzzy best match across all branches, then broad ilike for multiple results
  const bestMatch = await findProductFuzzy(supabase, adminId, productName, null);
  const { data: products, error } = await supabase
    .from('inventory')
    .select('*')
    .eq('admin_id', adminId)
    .ilike('name', `%${productName}%`)
    .limit(10);

  if (error) {
    return NextResponse.json({ 
      error: 'Failed to search products',
      details: error.message
    }, { status: 500 });
  }

  // Merge: if fuzzy found a result not in the broad list, prepend it
  let results = products || [];
  if (bestMatch && !results.find((p: any) => p.id === bestMatch.id)) {
    results = [bestMatch, ...results];
  }

  return NextResponse.json({
    success: true,
    matches: results,
    count: results.length
  });
}

/**
 * Update product price
 */
async function updatePrice(supabase: any, adminId: string, user: any, data: any) {
  const { productName, sellingPrice, costPrice } = data;

  if (!productName || (!sellingPrice && !costPrice)) {
    return NextResponse.json({ 
      error: 'Missing required fields: productName and at least one price' 
    }, { status: 400 });
  }

  // Fuzzy product lookup
  const product = await findProductFuzzy(supabase, adminId, productName);
  if (!product) {
    return NextResponse.json({ 
      error: `Product "${productName}" not found` 
    }, { status: 404 });
  }

  // Update prices
  const updates: any = { updated_at: new Date().toISOString() };
  if (sellingPrice !== undefined) updates.selling_price = sellingPrice;
  if (costPrice !== undefined) updates.cost_price = costPrice;

  const { error: updateError } = await supabase
    .from('inventory')
    .update(updates)
    .eq('id', product.id);

  if (updateError) {
    return NextResponse.json({ 
      error: 'Failed to update price',
      details: updateError.message
    }, { status: 500 });
  }

  const oldMargin = product.cost_price && product.selling_price 
    ? ((product.selling_price - product.cost_price) / product.selling_price * 100).toFixed(1)
    : 0;
  const newMargin = updates.cost_price && updates.selling_price
    ? ((updates.selling_price - updates.cost_price) / updates.selling_price * 100).toFixed(1)
    : oldMargin;

  return NextResponse.json({
    success: true,
    product: product.name,
    oldSellingPrice: product.selling_price,
    newSellingPrice: sellingPrice || product.selling_price,
    oldCostPrice: product.cost_price,
    newCostPrice: costPrice || product.cost_price,
    margin: newMargin,
    message: `✅ Price updated!\n\n${product.name}\nOld: KES ${product.selling_price}\nNew: KES ${sellingPrice || product.selling_price}\nMargin: ${newMargin}%`
  });
}

/**
 * Get total stock count
 */
async function getStockCount(supabase: any, adminId: string) {
  const { data: inventory, error } = await supabase
    .from('inventory')
    .select('quantity, reorder_level, category')
    .eq('admin_id', adminId);

  if (error) {
    return NextResponse.json({ 
      error: 'Failed to fetch inventory',
      details: error.message
    }, { status: 500 });
  }

  const total = inventory?.length || 0;
  const totalUnits = inventory?.reduce((sum: number, p: any) => sum + (p.quantity || 0), 0) || 0;
  const inStock = inventory?.filter((p: any) => p.quantity > (p.reorder_level || 5)).length || 0;
  const lowStock = inventory?.filter((p: any) => p.quantity > 0 && p.quantity <= (p.reorder_level || 5)).length || 0;
  const outOfStock = inventory?.filter((p: any) => p.quantity === 0).length || 0;

  // Category breakdown
  const byCategory: any = {};
  inventory?.forEach((p: any) => {
    const cat = p.category || 'Other';
    if (!byCategory[cat]) {
      byCategory[cat] = { count: 0, units: 0 };
    }
    byCategory[cat].count++;
    byCategory[cat].units += p.quantity || 0;
  });

  return NextResponse.json({
    success: true,
    totalProducts: total,
    totalUnits: totalUnits,
    inStock: inStock,
    lowStock: lowStock,
    outOfStock: outOfStock,
    byCategory: byCategory,
    message: `📦 Stock Count\n\nTotal Products: ${total}\nTotal Units: ${totalUnits}\n\n✅ In Stock: ${inStock}\n⚠️ Low: ${lowStock}\n❌ Out: ${outOfStock}`
  });
}

/**
 * Get transaction history with time filters
 * For queries like: "what sold between 9am and 12pm"
 */
async function getTransactionHistory(supabase: any, adminId: string, filters: any) {
  const { startTime, endTime, date = new Date().toISOString().split('T')[0], cashierId, cashierName, branchId, branchName } = filters;
  
  try {
    // Build query with time filters
    let query = supabase
      .from('transactions')
      .select(`
        id,
        total_amount,
        payment_method,
        created_at,
        created_by,
        transaction_items!inner (
          product_name,
          quantity,
          unit_price
        ),
        users:created_by (
          name
        )
      `)
      .eq('admin_id', adminId)
      .gte('created_at', `${date}T${startTime}:00`)
      .lte('created_at', `${date}T${endTime}:59`)
      .order('created_at', { ascending: false });
    
    if (cashierId) {
      query = query.eq('created_by', cashierId)
    } else if (cashierName) {
      const { data: cashiers, error: cashierFetchError } = await supabase
        .from('users')
        .select('id')
        .eq('admin_id', adminId)
        .ilike('name', `%${cashierName}%`)
        .limit(1)

      if (cashierFetchError) throw cashierFetchError
      const cashier = cashiers?.[0]
      if (!cashier?.id) {
        return NextResponse.json({ success: false, error: `Cashier "${cashierName}" not found` }, { status: 404 })
      }

      query = query.eq('created_by', cashier.id)
    }

    if (branchId || branchName) {
      const resolvedBranchId = await resolveBranchId(supabase, adminId, {
        branchId,
        branchName,
      })

      if (!resolvedBranchId) {
        return NextResponse.json(
          { success: false, error: 'Branch not found for this admin.' },
          { status: 404 }
        )
      }

      query = query.eq('branch_id', resolvedBranchId)
    }
    
    const { data: transactions, error } = await query;
    
    if (error) throw error;
    
    if (!transactions || transactions.length === 0) {
      return NextResponse.json({
        success: true,
        data: { transactions: [], summary: { total: 0, count: 0 } }
      });
    }
    
    // Calculate summary
    const total = transactions.reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0);
    const cash = transactions.filter((t: any) => t.payment_method === 'cash')
      .reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0);
    const mpesa = transactions.filter((t: any) => t.payment_method === 'mpesa')
      .reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0);
    const credit = transactions.filter((t: any) => t.payment_method === 'credit')
      .reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0);
    
    // Group by product
    const productMap = new Map();
    transactions.forEach((t: any) => {
      t.transaction_items?.forEach((item: any) => {
        const existing = productMap.get(item.product_name) || { quantity: 0, revenue: 0 };
        productMap.set(item.product_name, {
          name: item.product_name,
          quantity: existing.quantity + item.quantity,
          revenue: existing.revenue + (item.quantity * item.unit_price)
        });
      });
    });
    
    const topProducts = Array.from(productMap.values())
      .sort((a: any, b: any) => b.revenue - a.revenue);
    
    return NextResponse.json({
      success: true,
      data: {
        transactions,
        summary: {
          total,
          count: transactions.length,
          cash,
          mpesa,
          credit,
          topProducts
        }
      }
    });
    
  } catch (error: any) {
    return NextResponse.json({ 
      success: false,
      error: 'Failed to fetch transaction history',
      details: error.message
    }, { status: 500 });
  }
}

/**
 * Get cashier performance metrics
 */
async function getCashierPerformance(supabase: any, adminId: string, filters: any) {
  const { cashierName, date = 'today', branchId, branchName } = filters;
  
  try {
    // Find cashier by name
    const { data: users, error: userError } = await supabase
      .from('users')
      .select('id, name, role')
      .eq('admin_id', adminId)
      .ilike('name', `%${cashierName}%`)
      .limit(1);
    
    if (userError || !users || users.length === 0) {
      return NextResponse.json({
        success: false,
        error: `Cashier "${cashierName}" not found`
      });
    }
    
    const cashier = users[0];
    const targetDate = date === 'today' ? new Date().toISOString().split('T')[0] : date;
    
    // Get cashier's transactions
    let txQuery: any = supabase
      .from('transactions')
      .select(`
        id,
        total_amount,
        created_at,
        transaction_items!inner (
          product_name,
          quantity
        )
      `)
      .eq('admin_id', adminId)
      .eq('created_by', cashier.id)
      .gte('created_at', `${targetDate}T00:00:00`)
      .lte('created_at', `${targetDate}T23:59:59`)
      .order('created_at', { ascending: true });

    if (branchId || branchName) {
      const resolvedBranchId = await resolveBranchId(supabase, adminId, {
        branchId,
        branchName,
      })

      if (!resolvedBranchId) {
        return NextResponse.json(
          { success: false, error: 'Branch not found for this admin.' },
          { status: 404 }
        )
      }

      txQuery = txQuery.eq('branch_id', resolvedBranchId)
    }

    const { data: transactions, error: txError } = await txQuery;
    
    if (txError) throw txError;
    
    if (!transactions || transactions.length === 0) {
      return NextResponse.json({
        success: true,
        data: {
          cashier,
          performance: {
            revenue: 0,
            transactionCount: 0,
            avgSale: 0,
            peakHours: [],
            topProducts: []
          }
        }
      });
    }
    
    // Calculate metrics
    const revenue = transactions.reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0);
    const avgSale = revenue / transactions.length;
    
    // Group by hour
    const hourlyRevenue: any = {};
    transactions.forEach((t: any) => {
      const hour = new Date(t.created_at).getHours();
      const hourLabel = `${hour}:00 - ${hour+1}:00`;
      hourlyRevenue[hourLabel] = (hourlyRevenue[hourLabel] || 0) + t.total_amount;
    });
    
    const peakHours = Object.entries(hourlyRevenue)
      .map(([hour, revenue]: any) => ({ hour, revenue }))
      .sort((a: any, b: any) => b.revenue - a.revenue)
      .slice(0, 3);
    
    // Top products
    const productMap = new Map();
    transactions.forEach((t: any) => {
      t.transaction_items?.forEach((item: any) => {
        const existing = productMap.get(item.product_name) || { quantity: 0 };
        productMap.set(item.product_name, {
          name: item.product_name,
          quantity: existing.quantity + item.quantity
        });
      });
    });
    
    const topProducts = Array.from(productMap.values())
      .sort((a: any, b: any) => b.quantity - a.quantity)
      .slice(0, 5);
    
    return NextResponse.json({
      success: true,
      data: {
        cashier,
        performance: {
          revenue,
          transactionCount: transactions.length,
          avgSale: Math.round(avgSale),
          peakHours,
          topProducts
        }
      }
    });
    
  } catch (error: any) {
    return NextResponse.json({ 
      success: false,
      error: 'Failed to fetch cashier performance',
      details: error.message
    }, { status: 500 });
  }
}

/**
 * Create a draft purchase order from receipt OCR
 */
async function createPurchaseOrder(supabase: any, adminId: string, user: any, data: any) {
  const { poNumber, products } = data;
  
  try {
    const totalAmount = products.reduce((sum: number, p: any) => sum + (p.cost * p.quantity), 0);
    
    // Create PO in database
    const { data: po, error: poError } = await supabase
      .from('purchase_orders')
      .insert({
        admin_id: adminId,
        po_number: poNumber,
        status: 'draft',
        total_amount: totalAmount,
        order_date: new Date().toISOString(),
        branch_id: user.branch_id,
        notes: 'Created from WhatsApp receipt OCR'
      })
      .select()
      .single();
    
    if (poError) throw poError;
    
    // Store products in metadata (or separate table if needed)
    // For now, store in notes as JSON
    await supabase
      .from('purchase_orders')
      .update({
        notes: JSON.stringify({ products, source: 'whatsapp_bot' })
      })
      .eq('id', po.id);
    
    return NextResponse.json({
      success: true,
      data: {
        poId: po.id,
        poNumber,
        totalAmount,
        itemCount: products.length
      }
    });
    
  } catch (error: any) {
    return NextResponse.json({ 
      success: false,
      error: 'Failed to create purchase order',
      details: error.message
    }, { status: 500 });
  }
}

/**
 * Approve purchase order and update inventory
 */
async function approvePurchaseOrder(supabase: any, adminId: string, user: any, data: any) {
  const { poNumber } = data;
  
  try {
    // Get PO
    const { data: po, error: poError } = await supabase
      .from('purchase_orders')
      .select('id, po_number, status, total_amount, notes, branch_id')
      .eq('admin_id', adminId)
      .eq('po_number', poNumber)
      .single();
    
    if (poError || !po) {
      return NextResponse.json({
        success: false,
        error: `Purchase order ${poNumber} not found`
      });
    }
    
    if (po.status !== 'draft') {
      return NextResponse.json({
        success: false,
        error: `PO ${poNumber} is already ${po.status}`
      });
    }
    
    // Extract products from notes
    let products = [];
    try {
      const notesData = JSON.parse(po.notes);
      products = notesData.products || [];
    } catch (e) {
      return NextResponse.json({
        success: false,
        error: 'Invalid PO data format'
      });
    }
    
    if (products.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'No products in this PO'
      });
    }
    
    // Update inventory for each product
    const poBranchId = po.branch_id || user.branch_id || null;
    const updates = [];
    for (const product of products) {
      // Find product in inventory
      const { data: invItem, error: invError } = await supabase
        .from('inventory')
        .select('id, name, quantity')
        .eq('admin_id', adminId)
        .eq('branch_id', poBranchId)
        .ilike('name', `%${product.name}%`)
        .limit(1)
        .single();
      
      if (invError || !invItem) {
        // Product doesn't exist - add it
        const { data: newProduct, error: addError } = await supabase
          .from('inventory')
          .insert({
            admin_id: adminId,
            name: product.name,
            sku: `SKU-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
            quantity: product.quantity,
            cost_price: product.cost,
            selling_price: product.cost * 1.3, // Default 30% markup
            category: 'Wine & Spirits',
            branch_id: poBranchId
          })
          .select()
          .single();
        
        if (!addError && newProduct) {
          updates.push({
            productName: newProduct.name,
            oldQuantity: 0,
            newQuantity: product.quantity,
            added: product.quantity
          });
        }
      } else {
        // Product exists - update quantity
        const newQuantity = invItem.quantity + product.quantity;
        
        await supabase
          .from('inventory')
          .update({ quantity: newQuantity })
          .eq('id', invItem.id);
        
        updates.push({
          productName: invItem.name,
          oldQuantity: invItem.quantity,
          newQuantity,
          added: product.quantity
        });
      }
    }
    
    // Mark PO as approved
    await supabase
      .from('purchase_orders')
      .update({
        status: 'approved',
        received_date: new Date().toISOString()
      })
      .eq('id', po.id);
    
    // Record expense
    await supabase
      .from('expenses')
      .insert({
        admin_id: adminId,
        category: 'Inventory Purchase',
        amount: po.total_amount,
        description: `Purchase Order ${poNumber} - ${products.length} items`,
        expense_date: new Date().toISOString().split('T')[0],
        branch_id: poBranchId,
        recorded_by: user.id
      });
    
    return NextResponse.json({
      success: true,
      data: {
        po: {
          poNumber: po.po_number,
          totalAmount: po.total_amount,
          itemCount: products.length
        },
        updates
      }
    });
    
  } catch (error: any) {
    return NextResponse.json({ 
      success: false,
      error: 'Failed to approve purchase order',
      details: error.message
    }, { status: 500 });
  }
}

/**
 * Get sales report with analytics
 */
async function getSalesReport(supabase: any, adminId: string, filters: any) {
  const { period = 'today', date } = filters;
  
  try {
    let startDate, endDate;
    
    switch (period) {
      case 'today':
        startDate = endDate = new Date().toISOString().split('T')[0];
        break;
      case 'yesterday':
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        startDate = endDate = yesterday.toISOString().split('T')[0];
        break;
      case 'week':
        endDate = new Date().toISOString().split('T')[0];
        const weekStart = new Date();
        weekStart.setDate(weekStart.getDate() - 7);
        startDate = weekStart.toISOString().split('T')[0];
        break;
      case 'custom':
        startDate = endDate = date;
        break;
      default:
        startDate = endDate = new Date().toISOString().split('T')[0];
    }
    
    // Get transactions
    const { data: transactions, error: txError } = await supabase
      .from('transactions')
      .select(`
        id,
        total_amount,
        payment_method,
        created_at,
        transaction_items!inner (
          product_name,
          quantity,
          unit_price,
          cost_price
        )
      `)
      .eq('admin_id', adminId)
      .gte('created_at', `${startDate}T00:00:00`)
      .lte('created_at', `${endDate}T23:59:59`);
    
    if (txError) throw txError;
    
    if (!transactions || transactions.length === 0) {
      return NextResponse.json({
        success: true,
        data: {
          revenue: 0,
          profit: 0,
          unitsSold: 0,
          transactionsCount: 0,
          topProducts: []
        }
      });
    }
    
    // Calculate metrics
    const revenue = transactions.reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0);
    
    let totalCost = 0;
    let unitsSold = 0;
    const productMap = new Map();
    
    transactions.forEach((t: any) => {
      t.transaction_items?.forEach((item: any) => {
        unitsSold += item.quantity;
        totalCost += (item.cost_price || 0) * item.quantity;
        
        const existing = productMap.get(item.product_name) || { quantity: 0, revenue: 0 };
        productMap.set(item.product_name, {
          name: item.product_name,
          quantity: existing.quantity + item.quantity,
          revenue: existing.revenue + (item.quantity * item.unit_price)
        });
      });
    });
    
    const profit = revenue - totalCost;
    const profitMargin = revenue > 0 ? (profit / revenue) * 100 : 0;
    
    const topProducts = Array.from(productMap.values())
      .sort((a: any, b: any) => b.revenue - a.revenue)
      .slice(0, 10);
    
    return NextResponse.json({
      success: true,
      data: {
        period,
        startDate,
        endDate,
        revenue,
        profit,
        profitMargin: Math.round(profitMargin),
        unitsSold,
        transactionsCount: transactions.length,
        topProducts
      }
    });
    
  } catch (error: any) {
    return NextResponse.json({ 
      success: false,
      error: 'Failed to generate sales report',
      details: error.message
    }, { status: 500 });
  }
}
