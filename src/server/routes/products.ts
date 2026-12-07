import { Hono } from 'hono';
import type { Env } from '../../env';
import type { AuthVariables } from '../auth';
import { toSen } from '../lib/money';
import {
  costPerBalangSen,
  normalizeIngredientsText,
  parseIngredientsList,
} from '../lib/uli';

export interface ProductWithRecipe {
  id: number;
  name: string;
  price_sen: number;
  balang_per_uli: number;
  stock_balang: number;
  is_active: boolean;
  ingredients_text: string;
  ingredients: string[];
  cost_per_uli_sen: number;
  cost_per_balang_sen: number;
  created_at: string;
  updated_at: string;
}

interface ProductRow {
  id: number;
  name: string;
  price_sen: number;
  balang_per_uli: number;
  stock_balang: number;
  is_active: number;
  created_at: string;
  updated_at: string;
  ingredients_text: string | null;
  cost_per_uli_sen: number | null;
}

interface ProductInputPayload {
  name?: unknown;
  price_sen?: unknown;
  price_rm?: unknown;
  balang_per_uli?: unknown;
  ingredients?: unknown;
  ingredients_text?: unknown;
  cost_per_uli_sen?: unknown;
  cost_per_uli_rm?: unknown;
  is_active?: unknown;
}

function mapProductRow(row: ProductRow): ProductWithRecipe {
  const ingredientsText = row.ingredients_text ?? '';
  const costUli = row.cost_per_uli_sen ?? 0;
  return {
    id: row.id,
    name: row.name,
    price_sen: row.price_sen,
    balang_per_uli: row.balang_per_uli,
    stock_balang: row.stock_balang,
    is_active: row.is_active === 1,
    ingredients_text: ingredientsText,
    ingredients: parseIngredientsList(ingredientsText),
    cost_per_uli_sen: costUli,
    cost_per_balang_sen: costPerBalangSen(costUli, row.balang_per_uli),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function resolveMoneyField(
  senVal: unknown,
  rmVal: unknown,
  fieldLabel: string,
  defaultZero = false
): number {
  if (senVal !== undefined && senVal !== null && senVal !== '') {
    const parsed = Number(senVal);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error(`${fieldLabel} must be a non-negative integer in sen`);
    }
    return parsed;
  }
  if (rmVal !== undefined && rmVal !== null && rmVal !== '') {
    if (typeof rmVal !== 'number' && typeof rmVal !== 'string') {
      throw new Error(`${fieldLabel} must be a valid RM amount`);
    }
    return toSen(rmVal);
  }
  if (defaultZero) return 0;
  throw new Error(`${fieldLabel} is required`);
}

function validateProductPayload(body: ProductInputPayload) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) {
    throw new Error('Product name is required');
  }

  const priceSen = resolveMoneyField(body.price_sen, body.price_rm, 'Product price');

  const balangPerUli = Number(body.balang_per_uli);
  if (!Number.isInteger(balangPerUli) || balangPerUli <= 0) {
    throw new Error('Balang per uli must be a whole number greater than 0');
  }

  const rawIngredients =
    body.ingredients !== undefined ? body.ingredients : body.ingredients_text;
  if (
    rawIngredients !== undefined &&
    typeof rawIngredients !== 'string' &&
    !Array.isArray(rawIngredients)
  ) {
    throw new Error('Ingredients must be a string or list of ingredient names');
  }
  const ingredientsText = normalizeIngredientsText(
    rawIngredients as string | string[] | undefined
  );

  const costPerUliSen = resolveMoneyField(
    body.cost_per_uli_sen,
    body.cost_per_uli_rm,
    'Recipe cost per uli',
    true
  );

  const isActive =
    typeof body.is_active === 'boolean' ? (body.is_active ? 1 : 0) : undefined;

  return {
    name,
    priceSen,
    balangPerUli,
    ingredientsText,
    costPerUliSen,
    isActive,
  };
}

const PRODUCT_SELECT_SQL = `
  SELECT
    p.id,
    p.name,
    p.price_sen,
    p.balang_per_uli,
    p.stock_balang,
    p.is_active,
    p.created_at,
    p.updated_at,
    r.ingredients_text,
    r.cost_per_uli_sen
  FROM products p
  LEFT JOIN recipes r ON r.product_id = p.id
`;

async function fetchProductById(
  db: D1Database,
  id: number
): Promise<ProductWithRecipe | null> {
  const row = await db
    .prepare(`${PRODUCT_SELECT_SQL} WHERE p.id = ?`)
    .bind(id)
    .first<ProductRow>();
  return row ? mapProductRow(row) : null;
}

export const productsRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

