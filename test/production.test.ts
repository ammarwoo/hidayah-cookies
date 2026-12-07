import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index';
import type {
  ProductionBatchDetail,
  ProductionPlanItem,
} from '../src/server/routes/production';
import type { ProductWithRecipe } from '../src/server/routes/products';

describe('Production (Uli Doh) & Planner API (Feature 6)', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

  let tartId = 0;

  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.batch([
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

  it('suggests uli rounded up for active orders, records batches into finished-goods stock, snapshots ingredient cost, and reverses stock on delete', async () => {
    const app = createApp();

    // Active order of 20 balang -> needs 2 uli (30 balang -> 10 extra stock)
    await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Hana',
          order_date: '2026-12-08',
          items: [{ product_id: tartId, quantity_balang: 20 }],
        }),
      },
      devEnv()
    );

    const planRes = await app.request(
      'http://example.com/api/production/plan',
      {},
      devEnv()
    );
    expect(planRes.status).toBe(200);
    const { plan } = (await planRes.json()) as { plan: ProductionPlanItem[] };
    expect(plan[0]).toMatchObject({
      product_id: tartId,
      active_ordered_balang: 20,
      order_suggested_uli: 2,
      net_needed_balang: 20,
      net_suggested_uli: 2,
      extra_stock_after_bake_balang: 10,
    });

    // Owner records 2 uli batch (auto-yields 30 balang, ingredient cost 2 * RM45 = RM90)
    const batchRes = await app.request(
      'http://example.com/api/production',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: tartId,
          uli_count: 2,
          batch_date: '2026-12-08',
          notes: 'Morning bake',
        }),
      },
      devEnv()
    );
    expect(batchRes.status).toBe(201);
    const batchBody = (await batchRes.json()) as {
      batch: ProductionBatchDetail;
      new_stock_balang: number;
    };
    expect(batchBody.batch.balang_produced).toBe(30);
    expect(batchBody.batch.total_cost_sen).toBe(9000);
    expect(batchBody.new_stock_balang).toBe(30);

    // Planner now sees 30 stock >= 20 active ordered -> 0 net_suggested_uli
    const planAfter = (
      (await (
        await app.request('http://example.com/api/production/plan', {}, devEnv())
      ).json()) as { plan: ProductionPlanItem[] }
    ).plan;
    expect(planAfter[0].net_suggested_uli).toBe(0);

    // Monthly list summary
    const listRes = await app.request(
      'http://example.com/api/production?month=2026-12',
      {},
      devEnv()
    );
    const listBody = (await listRes.json()) as {
      batches: ProductionBatchDetail[];
      summary: { total_uli: number; total_balang: number; total_ingredient_cost_sen: number };
    };
    expect(listBody.batches).toHaveLength(1);
    expect(listBody.summary).toEqual({
      total_uli: 2,
      total_balang: 30,
      total_ingredient_cost_sen: 9000,
    });

    // Delete batch reverses stock back to 0
    const delRes = await app.request(
      `http://example.com/api/production/${batchBody.batch.id}`,
      { method: 'DELETE' },
      devEnv()
    );
    expect(delRes.status).toBe(200);
    const prodAfterDel = (
      (await (
        await app.request(`http://example.com/api/products/${tartId}`, {}, devEnv())
      ).json()) as { product: ProductWithRecipe }
    ).product;
    expect(prodAfterDel.stock_balang).toBe(0);
  });
});
