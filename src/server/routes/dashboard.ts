import { Hono } from 'hono';
import type { Env } from '../../env';
import type { AuthVariables } from '../auth';
import { todayMYT } from '../lib/dates';
import { calculateMonthlyProfit, type ProfitBreakdown } from '../lib/profit';

export interface BestSellerItem {
  product_id: number;
  product_name: string;
  balang_sold: number;
  revenue_sen: number;
}

export interface DashboardStockItem {
  product_id: number;
  product_name: string;
  stock_balang: number;
  price_sen: number;
}

export interface DashboardResponse {
  month: string;
  sales_sen: number;
  money_received_sen: number;
  unpaid_sen: number;
  all_time_unpaid_sen: number;
  orders_summary: {
    month_total_orders: number;
    month_completed_orders: number;
    active_orders_total: number;
    active_by_status: {
      Baru: number;
      'Dalam proses': number;
      Siap: number;
    };
  };
  profit: ProfitBreakdown;
  best_sellers: BestSellerItem[];
  stock: DashboardStockItem[];
}

export const dashboardRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

dashboardRoutes.get('/', async (c) => {
  const month = c.req.query('month')?.trim() || todayMYT().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return c.json({ error: 'Month must be in YYYY-MM format' }, 400);
  }

  // 1) Month orders aggregates (excluding Dibatalkan)
  const { results: monthOrders } = await c.env.DB.prepare(
    `SELECT
       o.id,
       o.status,
       o.amount_paid_sen,
       o.fulfillment_type,
       o.delivery_charge_sen,
       o.delivery_cost_sen,
       COALESCE(
         (SELECT SUM(oi.quantity_balang * oi.unit_price_sen)
          FROM order_items oi
          WHERE oi.order_id = o.id),
         0
       ) AS items_subtotal_sen
     FROM orders o
     WHERE substr(o.order_date, 1, 7) = ?
       AND o.status != 'Dibatalkan'`
  )
    .bind(month)
    .all<{
      id: number;
      status: string;
      amount_paid_sen: number;
      fulfillment_type: string;
      delivery_charge_sen: number;
      delivery_cost_sen: number;
      items_subtotal_sen: number;
    }>();

  let salesSen = 0;
  let moneyReceivedSen = 0;
  let unpaidSen = 0;
  let deliveryCostSen = 0;
  let monthCompletedOrders = 0;

  for (const ord of monthOrders) {
    const delCharge = ord.fulfillment_type === 'delivery' ? ord.delivery_charge_sen : 0;
    const delCost = ord.fulfillment_type === 'delivery' ? ord.delivery_cost_sen : 0;
    const orderTotal = ord.items_subtotal_sen + delCharge;
    salesSen += orderTotal;
    moneyReceivedSen += ord.amount_paid_sen;
    unpaidSen += Math.max(0, orderTotal - ord.amount_paid_sen);
    deliveryCostSen += delCost;
    if (ord.status === 'Selesai') {
      monthCompletedOrders += 1;
    }
  }

  // 2) All-time unpaid balance across non-cancelled orders
  const allTimeRow = await c.env.DB.prepare(
    `SELECT
       COALESCE(
         SUM(
           MAX(
             0,
             COALESCE(
               (SELECT SUM(oi.quantity_balang * oi.unit_price_sen)
                FROM order_items oi
                WHERE oi.order_id = o.id),
               0
             ) + (CASE WHEN o.fulfillment_type = 'delivery' THEN o.delivery_charge_sen ELSE 0 END)
             - o.amount_paid_sen
           )
         ),
         0
       ) AS all_time_unpaid_sen
     FROM orders o
     WHERE o.status != 'Dibatalkan'`
  ).first<{ all_time_unpaid_sen: number }>();

  // 3) Live active orders breakdown
  const { results: activeRows } = await c.env.DB.prepare(
    `SELECT status, COUNT(*) AS cnt
     FROM orders
     WHERE status IN ('Baru', 'Dalam proses', 'Siap')
     GROUP BY status`
  ).all<{ status: 'Baru' | 'Dalam proses' | 'Siap'; cnt: number }>();

  const activeByStatus = {
    Baru: 0,
    'Dalam proses': 0,
    Siap: 0,
  };
  for (const r of activeRows) {
    activeByStatus[r.status] = r.cnt;
  }
  const activeOrdersTotal =
    activeByStatus.Baru + activeByStatus['Dalam proses'] + activeByStatus.Siap;

  // 4) Ingredient cost from uli doh batches recorded in this month (Option A)
  const prodRow = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(total_cost_sen), 0) AS ingredient_cost_sen
     FROM production_batches
     WHERE substr(batch_date, 1, 7) = ?`
  )
    .bind(month)
    .first<{ ingredient_cost_sen: number }>();
  const ingredientCostSen = prodRow?.ingredient_cost_sen ?? 0;

  // 5) Monthly staff & utilities expenses
  const { results: expRows } = await c.env.DB.prepare(
    `SELECT category, COALESCE(SUM(amount_sen), 0) AS total_sen
     FROM monthly_expenses
     WHERE month_yyyy_mm = ?
     GROUP BY category`
  )
    .bind(month)
    .all<{ category: 'staff' | 'utilities'; total_sen: number }>();

  let staffCostSen = 0;
  let utilitiesCostSen = 0;
  for (const row of expRows) {
    if (row.category === 'staff') staffCostSen = row.total_sen;
    if (row.category === 'utilities') utilitiesCostSen = row.total_sen;
  }

  const profit = calculateMonthlyProfit({
    moneyReceivedSen,
    ingredientCostSen,
    utilitiesCostSen,
    staffCostSen,
    deliveryCostSen,
  });

  // 6) Best sellers in selected month (non-cancelled orders)
  const { results: bestSellers } = await c.env.DB.prepare(
    `SELECT
       oi.product_id AS product_id,
       oi.product_name AS product_name,
       SUM(oi.quantity_balang) AS balang_sold,
       SUM(oi.quantity_balang * oi.unit_price_sen) AS revenue_sen
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     WHERE substr(o.order_date, 1, 7) = ?
       AND o.status != 'Dibatalkan'
     GROUP BY oi.product_id, oi.product_name
     ORDER BY balang_sold DESC, revenue_sen DESC`
  )
    .bind(month)
    .all<BestSellerItem>();

  // 7) Current finished-goods stock across active products
  const { results: stock } = await c.env.DB.prepare(
    `SELECT
       id AS product_id,
       name AS product_name,
       stock_balang,
       price_sen
     FROM products
     WHERE is_active = 1
     ORDER BY stock_balang ASC, name ASC`
  ).all<DashboardStockItem>();

  const payload: DashboardResponse = {
    month,
    sales_sen: salesSen,
    money_received_sen: moneyReceivedSen,
    unpaid_sen: unpaidSen,
    all_time_unpaid_sen: allTimeRow?.all_time_unpaid_sen ?? 0,
    orders_summary: {
      month_total_orders: monthOrders.length,
      month_completed_orders: monthCompletedOrders,
      active_orders_total: activeOrdersTotal,
      active_by_status: activeByStatus,
    },
    profit,
    best_sellers: bestSellers,
    stock,
  };

  return c.json(payload);
});