productsRoutes.get('/', async (c) => {
  const activeOnly = c.req.query('active') === 'true';
  const sql = activeOnly
    ? `${PRODUCT_SELECT_SQL} WHERE p.is_active = 1 ORDER BY p.name ASC, p.id ASC`
    : `${PRODUCT_SELECT_SQL} ORDER BY p.is_active DESC, p.name ASC, p.id ASC`;

  const { results } = await c.env.DB.prepare(sql).all<ProductRow>();
  return c.json({ products: results.map(mapProductRow) });
});

productsRoutes.get('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid product ID' }, 400);
  }

  const product = await fetchProductById(c.env.DB, id);
  if (!product) {
    return c.json({ error: 'Product not found' }, 404);
  }
  return c.json({ product });
});

productsRoutes.post('/', async (c) => {
  let body: ProductInputPayload;
  try {
    body = (await c.req.json()) as ProductInputPayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  let parsed: ReturnType<typeof validateProductPayload>;
  try {
    parsed = validateProductPayload(body);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid product input' },
      400
    );
  }

  const inserted = await c.env.DB.prepare(
    `INSERT INTO products (name, price_sen, balang_per_uli, is_active)
     VALUES (?, ?, ?, ?)
     RETURNING id`
  )
    .bind(
      parsed.name,
      parsed.priceSen,
      parsed.balangPerUli,
      parsed.isActive ?? 1
    )
    .first<{ id: number }>();

  if (!inserted) {
    return c.json({ error: 'Failed to create product' }, 500);
  }

  await c.env.DB.prepare(
    `INSERT INTO recipes (product_id, ingredients_text, cost_per_uli_sen)
     VALUES (?, ?, ?)`
  )
    .bind(inserted.id, parsed.ingredientsText, parsed.costPerUliSen)
    .run();

  const product = await fetchProductById(c.env.DB, inserted.id);
  return c.json({ product }, 201);
});

productsRoutes.put('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid product ID' }, 400);
  }

  const existing = await fetchProductById(c.env.DB, id);
  if (!existing) {
    return c.json({ error: 'Product not found' }, 404);
  }

  let body: ProductInputPayload;
  try {
    body = (await c.req.json()) as ProductInputPayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  let parsed: ReturnType<typeof validateProductPayload>;
  try {
    parsed = validateProductPayload(body);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid product input' },
      400
    );
  }

  const nextActive =
    parsed.isActive !== undefined ? parsed.isActive : existing.is_active ? 1 : 0;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE products
       SET name = ?, price_sen = ?, balang_per_uli = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).bind(parsed.name, parsed.priceSen, parsed.balangPerUli, nextActive, id),
    c.env.DB.prepare(
      `INSERT INTO recipes (product_id, ingredients_text, cost_per_uli_sen, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(product_id) DO UPDATE SET
         ingredients_text = excluded.ingredients_text,
         cost_per_uli_sen = excluded.cost_per_uli_sen,
         updated_at = datetime('now')`
    ).bind(id, parsed.ingredientsText, parsed.costPerUliSen),
  ]);

  const product = await fetchProductById(c.env.DB, id);
  return c.json({ product });
});

productsRoutes.patch('/:id/active', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid product ID' }, 400);
  }

  const existing = await fetchProductById(c.env.DB, id);
  if (!existing) {
    return c.json({ error: 'Product not found' }, 404);
  }

  let isActive = !existing.is_active;
  try {
    const body = (await c.req.json()) as { is_active?: unknown };
    if (typeof body.is_active === 'boolean') {
      isActive = body.is_active;
    }
  } catch {
    // Empty body toggles current active status
  }

  await c.env.DB.prepare(
    `UPDATE products SET is_active = ?, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(isActive ? 1 : 0, id)
    .run();

  const product = await fetchProductById(c.env.DB, id);
  return c.json({ product });
});

productsRoutes.delete('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid product ID' }, 400);
  }

  const existing = await fetchProductById(c.env.DB, id);
  if (!existing) {
    return c.json({ error: 'Product not found' }, 404);
  }

  const usage = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM order_items WHERE product_id = ?) +
       (SELECT COUNT(*) FROM production_batches WHERE product_id = ?) +
       (SELECT COUNT(*) FROM stock_adjustments WHERE product_id = ?) AS refs`
  )
    .bind(id, id, id)
    .first<{ refs: number }>();

  if ((usage?.refs ?? 0) > 0) {
    return c.json(
      {
        error:
          'Cannot delete a product with existing orders or stock history. Archive it instead.',
      },
      409
    );
  }

  await c.env.DB.prepare(`DELETE FROM products WHERE id = ?`).bind(id).run();
  return c.json({ ok: true });
});
