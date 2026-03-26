import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

/**
 * WhatsApp Bot Data API
 * 
 * Serves business data to the WhatsApp bot without RLS restrictions
 * Only accessible from localhost for security
 */

export async function GET(request: NextRequest) {
  // Security: Only allow localhost requests
  const host = request.headers.get('host') || '';
  if (!host.includes('localhost') && !host.includes('127.0.0.1')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const searchParams = request.nextUrl.searchParams;
  const adminId = searchParams.get('adminId');
  const dataType = searchParams.get('type'); // 'trending', 'inventory', 'sales', 'branches'

  if (!adminId) {
    return NextResponse.json({ error: 'Missing adminId' }, { status: 400 });
  }

  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );

    switch (dataType) {
      case 'trending':
        return await getTrendingProducts(supabase, adminId);
      
      case 'inventory':
        return await getInventoryData(supabase, adminId);
      
      case 'sales':
        return await getSalesData(supabase, adminId);
      
      case 'branches':
        return await getBranchData(supabase, adminId);
      
      case 'dashboard':
        return await getDashboardData(supabase, adminId);
      
      default:
        return NextResponse.json({ error: 'Invalid type' }, { status: 400 });
    }

  } catch (error: any) {
    console.error('Bot API error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// ==================== DATA FETCHERS ====================

async function getTrendingProducts(supabase: any, adminId: string) {
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  
  const { data: transactions, error } = await supabase
    .from('transactions')
    .select(`
      total_amount,
      transaction_items!inner (
        product_name,
        quantity,
        unit_price
      )
    `)
    .eq('admin_id', adminId)
    .eq('payment_status', 'completed')
    .gte('business_day_date', sevenDaysAgo.toISOString().split('T')[0]);

  if (error) throw error;

  // Count product sales
  const productSales: Record<string, any> = {};
  let totalRevenue = 0;

  transactions?.forEach((t: any) => {
    totalRevenue += t.total_amount || 0;
    
    if (t.transaction_items && Array.isArray(t.transaction_items)) {
      t.transaction_items.forEach((item: any) => {
        const name = item.product_name || 'Unknown';
        const qty = parseInt(item.quantity, 10) || 1;
        const price = parseFloat(item.unit_price) || 0;
        
        if (!productSales[name]) {
          productSales[name] = {
            quantity: 0,
            revenue: 0,
            category: 'Other'
          };
        }
        
        productSales[name].quantity += qty;
        productSales[name].revenue += (price * qty);
      });
    }
  });

  const topProducts = Object.entries(productSales)
    .sort((a: any, b: any) => b[1].quantity - a[1].quantity)
    .slice(0, 10)
    .map(([name, stats]) => ({ name, ...stats }));

  return NextResponse.json({
    topProducts,
    totalRevenue,
    transactionCount: transactions?.length || 0,
    period: '7 days'
  });
}

async function getInventoryData(supabase: any, adminId: string) {
  const { data: inventory, error } = await supabase
    .from('inventory')
    .select('name, quantity, reorder_level, category, selling_price')
    .eq('admin_id', adminId)
    .order('quantity', { ascending: true });

  if (error) throw error;

  const normalizedInventory = (inventory || []).map((item: any) => ({
    ...item,
    reorderLevel: item.reorder_level ?? 5,
    sellingPrice: item.selling_price ?? 0,
  }));

  const outOfStock = normalizedInventory.filter((i: any) => i.quantity === 0);
  const lowStock = normalizedInventory.filter((i: any) => i.quantity > 0 && i.quantity < (i.reorderLevel || 5));
  const okStock = normalizedInventory.filter((i: any) => i.quantity >= (i.reorderLevel || 5));

  return NextResponse.json({
    outOfStock,
    lowStock,
    okStock,
    summary: {
      outOfStockCount: outOfStock.length,
      lowStockCount: lowStock.length,
      okStockCount: okStock.length
    }
  });
}

async function getSalesData(supabase: any, adminId: string) {
  const today = new Date().toISOString().split('T')[0];
  
  const { data: transactions, error } = await supabase
    .from('transactions')
    .select('total_amount, payment_method, business_day_date')
    .eq('admin_id', adminId)
    .gte('business_day_date', today)
    .eq('payment_status', 'completed');

  if (error) throw error;

  const totalSales = transactions?.reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0) || 0;
  const cashSales = transactions?.filter((t: any) => t.payment_method === 'cash')
    .reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0) || 0;
  const mpesaSales = transactions?.filter((t: any) => t.payment_method === 'mpesa')
    .reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0) || 0;
  const creditSales = transactions?.filter((t: any) => t.payment_method === 'credit')
    .reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0) || 0;

  return NextResponse.json({
    totalSales,
    cashSales,
    mpesaSales,
    creditSales,
    transactionCount: transactions?.length || 0,
    averageTransaction: transactions?.length ? totalSales / transactions.length : 0
  });
}

