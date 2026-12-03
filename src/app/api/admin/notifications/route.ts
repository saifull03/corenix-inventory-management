import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

const DEFAULT_MIN_STOCK = 5;
// Sales branches whose stock counts toward product availability.
// Branch 4 (CORENIX RMA & Service Hub) is a service hub, not a sales
// branch, so it is excluded unless explicitly requested.
const SALES_BRANCH_IDS = [1, 2, 3];

// The admin UI polls this endpoint every 30s from two components at
// once, and each run aggregates orders + stock alerts over the whole
// catalogue. A 30s in-memory cache (per branch filter) makes repeat
// polls nearly free; the data is advisory and already poll-based.
const notifCache = new Map<string, { at: number; payload: any }>();
const NOTIF_TTL_MS = 30_000;

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const branch = searchParams.get('branch'); // 'all', 'shop1', 'shop2', 'wh', 'rma', or branch ID

    const cacheKey = branch || 'all';
    const cached = notifCache.get(cacheKey);
    if (cached && Date.now() - cached.at < NOTIF_TTL_MS) {
      return NextResponse.json(cached.payload);
    }

    // 1. Fetch recent orders (last 48 hours or latest 25 orders)
    let orderSql = `
      SELECT o.id, o.order_number, o.customer_id, o.branch_id, o.order_status, o.payment_status,
             o.total_amount, o.created_at, o.payment_method,
             c.name as customer_name, c.phone as customer_phone,
             b.name as branch_name, b.code as branch_code
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      LEFT JOIN branches b ON o.branch_id = b.id
    `;
    const orderParams: any[] = [];

    if (branch && branch !== 'all') {
      if (branch === 'shop1') {
        orderSql += ` WHERE b.code LIKE '%SHOP-1%' OR b.id = 2`;
      } else if (branch === 'shop2') {
        orderSql += ` WHERE b.code LIKE '%SHOP-2%' OR b.id = 3`;
      } else if (branch === 'wh') {
        orderSql += ` WHERE b.code LIKE '%WH%' OR b.id = 1`;
      } else if (branch === 'rma') {
        orderSql += ` WHERE b.code LIKE '%RMA%' OR b.id = 4`;
      } else if (!isNaN(Number(branch))) {
        orderSql += ` WHERE o.branch_id = ?`;
        orderParams.push(Number(branch));
      }
    }

    orderSql += ` ORDER BY o.created_at DESC LIMIT 20`;

    const rawOrders = await query<any[]>(orderSql, orderParams);

    // 2. Fetch Low Stock & Out of Stock products — ONE alert per product,
    // aggregated across the sales branches.
    //
    // The old logic alerted on every inventory ROW at or below a flat
    // threshold of 10. Every product has a row in every branch (including
    // the RMA service hub), so a product that was never stocked produced
    // four duplicate "Out of Stock" alarms, and normally-stocked items
    // (5-10 units) were permanently flagged. The rules now are:
    //  - Low stock: total available > 0 and <= the product's own
    //    min_stock_level.
    //  - Out of stock: total available = 0 AND the product has stock or
    //    sales history (it was stocked/sold before), or it is still
    //    marked 'In Stock'. Never-stocked catalogue items do not alert;
    //    they are unstocked listings, not stock-outs.
    //  - Published products only.
    let branchIds = SALES_BRANCH_IDS;
    if (branch && branch !== 'all') {
      if (branch === 'shop1') branchIds = [2];
      else if (branch === 'shop2') branchIds = [3];
      else if (branch === 'wh') branchIds = [1];
      else if (branch === 'rma') branchIds = [4];
      else if (!isNaN(Number(branch))) branchIds = [Number(branch)];
    }
    const singleBranch = branchIds.length === 1;

    const stockSql = `
      SELECT p.id as product_id, p.name as product_name, p.sku,
             (SELECT image_url FROM product_images WHERE product_id = p.id LIMIT 1) as image,
             p.selling_price, p.stock_status,
             SUM(inv.quantity - COALESCE(inv.reserved_qty, 0)) as available_qty,
             MAX(COALESCE(inv.min_stock_level, ${DEFAULT_MIN_STOCK})) as min_stock_level,
             STRING_AGG(DISTINCT b.name, ', ') as branch_names,
             (EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id)
              OR EXISTS (SELECT 1 FROM inventory_transactions it WHERE it.product_id = p.id)) as has_history
      FROM inventory inv
      JOIN products p ON inv.product_id = p.id
      JOIN branches b ON inv.branch_id = b.id
      WHERE p.status = 'published' AND inv.branch_id IN (${branchIds.join(',')})
      GROUP BY p.id, p.name, p.sku, p.selling_price, p.stock_status
      HAVING SUM(inv.quantity - COALESCE(inv.reserved_qty, 0)) <= MAX(COALESCE(inv.min_stock_level, ${DEFAULT_MIN_STOCK}))
      ORDER BY available_qty ASC, p.name ASC
    `;

    const rawStockAll = await query<any[]>(stockSql, []);
    // Drop never-stocked zero rows: a product at 0 with no history that is
    // already marked Out of Stock is not an alert.
    const rawStockFiltered = rawStockAll.filter((stk) => {
      const avail = Number(stk.available_qty || 0);
      if (avail > 0) return true;
      return Boolean(stk.has_history) || stk.stock_status === 'In Stock';
    });
    const rawStock = rawStockFiltered.slice(0, 50);

    // 3. Format notifications into standard schema
    const notifications: Array<{
      id: string;
      category: 'order' | 'low_stock';
      type: 'new_order' | 'low_stock' | 'out_of_stock';
      title: string;
      message: string;
      details?: string;
      time: string;
      timestamp: number;
      link: string;
      severity: 'info' | 'warning' | 'critical';
      stock?: number;
      safeStockThreshold: number;
      orderNumber?: string;
      orderStatus?: string;
      amount?: number;
      customerName?: string;
      branchName?: string;
      sku?: string;
      productId?: number;
    }> = [];

    // Format orders
    for (const ord of rawOrders) {
      const isPos = ord.order_number?.startsWith('POS-') || ord.payment_method === 'cash';
      const createdAtDate = new Date(ord.created_at);
      const isRecent = (Date.now() - createdAtDate.getTime()) < 24 * 60 * 60 * 1000;

      notifications.push({
        id: `order-${ord.id}`,
        category: 'order',
        type: 'new_order',
        title: isPos ? `New POS Sale: ${ord.order_number}` : `New Online Order: ${ord.order_number}`,
        message: `${ord.customer_name || 'Walk-in Customer'} • ৳${Number(ord.total_amount || 0).toLocaleString()}`,
        details: `Branch: ${ord.branch_name || 'Main'} • Status: ${ord.order_status?.toUpperCase() || 'COMPLETED'}`,
        time: ord.created_at,
        timestamp: createdAtDate.getTime(),
        link: `/admin/orders?search=${encodeURIComponent(ord.order_number)}`,
        severity: isRecent ? 'info' : 'info',
        orderNumber: ord.order_number,
        orderStatus: ord.order_status,
        amount: Number(ord.total_amount || 0),
        customerName: ord.customer_name || 'Walk-in Customer',
        branchName: ord.branch_name || 'Main Branch',
        safeStockThreshold: DEFAULT_MIN_STOCK,
      });
    }

    // Format low stock — counts cover the full alert set, the list is capped
    let outOfStockCount = 0;
    let lowStockCount = 0;
    for (const stk of rawStockFiltered) {
      if (Number(stk.available_qty || 0) <= 0) outOfStockCount++;
      else lowStockCount++;
    }

    for (const stk of rawStock) {
      const avail = Math.max(0, Number(stk.available_qty || 0));
      const isOut = avail <= 0;
      const minStock = Number(stk.min_stock_level || DEFAULT_MIN_STOCK);
      const where = singleBranch ? `in ${stk.branch_names}` : 'across all branches';

      notifications.push({
        id: `stock-${stk.product_id}`,
        category: 'low_stock',
        type: isOut ? 'out_of_stock' : 'low_stock',
        title: isOut ? `Out of Stock: ${stk.product_name}` : `Low Stock Alert: ${stk.product_name}`,
        message: isOut
          ? `0 units remaining ${where} (Safe stock: ${minStock})`
          : `Only ${avail} unit${avail === 1 ? '' : 's'} left ${where} (Safe stock: ${minStock})`,
        details: `SKU: ${stk.sku} • Price: ৳${Number(stk.selling_price || 0).toLocaleString()}`,
        time: new Date().toISOString(),
        timestamp: Date.now() - (avail * 60000), // Sort 0 stock higher
        link: `/admin/inventory?sku=${encodeURIComponent(stk.sku)}`,
        severity: isOut ? 'critical' : 'warning',
        stock: avail,
        safeStockThreshold: minStock,
        sku: stk.sku,
        productId: stk.product_id,
        branchName: stk.branch_names,
      });
    }

    // Sort all combined by timestamp desc
    notifications.sort((a, b) => {
      // Critical stock alerts first, then newest
      if (a.severity === 'critical' && b.severity !== 'critical') return -1;
      if (b.severity === 'critical' && a.severity !== 'critical') return 1;
      return b.timestamp - a.timestamp;
    });

    const payload = {
      success: true,
      notifications,
      safeStockThreshold: DEFAULT_MIN_STOCK,
      stats: {
        totalCount: notifications.length,
        newOrdersCount: rawOrders.length,
        lowStockCount: lowStockCount,
        outOfStockCount: outOfStockCount,
        totalStockAlerts: rawStockFiltered.length,
      },
    };
    notifCache.set(cacheKey, { at: Date.now(), payload });
    return NextResponse.json(payload);
  } catch (error: any) {
    console.error('Fetch notifications error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch notifications' }, { status: 500 });
  }
}
