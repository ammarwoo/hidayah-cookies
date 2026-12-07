import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index';
import type { OrderDetail } from '../src/server/routes/orders';
import type { ProductWithRecipe } from '../src/server/routes/products';
import { toWhatsAppUrl } from '../src/web/lib/whatsapp';

describe('Mobile & Bazaar Quick-Entry UX Helpers (Feature 11)', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM order_items'),
      env.DB.prepare('DELETE FROM orders'),
      env.DB.prepare('DELETE FROM recipes'),
      env.DB.prepare('DELETE FROM products'),
    ]);
  });

  it('normalizes Malaysian and international phone numbers to wa.me click-to-chat URLs', () => {
    expect(toWhatsAppUrl('012-345 6789')).toBe('https://wa.me/60123456789');
    expect(toWhatsAppUrl('+60 19-888 7766')).toBe('https://wa.me/60198887766');
    expect(toWhatsAppUrl('short')).toBeNull();
  });

  it('records a 1-tap Bazaar Quick Sale (Jualan terus + Selesai + Paid) and deducts stock with warning when stock is 0', async () => {
    const app = createApp();

    const pRes = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Almond London',
          price_rm: '32.00',
          balang_per_uli: 15,
          cost_per_uli_rm: '55.00',
        }),
      },
      devEnv()
    );
    const product = ((await pRes.json()) as { product: ProductWithRecipe }).product;

    const saleRes = await app.request(
      'http://example.com/api/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_walk_in: true,
          status: 'Selesai',
          payment_status: 'paid',
          fulfillment_type: 'pickup',
          notes: 'Bazaar booth promo',
          items: [
            {
              product_id: product.id,
              quantity_balang: 2,
              unit_price_rm: '30.00',
            },
          ],
        }),
      },
      devEnv()
    );

    expect(saleRes.status).toBe(201);
    const saleBody = (await saleRes.json()) as {
      order: OrderDetail;
      warnings: string[];
    };
    expect(saleBody.order.customer_name).toBe('Jualan terus');
    expect(saleBody.order.status).toBe('Selesai');
    expect(saleBody.order.payment_status).toBe('paid');
    expect(saleBody.order.total_sen).toBe(6000);
    expect(saleBody.order.amount_paid_sen).toBe(6000);
    expect(saleBody.warnings).toHaveLength(1);
    expect(saleBody.warnings[0]).toContain('-2 balang');
  });
});
