import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index';
import type { OrderDetail } from '../src/server/routes/orders';
import type { ProductWithRecipe } from '../src/server/routes/products';

describe('Payment & Deposit Tracking API (Feature 5)', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

  let tartId = 0;

  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.batch([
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
          price_rm: '30.00',
          balang_per_uli: 15,
          cost_per_uli_rm: '45.00',
        }),
      },
      devEnv()
    );
    tartId = ((await res.json()) as { product: ProductWithRecipe }).product.id;
  });

  it('tracks unpaid -> deposit -> fully paid transitions, calculates unpaid balance, and rejects overpayment', async () => {
    const app = createApp();

    // Create RM 120 order (4 balang * RM 30)
    const createRes = await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: 'Farah',
          order_date: '2026-12-07',
          items: [{ product_id: tartId, quantity_balang: 4 }],
        }),
      },
      devEnv()
    );
    const created = ((await createRes.json()) as { order: OrderDetail }).order;
    expect(created.total_sen).toBe(12000);
    expect(created.payment_status).toBe('unpaid');
    expect(created.amount_paid_sen).toBe(0);
    expect(created.balance_sen).toBe(12000);

    // Record RM 50 deposit
    const depRes = await app.request(
      `http://example.com/api/orders/${created.id}/payment`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount_paid_rm: '50.00' }),
      },
      devEnv()
    );
    expect(depRes.status).toBe(200);
    const afterDeposit = ((await depRes.json()) as { order: OrderDetail }).order;
    expect(afterDeposit.payment_status).toBe('deposit');
    expect(afterDeposit.amount_paid_sen).toBe(5000);
    expect(afterDeposit.balance_sen).toBe(7000);

    // Unsettled filter finds deposit orders
    const unsettledRes = await app.request(
      'http://example.com/api/orders?payment_status=unsettled',
      {},
      devEnv()
    );
    expect(((await unsettledRes.json()) as { orders: OrderDetail[] }).orders).toHaveLength(
      1
    );

    // Reject overpayment (> RM 120)
    const overRes = await app.request(
      `http://example.com/api/orders/${created.id}/payment`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount_paid_rm: '150.00' }),
      },
      devEnv()
    );
    expect(overRes.status).toBe(400);

    // Mark fully paid
    const paidRes = await app.request(
      `http://example.com/api/orders/${created.id}/payment`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payment_status: 'paid' }),
      },
      devEnv()
    );
    expect(paidRes.status).toBe(200);
    const afterPaid = ((await paidRes.json()) as { order: OrderDetail }).order;
    expect(afterPaid.payment_status).toBe('paid');
    expect(afterPaid.amount_paid_sen).toBe(12000);
    expect(afterPaid.balance_sen).toBe(0);
  });
});
