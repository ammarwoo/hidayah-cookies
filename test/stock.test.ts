import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index';
import type { ProductWithRecipe } from '../src/server/routes/products';
import type {
  StockAdjustmentDetail,
  StockOverviewItem,
} from '../src/server/routes/stock';

describe('Finished-Goods Stock & Adjustments API (Feature 7)', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

  let tartId = 0;

  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM stock_adjustments'),
      env.DB.prepare('DELETE FROM production_batches'),
      env.DB.prepare('DELETE FROM order_items'),
      env.DB.prepare('DELETE FROM orders'),
      env.DB.prepare('DELETE FROM recipes'),
      env.DB.prepare('DELETE FROM products'),
    ]);

    const app = createApp();
    const res = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tart Nanas',
          price_rm: '28.00',
          balang_per_uli: 15,
          cost_per_uli_rm: '45.00',
        }),
      },
      devEnv()
    );
    tartId = ((await res.json()) as { product: ProductWithRecipe }).product.id;
  });

  it('reconciles uli production, completed Selesai orders, and breakage/gift/sample/correction adjustments', async () => {
    const app = createApp();

    // 1) Bake 2 uli = +30 balang
    await app.request(
      'http://example.com/api/production',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: tartId,
          uli_count: 2,
          batch_date: '2026-12-08',
        }),
      },
      devEnv()
    );

    // 2) Complete an order of 10 balang -> -10 (20 left)
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_walk_in: true,
          status: 'Selesai',
          payment_status: 'paid',
          order_date: '2026-12-08',
          items: [{ product_id: tartId, quantity_balang: 10 }],
        }),
      },
      devEnv()
    );

    // 3) Active order of 4 balang (reserved, not deducted yet)
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Amira',
          order_date: '2026-12-08',
          items: [{ product_id: tartId, quantity_balang: 4 }],
        }),
      },
      devEnv()
    );

    // 4) Breakage of 2 balang -> -2 (18 left) & Sample of 1 balang -> -1 (17 left)
    const breakRes = await app.request(
      'http://example.com/api/stock/adjustments',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: tartId,
          reason: 'breakage',
          quantity: 2,
          adjusted_at: '2026-12-08',
          notes: 'Dropped box',
        }),
      },
      devEnv()
    );
    expect(breakRes.status).toBe(201);

    const sampleRes = await app.request(
      'http://example.com/api/stock/adjustments',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: tartId,
          reason: 'sample',
          quantity: 1,
          adjusted_at: '2026-12-08',
          notes: 'Bazaar tasting',
        }),
      },
      devEnv()
    );
    expect(sampleRes.status).toBe(201);
    const sampleBody = (await sampleRes.json()) as {
      adjustment: StockAdjustmentDetail;
      new_stock_balang: number;
    };
    expect(sampleBody.new_stock_balang).toBe(17);

    // Overview verifies produced (30) - sold (10) + adjusted (-3) = 17; reserved = 4 -> available = 13
    const overviewRes = await app.request('http://example.com/api/stock', {}, devEnv());
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as { stock: StockOverviewItem[] };
    expect(overview.stock[0]).toMatchObject({
      product_id: tartId,
      produced_balang: 30,
      sold_selesai_balang: 10,
      adjusted_balang: -3,
      stock_balang: 17,
      reserved_active_balang: 4,
      available_after_active_balang: 13,
      stock_retail_value_sen: 17 * 2800,
    });

    // Undo sample adjustment -> stock restored to 18
    const undoRes = await app.request(
      `http://example.com/api/stock/adjustments/${sampleBody.adjustment.id}`,
      { method: 'DELETE' },
      devEnv()
    );
    expect(undoRes.status).toBe(200);
    const prodAfterUndo = (
      (await (
        await app.request(`http://example.com/api/products/${tartId}`, {}, devEnv())
      ).json()) as { product: ProductWithRecipe }
    ).product;
    expect(prodAfterUndo.stock_balang).toBe(18);
  });
});