async function getBranchData(supabase: any, adminId: string) {
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  
  const { data: transactions, error } = await supabase
    .from('transactions')
    .select('branch_id, total_amount')
    .eq('admin_id', adminId)
    .eq('payment_status', 'completed')
    .gte('business_day_date', weekAgo.toISOString().split('T')[0]);

  if (error) throw error;

  const branchIds = [...new Set((transactions || []).map((t: any) => t.branch_id).filter(Boolean))];
  let branchNameMap = new Map<string, string>();

  if (branchIds.length > 0) {
    const { data: branches, error: branchesError } = await supabase
      .from('branches')
      .select('id, name')
      .in('id', branchIds);

    if (branchesError) throw branchesError;
    branchNameMap = new Map((branches || []).map((branch: any) => [branch.id, branch.name]));
  }

  const branchStats: Record<string, any> = {};
  
  transactions?.forEach((t: any) => {
    const branch = branchNameMap.get(t.branch_id) || 'Unassigned Branch';
    if (!branchStats[branch]) {
      branchStats[branch] = { revenue: 0, transactions: 0 };
    }
    branchStats[branch].revenue += t.total_amount || 0;
    branchStats[branch].transactions += 1;
  });

  const branches = Object.entries(branchStats)
    .map(([name, stats]) => ({ name, ...stats }))
    .sort((a: any, b: any) => b.revenue - a.revenue);

  return NextResponse.json({ branches });
}

async function getDashboardData(supabase: any, adminId: string) {
  const today = new Date().toISOString().split('T')[0];

  // Business data
  const { data: bizTransactions } = await supabase
    .from('transactions')
    .select('total_amount')
    .eq('admin_id', adminId)
    .gte('business_day_date', today)
    .eq('payment_status', 'completed');

  const { data: bizExpenses } = await supabase
    .from('expenses')
    .select('amount')
    .eq('admin_id', adminId)
    .gte('expense_date', today);

  // Inventory / stock data
  const { data: inventory } = await supabase
    .from('inventory')
    .select('quantity, reorder_level')
    .eq('admin_id', adminId);

  const bizRevenue = bizTransactions?.reduce((sum: number, t: any) => sum + (t.total_amount || 0), 0) || 0;
  const bizExpensesTotal = bizExpenses?.reduce((sum: number, e: any) => sum + e.amount, 0) || 0;
  const bizProfit = bizRevenue - bizExpensesTotal;

  const totalProducts = inventory?.length || 0;
  const outOfStockCount = inventory?.filter((i: any) => i.quantity === 0).length || 0;
  const lowStockCount = inventory?.filter((i: any) => i.quantity > 0 && i.quantity < (i.reorder_level || 5)).length || 0;
  const okStockCount = inventory?.filter((i: any) => i.quantity >= (i.reorder_level || 5)).length || 0;

  return NextResponse.json({
    business: {
      revenue: bizRevenue,
      expenses: bizExpensesTotal,
      profit: bizProfit
    },
    stock: {
      totalProducts,
      outOfStockCount,
      lowStockCount,
      okStockCount
    },
    date: today
  });
}
