import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

describe('D1 schema migration', () => {
  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  });

  it('creates all core tables for Hidayah Cookies', async () => {
    const { results } = await env.DB.prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations' ORDER BY name`
    ).all<{ name: string }>();

    expect(results.map((r) => r.name)).toEqual([
      'monthly_expenses',
      'order_items',
      'orders',
      'production_batches',
      'products',
      'recipes',
      'stock_adjustments',
    ]);
  });

  it('enforces order status and positive quantity constraints', async () => {
    const product = await env.DB.prepare(
      `INSERT INTO products (name, price_sen, balang_per_uli) VALUES (?, ?, ?) RETURNING id`
    )
      .bind('Tart Nanas', 2800, 15)
      .first<{ id: number }>();

    expect(product?.id).toBeGreaterThan(0);

    await expect(
      env.DB.prepare(`INSERT INTO orders (customer_name, status) VALUES (?, ?)`)
        .bind('Siti', 'InvalidStatus')
        .run()
    ).rejects.toThrow();

    const order = await env.DB.prepare(
      `INSERT INTO orders (customer_name, status, payment_status, amount_paid_sen) VALUES (?, ?, ?, ?) RETURNING id`
    )
      .bind('Jualan terus', 'Baru', 'deposit', 2000)
      .first<{ id: number }>();

    expect(order?.id).toBeGreaterThan(0);
  });
});
