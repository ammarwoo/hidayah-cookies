import { Hono } from 'hono';
import type { Env } from '../../env';
import type { AuthVariables } from '../auth';
import { isValidISODate, todayMYT } from '../lib/dates';
import { suggestedUli } from '../lib/uli';

export interface ProductionBatchDetail {
  id: number;
  product_id: number;
  product_name: string;
  uli_count: number;
  balang_produced: number;
  cost_per_uli_sen: number;
  total_cost_sen: number;
  notes: string;
  batch_date: string;
  created_at: string;
}

export interface ProductionPlanItem {
  product_id: number;
  product_name: string;
  balang_per_uli: number;
  cost_per_uli_sen: number;
  current_stock_balang: number;
  active_ordered_balang: number;
  order_suggested_uli: number;
  net_needed_balang: number;
  net_suggested_uli: number;
  extra_stock_after_bake_balang: number;
}

interface BatchPayload {
  product_id?: unknown;
  uli_count?: unknown;
  balang_produced?: unknown;
  notes?: unknown;
  batch_date?: unknown;
}

export const productionRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

productionRoutes.get('/plan', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT
       p.id AS product_id,
       p.name AS product_name,
       p.balang_per_uli AS balang_per_uli,
       p.stock_balang AS current_stock_balang,
       COALESCE(r.cost_per_uli_sen, 0) AS cost_per_uli_sen,
       COALESCE(
         (SELECT SUM(oi.quantity_balang)
          FROM order_items oi
          INNER JOIN orders o ON o.id = oi.order_id
          WHERE oi.product_id = p.id
            AND o.status IN ('Baru', 'Dalam proses', 'Siap')),
         0
       ) AS active_ordered_balang
     FROM products p
     LEFT JOIN recipes r ON r.product_id = p.id
     WHERE p.is_active = 1
     ORDER BY p.name ASC, p.id ASC`
  ).all<{
    product_id: number;
    product_name: string;
    balang_per_uli: number;
    current_stock_balang: number;
    cost_per_uli_sen: number;
    active_ordered_balang: number;
  }>();

  const plan: ProductionPlanItem[] = results.map((row) => {
    const orderSuggestedUli = suggestedUli(
      row.active_ordered_balang,
      row.balang_per_uli
    );
    const netNeededBalang = Math.max(
      0,
      row.active_ordered_balang - row.current_stock_balang
    );
    const netSuggestedUli = suggestedUli(netNeededBalang, row.balang_per_uli);
    const bakedBalang = netSuggestedUli * row.balang_per_uli;
    const extraStockAfterBake =
      row.current_stock_balang + bakedBalang - row.active_ordered_balang;

    return {
      product_id: row.product_id,
      product_name: row.product_name,
      balang_per_uli: row.balang_per_uli,
      cost_per_uli_sen: row.cost_per_uli_sen,
      current_stock_balang: row.current_stock_balang,
      active_ordered_balang: row.active_ordered_balang,
      order_suggested_uli: orderSuggestedUli,
      net_needed_balang: netNeededBalang,
      net_suggested_uli: netSuggestedUli,
      extra_stock_after_bake_balang: extraStockAfterBake,
    };
  });

  return c.json({ plan });
});

productionRoutes.get('/', async (c) => {
  const monthFilter = c.req.query('month')?.trim();
  const productIdFilter = c.req.query('product_id')?.trim();

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (monthFilter) {
    if (!/^\d{4}-\d{2}$/.test(monthFilter)) {
      return c.json({ error: 'Month filter must be YYYY-MM' }, 400);
    }
    whereClauses.push(`substr(pb.batch_date, 1, 7) = ?`);
    params.push(monthFilter);
  }

  if (productIdFilter) {
    const pid = Number(productIdFilter);
    if (!Number.isInteger(pid) || pid <= 0) {
      return c.json({ error: 'Invalid product_id filter' }, 400);
    }
    whereClauses.push(`pb.product_id = ?`);
    params.push(pid);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const { results } = await c.env.DB.prepare(
    `SELECT
       pb.id,
       pb.product_id,
       p.name AS product_name,
       pb.uli_count,
       pb.balang_produced,
       pb.cost_per_uli_sen,
       pb.total_cost_sen,
       pb.notes,
       pb.batch_date,
       pb.created_at
     FROM production_batches pb
     INNER JOIN products p ON p.id = pb.product_id
     ${whereSql}
     ORDER BY pb.batch_date DESC, pb.id DESC`
  )
    .bind(...params)
    .all<ProductionBatchDetail>();

  const summary = results.reduce(
    (acc, b) => ({
      total_uli: acc.total_uli + b.uli_count,
      total_balang: acc.total_balang + b.balang_produced,
      total_ingredient_cost_sen: acc.total_ingredient_cost_sen + b.total_cost_sen,
    }),
    { total_uli: 0, total_balang: 0, total_ingredient_cost_sen: 0 }
  );

  return c.json({ batches: results, summary });
});

productionRoutes.post('/', async (c) => {
  let body: BatchPayload;
  try {
    body = (await c.req.json()) as BatchPayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const productId = Number(body.product_id);
  if (!Number.isInteger(productId) || productId <= 0) {
    return c.json({ error: 'Valid product_id is required' }, 400);
  }

  const uliCount = Number(body.uli_count);
  if (!Number.isInteger(uliCount) || uliCount <= 0) {
    return c.json({ error: 'Uli count must be a whole number greater than 0' }, 400);
  }

  const product = await c.env.DB.prepare(
    `SELECT
       p.id,
       p.name,
       p.balang_per_uli,
       COALESCE(r.cost_per_uli_sen, 0) AS cost_per_uli_sen
     FROM products p
     LEFT JOIN recipes r ON r.product_id = p.id
     WHERE p.id = ?`
  )
    .bind(productId)
    .first<{
      id: number;
      name: string;
      balang_per_uli: number;
      cost_per_uli_sen: number;
    }>();

  if (!product) {
    return c.json({ error: 'Product not found' }, 404);
  }

  const defaultBalang = uliCount * product.balang_per_uli;
  const balangProduced =
    body.balang_produced !== undefined &&
    body.balang_produced !== null &&
    body.balang_produced !== ''
      ? Number(body.balang_produced)
      : defaultBalang;

  if (!Number.isInteger(balangProduced) || balangProduced <= 0) {
    return c.json(
      { error: 'Balang produced must be a whole number greater than 0' },
      400
    );
  }

  const batchDate =
    typeof body.batch_date === 'string' && body.batch_date.trim() !== ''
      ? body.batch_date.trim()
      : todayMYT();
  if (!isValidISODate(batchDate)) {
    return c.json(
      { error: 'Batch date must be a valid YYYY-MM-DD calendar date' },
      400
    );
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const costPerUliSen = product.cost_per_uli_sen;
  const totalCostSen = uliCount * costPerUliSen;

  const inserted = await c.env.DB.prepare(
    `INSERT INTO production_batches (
       product_id,
       uli_count,
       balang_produced,
       cost_per_uli_sen,
       total_cost_sen,
       notes,
       batch_date
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     RETURNING id`
  )
    .bind(
      productId,
      uliCount,
      balangProduced,
      costPerUliSen,
      totalCostSen,
      notes,
      batchDate
    )
    .first<{ id: number }>();

  if (!inserted) {
    return c.json({ error: 'Failed to record production batch' }, 500);
  }

  await c.env.DB.prepare(
    `UPDATE products
     SET stock_balang = stock_balang + ?,
         updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(balangProduced, productId)
    .run();

  const batch = await c.env.DB.prepare(
    `SELECT
       pb.id,
       pb.product_id,
       p.name AS product_name,
       pb.uli_count,
       pb.balang_produced,
       pb.cost_per_uli_sen,
       pb.total_cost_sen,
       pb.notes,
       pb.batch_date,
       pb.created_at
     FROM production_batches pb
     INNER JOIN products p ON p.id = pb.product_id
     WHERE pb.id = ?`
  )
    .bind(inserted.id)
    .first<ProductionBatchDetail>();

  const updatedProd = await c.env.DB.prepare(
    `SELECT stock_balang FROM products WHERE id = ?`
  )
    .bind(productId)
    .first<{ stock_balang: number }>();

  return c.json(
    {
      batch,
      new_stock_balang: updatedProd?.stock_balang ?? 0,
    },
    201
  );
});

productionRoutes.delete('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid batch ID' }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT id, product_id, balang_produced FROM production_batches WHERE id = ?`
  )
    .bind(id)
    .first<{ id: number; product_id: number; balang_produced: number }>();

  if (!existing) {
    return c.json({ error: 'Production batch not found' }, 404);
  }

  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM production_batches WHERE id = ?`).bind(id),
    c.env.DB.prepare(
      `UPDATE products
       SET stock_balang = stock_balang - ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).bind(existing.balang_produced, existing.product_id),
  ]);

  return c.json({ ok: true });
});
