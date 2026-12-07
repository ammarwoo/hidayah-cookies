import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index';
import {
  costPerBalangSen,
  normalizeIngredientsText,
  parseIngredientsList,
  suggestedUli,
} from '../src/server/lib/uli';
import type { ProductWithRecipe } from '../src/server/routes/products';

describe('uli helpers', () => {
  it('calculates suggested uli rounded up and cost per balang', () => {
    expect(suggestedUli(0, 15)).toBe(0);
    expect(suggestedUli(15, 15)).toBe(1);
    expect(suggestedUli(30, 15)).toBe(2);
    expect(suggestedUli(16, 15)).toBe(2);
    expect(costPerBalangSen(4500, 15)).toBe(300);
  });

  it('normalizes and parses comma- and newline-separated ingredient lists', () => {
    const normalized = normalizeIngredientsText('Butter, Flour\nPineapple jam,  Egg yolk ');
    expect(normalized).toBe('Butter, Flour, Pineapple jam, Egg yolk');
    expect(parseIngredientsList(normalized)).toEqual([
      'Butter',
      'Flour',
      'Pineapple jam',
      'Egg yolk',
    ]);
  });
});

describe('Products & Recipes API', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM order_items'),
      env.DB.prepare('DELETE FROM orders'),
      env.DB.prepare('DELETE FROM production_batches'),
      env.DB.prepare('DELETE FROM stock_adjustments'),
      env.DB.prepare('DELETE FROM recipes'),
      env.DB.prepare('DELETE FROM products'),
    ]);
  });

  it('requires authentication on /api/products', async () => {
    const app = createApp();
    const res = await app.request('http://example.com/api/products', {}, { DB: env.DB });
    expect(res.status).toBe(401);
  });

  it('creates, lists, updates, archives, and deletes a product with its recipe', async () => {
    const app = createApp();

    // Create Tart Nanas
    const createRes = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tart Nanas',
          price_rm: '28.00',
          balang_per_uli: 15,
          ingredients_text: 'Butter, Wheat flour, Pineapple jam, Egg yolk',
          cost_per_uli_rm: '45.00',
        }),
      },
      devEnv()
    );

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { product: ProductWithRecipe };
    expect(created.product).toMatchObject({
      name: 'Tart Nanas',
      price_sen: 2800,
      balang_per_uli: 15,
      stock_balang: 0,
      is_active: true,
      ingredients_text: 'Butter, Wheat flour, Pineapple jam, Egg yolk',
      ingredients: ['Butter', 'Wheat flour', 'Pineapple jam', 'Egg yolk'],
      cost_per_uli_sen: 4500,
      cost_per_balang_sen: 300,
    });

    const id = created.product.id;

    // Update product price and recipe cost
    const updateRes = await app.request(
      `http://example.com/api/products/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tart Nanas Gulung',
          price_rm: '30.00',
          balang_per_uli: 15,
          ingredients: ['Pure butter', 'Wheat flour', 'Pineapple jam'],
          cost_per_uli_rm: '52.50',
        }),
      },
      devEnv()
    );
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as { product: ProductWithRecipe };
    expect(updated.product.name).toBe('Tart Nanas Gulung');
    expect(updated.product.price_sen).toBe(3000);
    expect(updated.product.cost_per_uli_sen).toBe(5250);
    expect(updated.product.cost_per_balang_sen).toBe(350);

    // Archive product and verify ?active=true filter
    const archiveRes = await app.request(
      `http://example.com/api/products/${id}/active`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: false }),
      },
      devEnv()
    );
    expect(archiveRes.status).toBe(200);

    const activeListRes = await app.request(
      'http://example.com/api/products?active=true',
      {},
      devEnv()
    );
    const activeList = (await activeListRes.json()) as { products: ProductWithRecipe[] };
    expect(activeList.products).toHaveLength(0);

    const allListRes = await app.request(
      'http://example.com/api/products',
      {},
      devEnv()
    );
    const allList = (await allListRes.json()) as { products: ProductWithRecipe[] };
    expect(allList.products).toHaveLength(1);
    expect(allList.products[0].is_active).toBe(false);

    // Delete unused product
    const delRes = await app.request(
      `http://example.com/api/products/${id}`,
      { method: 'DELETE' },
      devEnv()
    );
    expect(delRes.status).toBe(200);

    const getDeleted = await app.request(
      `http://example.com/api/products/${id}`,
      {},
      devEnv()
    );
    expect(getDeleted.status).toBe(404);
  });

  it('prevents deleting a product referenced in an order and validates invalid inputs', async () => {
    const app = createApp();

    const badRes = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Semperit',
          price_rm: '25.00',
          balang_per_uli: 0,
        }),
      },
      devEnv()
    );
    expect(badRes.status).toBe(400);

    const createRes = await app.request(
      'http://example.com/api/products',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Semperit Susu',
          price_rm: '25.00',
          balang_per_uli: 20,
          ingredients_text: 'Butter, Cornflour, Condensed milk',
          cost_per_uli_rm: '35.00',
        }),
      },
      devEnv()
    );
    const { product } = (await createRes.json()) as { product: ProductWithRecipe };

    // Simulate an existing order item referencing this product
    const order = await env.DB.prepare(
      `INSERT INTO orders (customer_name) VALUES ('Jualan terus') RETURNING id`
    ).first<{ id: number }>();

    await env.DB.prepare(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity_balang, unit_price_sen)
       VALUES (?, ?, ?, 2, 2500)`
    )
      .bind(order!.id, product.id, product.name)
      .run();

    const delRes = await app.request(
      `http://example.com/api/products/${product.id}`,
      { method: 'DELETE' },
      devEnv()
    );
    expect(delRes.status).toBe(409);
  });
});
