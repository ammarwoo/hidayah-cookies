import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index';
import type { DashboardResponse } from '../src/server/routes/dashboard';
import type { ProductWithRecipe } from '../src/server/routes/products';

describe('Monthly Profit & KPI Dashboard API (Feature 9)', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

  let tartId = 0;
  let semperitId = 0;

  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM monthly_expenses'),
      env.DB.prepare('DELETE FROM stock_adjustments'),
      env.DB.prepare('DELETE FROM production_batches'),
      env.DB.prepare('DELETE FROM order_items'),
      env.DB.prepare('DELETE FROM orders'),
      env.DB.prepare('DELETE FROM recipes'),
      env.DB.prepare('DELETE FROM products'),
    ]);

    const app = createApp();
    const r1 = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tart Nanas',
          price_rm: '30.00',
          balang_per_uli: 15,
          cost_per_uli_rm: '45.00',
        }),
      },
      devEnv()
    );
    tartId = ((await r1.json()) as { product: ProductWithRecipe }).product.id;

    const r2 = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Semperit Susu',
          price_rm: '25.00',
          balang_per_uli: 20,
          cost_per_uli_rm: '35.00',
        }),
      },
      devEnv()
    );
    semperitId = ((await r2.json()) as { product: ProductWithRecipe }).product.id;
  });

  it('computes monthly sales, money received, unpaid balance, Option A ingredient cost, staff/utilities/delivery expenses, best sellers, and profit', async () => {
    const app = createApp();

    // 1) Bake 4 uli Tart Nanas (4 * RM45 = RM 180) + 2 uli Semperit (2 * RM35 = RM 70) -> Ingredient cost = RM 250.00 (25000 sen)
    await app.request(
      'http://example.com/api/production',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: tartId,
          uli_count: 4,
          batch_date: '2026-12-03',
        }),
      },
      devEnv()
    );
    await app.request(
      'http://example.com/api/production',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: semperitId,
          uli_count: 2,
          batch_date: '2026-12-04',
        }),
      },
      devEnv()
    );

    // 2) Order 1 (Selesai, Fully Paid, Delivery):
    // 40 Tart Nanas * RM30 = RM1200 + RM15 customer delivery charge = RM1215 sales & received; RM18 real Lalamove cost
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Kak Zura',
          status: 'Selesai',
          payment_status: 'paid',
          fulfillment_type: 'delivery',
          delivery_charge_rm: '15.00',
          delivery_cost_rm: '18.00',
          order_date: '2026-12-05',
          items: [{ product_id: tartId, quantity_balang: 40 }],
        }),
      },
      devEnv()
    );

    // 3) Order 2 (Dalam proses, Deposit RM500):
    // 50 Semperit * RM25 = RM1250 sales, RM500 received, RM750 unpaid
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Corporate Event',
          status: 'Dalam proses',
          payment_status: 'deposit',
          amount_paid_rm: '500.00',
          order_date: '2026-12-06',
          items: [{ product_id: semperitId, quantity_balang: 50 }],
        }),
      },
      devEnv()
    );

    // 4) Cancelled order (Dibatalkan) should be excluded from sales/unpaid/best sellers
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Cancelled Buyer',
          status: 'Dibatalkan',
          order_date: '2026-12-06',
          items: [{ product_id: tartId, quantity_balang: 99 }],
        }),
      },
      devEnv()
    );

    // 5) Monthly expenses: Staff RM 800 + Utilities RM 120
    await app.request(
      'http://example.com/api/expenses',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month_yyyy_mm: '2026-12',
          category: 'staff',
          label: 'Part-time helper',
          amount_rm: '800.00',
        }),
      },
      devEnv()
    );
    await app.request(
      'http://example.com/api/expenses',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month_yyyy_mm: '2026-12',
          category: 'utilities',
          label: 'Electricity & Gas',
          amount_rm: '120.00',
        }),
      },
      devEnv()
    );

    const dashRes = await app.request(
      'http://example.com/api/dashboard?month=2026-12',
      {},
      devEnv()
    );
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as DashboardResponse;

    // Sales = 1215.00 + 1250.00 = 2465.00 (246500 sen)
    expect(dash.sales_sen).toBe(246500);
    // Money received = 1215.00 + 500.00 = 1715.00 (171500 sen)
    expect(dash.money_received_sen).toBe(171500);
    // Unpaid = 750.00 (75000 sen)
    expect(dash.unpaid_sen).toBe(75000);
    // Active orders = 1 ('Dalam proses')
    expect(dash.orders_summary.active_orders_total).toBe(1);
    expect(dash.orders_summary.active_by_status['Dalam proses']).toBe(1);
    // Expenses = 250.00 (ingredients) + 120.00 (utilities) + 800.00 (staff) + 18.00 (delivery) = 1188.00 (118800 sen)
    expect(dash.profit).toEqual({
      money_received_sen: 171500,
      ingredient_cost_sen: 25000,
      utilities_cost_sen: 12000,
      staff_cost_sen: 80000,
      delivery_cost_sen: 1800,
      total_expenses_sen: 118800,
      // Profit = 1715.00 - 1188.00 = 527.00 (52700 sen)
      monthly_profit_sen: 52700,
    });
    // Best sellers: Semperit (50 balang) first, Tart Nanas (40 balang) second
    expect(dash.best_sellers.map((b) => b.product_name)).toEqual([
      'Semperit Susu',
      'Tart Nanas',
    ]);
  });
});
