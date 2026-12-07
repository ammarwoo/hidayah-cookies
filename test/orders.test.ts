import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index';
import type { OrderDetail } from '../src/server/routes/orders';
import type { ProductWithRecipe } from '../src/server/routes/products';

describe('Orders creation & editing API (Feature 3)', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

  let tartId = 0;
  let semperitId = 0;

  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM order_items'),
      env.DB.prepare('DELETE FROM orders'),
      env.DB.prepare('DELETE FROM recipes'),
      env.DB.prepare('DELETE FROM products'),
    ]);

    const app = createApp();
    const res1 = await app.request(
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
    tartId = ((await res1.json()) as { product: ProductWithRecipe }).product.id;

    const res2 = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Semperit Susu',
          price_rm: '24.00',
          balang_per_uli: 20,
          cost_per_uli_rm: '36.00',
        }),
      },
      devEnv()
    );
    semperitId = ((await res2.json()) as { product: ProductWithRecipe }).product.id;
  });

  it('auto-fills product prices, supports per-order price override without changing product price, and tracks delivery charge vs real cost', async () => {
    const app = createApp();

    const createRes = await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Kak Aishah',
          customer_phone: '012-3456789',
          order_date: '2026-12-07',
          fulfillment_type: 'delivery',
          delivery_charge_rm: '10.00',
          delivery_cost_rm: '14.50',
          notes: 'Event discount on Semperit',
          items: [
            { product_id: tartId, quantity_balang: 2 }, // auto-fill RM 28.00
            { product_id: semperitId, quantity_balang: 3, unit_price_rm: '20.00' }, // override RM 20.00
          ],
        }),
      },
      devEnv()
    );

    expect(createRes.status).toBe(201);
    const { order } = (await createRes.json()) as { order: OrderDetail };
    expect(order.customer_name).toBe('Kak Aishah');
    expect(order.status).toBe('Baru');
    expect(order.payment_status).toBe('unpaid');
    expect(order.items).toHaveLength(2);
    expect(order.items[0].unit_price_sen).toBe(2800);
    expect(order.items[1].unit_price_sen).toBe(2000);
    // Subtotal = 2*2800 + 3*2000 = 5600 + 6000 = 11600; + 1000 delivery charge = 12600
    expect(order.items_subtotal_sen).toBe(11600);
    expect(order.delivery_charge_sen).toBe(1000);
    expect(order.delivery_cost_sen).toBe(1450);
    expect(order.total_sen).toBe(12600);
    expect(order.balance_sen).toBe(12600);

    // Verify Semperit catalog price was NOT mutated
    const prodRes = await app.request(
      `http://example.com/api/products/${semperitId}`,
      {},
      devEnv()
    );
    const { product } = (await prodRes.json()) as { product: ProductWithRecipe };
    expect(product.price_sen).toBe(2400);
  });

  it('supports walk-in "Jualan terus" orders and editing line items and fulfillment', async () => {
    const app = createApp();

    const walkInRes = await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_walk_in: true,
          order_date: '2026-12-07',
          items: [{ product_id: tartId, quantity_balang: 30 }],
        }),
      },
      devEnv()
    );
    expect(walkInRes.status).toBe(201);
    const created = ((await walkInRes.json()) as { order: OrderDetail }).order;
    expect(created.customer_name).toBe('Jualan terus');
    expect(created.fulfillment_type).toBe('pickup');
    expect(created.items[0].suggested_uli).toBe(2); // 30 / 15 = 2 uli

    // Edit order: switch to 16 balang + pickup
    const editRes = await app.request(
      `http://example.com/api/orders/${created.id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Jualan terus',
          order_date: '2026-12-07',
          fulfillment_type: 'pickup',
          items: [{ product_id: tartId, quantity_balang: 16 }],
        }),
      },
      devEnv()
    );
    expect(editRes.status).toBe(200);
    const updated = ((await editRes.json()) as { order: OrderDetail }).order;
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0].quantity_balang).toBe(16);
    expect(updated.items[0].suggested_uli).toBe(2); // 16 / 15 rounds up to 2 uli
    expect(updated.total_sen).toBe(16 * 2800);
  });

  it('transitions orders through Baru -> Dalam proses -> Siap -> Selesai -> Dibatalkan, deducts/restores stock idempotently with negative-stock warning, and filters orders', async () => {
    const app = createApp();

    const createRes = await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Nadia',
          customer_phone: '019-9998888',
          order_date: '2026-12-10',
          items: [{ product_id: tartId, quantity_balang: 5 }],
        }),
      },
      devEnv()
    );
    const { order } = (await createRes.json()) as { order: OrderDetail };

    // Baru -> Dalam proses -> Siap
    for (const st of ['Dalam proses', 'Siap'] as const) {
      const res = await app.request(
        `http://example.com/api/orders/${order.id}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: st }),
        },
        devEnv()
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { order: OrderDetail };
      expect(body.order.status).toBe(st);
    }

    // Active filter includes Siap
    const activeRes = await app.request(
      'http://example.com/api/orders?status=active&month=2026-12&q=Nadia',
      {},
      devEnv()
    );
    expect(((await activeRes.json()) as { orders: OrderDetail[] }).orders).toHaveLength(1);

    // Siap -> Selesai deducts stock (0 -> -5) and emits negative-stock warning without blocking
    const selesaiRes = await app.request(
      `http://example.com/api/orders/${order.id}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Selesai' }),
      },
      devEnv()
    );
    expect(selesaiRes.status).toBe(200);
    const selesaiBody = (await selesaiRes.json()) as {
      order: OrderDetail;
      warnings: string[];
    };
    expect(selesaiBody.order.status).toBe('Selesai');
    expect(selesaiBody.order.completed_at).toBeTruthy();
    expect(selesaiBody.warnings).toHaveLength(1);
    expect(selesaiBody.warnings[0]).toContain('-5 balang');

    // Repeating Selesai is idempotent (stock stays -5)
    await app.request(
      `http://example.com/api/orders/${order.id}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Selesai' }),
      },
      devEnv()
    );
    const prodAfterSelesai = (
      (await (
        await app.request(`http://example.com/api/products/${tartId}`, {}, devEnv())
      ).json()) as { product: ProductWithRecipe }
    ).product;
    expect(prodAfterSelesai.stock_balang).toBe(-5);

    // Cancelling (Selesai -> Dibatalkan) restores stock back to 0
    const cancelRes = await app.request(
      `http://example.com/api/orders/${order.id}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Dibatalkan' }),
      },
      devEnv()
    );
    expect(cancelRes.status).toBe(200);
    const prodAfterCancel = (
      (await (
        await app.request(`http://example.com/api/products/${tartId}`, {}, devEnv())
      ).json()) as { product: ProductWithRecipe }
    ).product;
    expect(prodAfterCancel.stock_balang).toBe(0);
  });
});
