import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createApp } from '../src/server/index';
import type { ProductWithRecipe } from '../src/server/routes/products';

describe('Full-History Excel (.xlsx) Export for Power BI (Feature 10)', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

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
  });

  it('exports all historical data across 6 typed sheets for Power BI', async () => {
    const app = createApp();

    // Seed multi-month data (Nov + Dec)
    const pRes = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tart Nanas',
          price_rm: '28.00',
          balang_per_uli: 15,
          ingredients_text: 'Butter, Flour, Jam',
          cost_per_uli_rm: '45.00',
        }),
      },
      devEnv()
    );
    const productId = ((await pRes.json()) as { product: ProductWithRecipe }).product
      .id;

    // Nov production + order
    await app.request(
      'http://example.com/api/production',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: productId,
          uli_count: 2,
          batch_date: '2026-11-15',
        }),
      },
      devEnv()
    );
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Nov Customer',
          status: 'Selesai',
          payment_status: 'paid',
          order_date: '2026-11-20',
          items: [{ product_id: productId, quantity_balang: 5 }],
        }),
      },
      devEnv()
    );

    // Dec order + stock adjustment + expense
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Dec Customer',
          status: 'Baru',
          payment_status: 'deposit',
          amount_paid_rm: '20.00',
          order_date: '2026-12-07',
          items: [{ product_id: productId, quantity_balang: 2 }],
        }),
      },
      devEnv()
    );
    await app.request(
      'http://example.com/api/stock/adjustments',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: productId,
          reason: 'sample',
          quantity: 1,
          adjusted_at: '2026-12-07',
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
          category: 'staff',
          label: 'Siti',
          amount_rm: '1700.00',
        }),
      },
      devEnv()
    );

    const exportRes = await app.request(
      'http://example.com/api/export/excel',
      {},
      devEnv()
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('Content-Type')).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    expect(exportRes.headers.get('Content-Disposition')).toContain('.xlsx');

    const arrayBuf = await exportRes.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(arrayBuf), { type: 'array' });

    expect(wb.SheetNames).toEqual([
      'Orders',
      'Order Items',
      'Products',
      'Production',
      'Stock Adjustments',
      'Expenses',
    ]);

    const ordersSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets['Orders']
    );
    expect(ordersSheet).toHaveLength(2);
    expect(ordersSheet[0]).toMatchObject({
      customer_name: 'Nov Customer',
      month: '2026-11',
      total_rm: 140,
      amount_paid_rm: 140,
      balance_rm: 0,
    });
    expect(ordersSheet[1]).toMatchObject({
      customer_name: 'Dec Customer',
      month: '2026-12',
      total_rm: 56,
      amount_paid_rm: 20,
      balance_rm: 36,
    });

    const expensesSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets['Expenses']
    );
    expect(expensesSheet).toHaveLength(1);
    expect(expensesSheet[0]).toMatchObject({
      month: '2026-12',
      category: 'staff',
      label: 'Siti',
      amount_rm: 1700,
    });
  });
});
