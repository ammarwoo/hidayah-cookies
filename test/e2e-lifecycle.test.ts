import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createApp } from '../src/server/index';
import type { DashboardResponse } from '../src/server/routes/dashboard';
import type { OrderDetail } from '../src/server/routes/orders';
import type { ProductWithRecipe } from '../src/server/routes/products';
import type { StockOverviewItem } from '../src/server/routes/stock';

describe('End-to-End Business Lifecycle & Edge Cases (Feature 12)', () => {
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

  it('validates calendar date edge cases and reconciles stock + amount_paid when editing a paid Selesai order', async () => {
    const app = createApp();

    const pRes = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Makmur',
          price_rm: '25.00',
          balang_per_uli: 20,
          cost_per_uli_rm: '30.00',
        }),
      },
      devEnv()
    );
    const makmur = ((await pRes.json()) as { product: ProductWithRecipe }).product;

    // Invalid calendar date (Feb 30) is rejected with 400
    const badDateRes = await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Test',
          order_date: '2026-02-30',
          items: [{ product_id: makmur.id, quantity_balang: 1 }],
        }),
      },
      devEnv()
    );
    expect(badDateRes.status).toBe(400);

    // Bake 1 uli = 20 balang
    await app.request(
      'http://example.com/api/production',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: makmur.id,
          uli_count: 1,
          batch_date: '2026-12-01',
        }),
      },
      devEnv()
    );

    // Paid & Selesai order of 4 balang (RM 100 paid, stock becomes 16)
    const oRes = await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_walk_in: true,
          status: 'Selesai',
          payment_status: 'paid',
          order_date: '2026-12-02',
          items: [{ product_id: makmur.id, quantity_balang: 4 }],
        }),
      },
      devEnv()
    );
    const created = ((await oRes.json()) as { order: OrderDetail }).order;
    expect(created.amount_paid_sen).toBe(10000);

    // Edit Selesai order down to 2 balang -> caps amount_paid_sen at 5000 (RM 50) & restores 2 balang (stock = 18)
    const editRes = await app.request(
      `http://example.com/api/orders/${created.id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Jualan terus',
          order_date: '2026-12-02',
          fulfillment_type: 'pickup',
          items: [{ product_id: makmur.id, quantity_balang: 2 }],
        }),
      },
      devEnv()
    );
    expect(editRes.status).toBe(200);
    const edited = ((await editRes.json()) as { order: OrderDetail }).order;
    expect(edited.total_sen).toBe(5000);
    expect(edited.amount_paid_sen).toBe(5000);
    expect(edited.payment_status).toBe('paid');

    const prodCheck = (
      (await (
        await app.request(`http://example.com/api/products/${makmur.id}`, {}, devEnv())
      ).json()) as { product: ProductWithRecipe }
    ).product;
    expect(prodCheck.stock_balang).toBe(18);
  });

  it('runs a full monthly cookie business simulation and reconciles stock, profit, and Excel workbook', async () => {
    const app = createApp();

    // 1) Setup 2 products + recipes
    const tart = (
      (await (
        await app.request(
          'http://example.com/api/products',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: 'Tart Nanas',
              price_rm: '28.00',
              balang_per_uli: 15,
              ingredients_text: 'Butter, Flour, Pineapple jam, Egg yolk',
              cost_per_uli_rm: '45.00',
            }),
          },
          devEnv()
        )
      ).json()) as { product: ProductWithRecipe }
    ).product;

    const almond = (
      (await (
        await app.request(
          'http://example.com/api/products',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: 'Almond London',
              price_rm: '32.00',
              balang_per_uli: 15,
              ingredients_text: 'Butter, Flour, Almonds, Chocolate',
              cost_per_uli_rm: '60.00',
            }),
          },
          devEnv()
        )
      ).json()) as { product: ProductWithRecipe }
    ).product;

    // 2) Bake batches: 6 uli Tart (90 balang, RM 270) + 4 uli Almond (60 balang, RM 240) => Total ingredient cost RM 510
    await app.request(
      'http://example.com/api/production',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: tart.id,
          uli_count: 6,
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
          product_id: almond.id,
          uli_count: 4,
          batch_date: '2026-12-03',
        }),
      },
      devEnv()
    );

    // 3) WhatsApp delivery order with event discount on Almond + Lalamove delivery -> completed & fully paid
    // 50 Tart * RM28 = RM1400; 30 Almond * RM30 (discount) = RM900; + RM20 delivery charge = RM2320 received; RM25 real Lalamove cost
    const waRes = await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Puan Salmah',
          customer_phone: '012-8889999',
          order_date: '2026-12-05',
          fulfillment_type: 'delivery',
          delivery_charge_rm: '20.00',
          delivery_cost_rm: '25.00',
          payment_status: 'deposit',
          amount_paid_rm: '500.00',
          items: [
            { product_id: tart.id, quantity_balang: 50 },
            { product_id: almond.id, quantity_balang: 30, unit_price_rm: '30.00' },
          ],
        }),
      },
      devEnv()
    );
    const waOrder = ((await waRes.json()) as { order: OrderDetail }).order;

    // Progress Puan Salmah: Baru -> Dalam proses -> Siap -> Selesai & Paid in full
    await app.request(
      `http://example.com/api/orders/${waOrder.id}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Dalam proses' }),
      },
      devEnv()
    );
    await app.request(
      `http://example.com/api/orders/${waOrder.id}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Siap' }),
      },
      devEnv()
    );
    await app.request(
      `http://example.com/api/orders/${waOrder.id}/payment`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payment_status: 'paid' }),
      },
      devEnv()
    );
    await app.request(
      `http://example.com/api/orders/${waOrder.id}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Selesai' }),
      },
      devEnv()
    );

    // 4) Bazaar walk-in sale ("Jualan terus"): 20 Tart * RM28 = RM560 + 15 Almond * RM32 = RM480 => RM1040 received
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_walk_in: true,
          status: 'Selesai',
          payment_status: 'paid',
          order_date: '2026-12-07',
          items: [
            { product_id: tart.id, quantity_balang: 20 },
            { product_id: almond.id, quantity_balang: 15 },
          ],
        }),
      },
      devEnv()
    );

    // 5) Active deposit order: 10 Tart * RM28 = RM280 sales, RM100 deposit received, RM180 unpaid
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Encik Hafiz',
          status: 'Baru',
          payment_status: 'deposit',
          amount_paid_rm: '100.00',
          order_date: '2026-12-10',
          items: [{ product_id: tart.id, quantity_balang: 10 }],
        }),
      },
      devEnv()
    );

    // 6) Stock adjustments: 1 Tart breakage, 2 Almond gift
    await app.request(
      'http://example.com/api/stock/adjustments',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: tart.id,
          reason: 'breakage',
          quantity: 1,
          adjusted_at: '2026-12-08',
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
          product_id: almond.id,
          reason: 'gift',
          quantity: 2,
          adjusted_at: '2026-12-08',
        }),
      },
      devEnv()
    );

    // 7) Monthly expenses: Staff Siti RM 1,700 + Utilities RM 180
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
    await app.request(
      'http://example.com/api/expenses',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month_yyyy_mm: '2026-12',
          category: 'utilities',
          label: 'Electricity & Water',
          amount_rm: '180.00',
        }),
      },
      devEnv()
    );

    // 8) Verify Stock reconciliation:
    // Tart: 90 produced - 70 Selesai - 1 breakage = 19 on hand (10 reserved -> 9 available)
    // Almond: 60 produced - 45 Selesai - 2 gift = 13 on hand
    const stockRes = await app.request('http://example.com/api/stock', {}, devEnv());
    const { stock } = (await stockRes.json()) as { stock: StockOverviewItem[] };
    const almondStock = stock.find((s) => s.product_id === almond.id)!;
    const tartStock = stock.find((s) => s.product_id === tart.id)!;
    expect(tartStock.stock_balang).toBe(19);
    expect(tartStock.available_after_active_balang).toBe(9);
    expect(almondStock.stock_balang).toBe(13);

    // 9) Verify Dashboard profit math:
    // Sales = 2320 + 1040 + 280 = RM 3,640.00 (364000 sen)
    // Money received = 2320 + 1040 + 100 = RM 3,460.00 (346000 sen)
    // Unpaid = RM 180.00 (18000 sen)
    // Expenses = 510 (ingredients) + 180 (utilities) + 1700 (staff) + 25 (delivery) = RM 2,415.00 (241500 sen)
    // Profit = 3460 - 2415 = RM 1,045.00 (104500 sen)
    const dash = (
      await (
        await app.request('http://example.com/api/dashboard?month=2026-12', {}, devEnv())
      ).json()
    ) as DashboardResponse;
    expect(dash.sales_sen).toBe(364000);
    expect(dash.money_received_sen).toBe(346000);
    expect(dash.unpaid_sen).toBe(18000);
    expect(dash.profit.total_expenses_sen).toBe(241500);
    expect(dash.profit.monthly_profit_sen).toBe(104500);

    // 10) Verify Excel workbook contains all rows across all 6 sheets
    const excelRes = await app.request(
      'http://example.com/api/export/excel',
      {},
      devEnv()
    );
    const wb = XLSX.read(new Uint8Array(await excelRes.arrayBuffer()), {
      type: 'array',
    });
    expect(XLSX.utils.sheet_to_json(wb.Sheets['Orders'])).toHaveLength(3);
    expect(XLSX.utils.sheet_to_json(wb.Sheets['Order Items'])).toHaveLength(5);
    expect(XLSX.utils.sheet_to_json(wb.Sheets['Products'])).toHaveLength(2);
    expect(XLSX.utils.sheet_to_json(wb.Sheets['Production'])).toHaveLength(2);
    expect(XLSX.utils.sheet_to_json(wb.Sheets['Stock Adjustments'])).toHaveLength(2);
    expect(XLSX.utils.sheet_to_json(wb.Sheets['Expenses'])).toHaveLength(2);
  });
});
