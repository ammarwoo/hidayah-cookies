import { Hono } from 'hono';
import type { Env } from '../../env';
import type { AuthVariables } from '../auth';
import { isValidISODate, todayMYT } from '../lib/dates';

export const ADJUSTMENT_REASONS = [
  'breakage',
  'gift',
  'sample',
  'correction',
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export interface StockOverviewItem {
  product_id: number;
  product_name: string;
  is_active: boolean;
  price_sen: number;
  stock_balang: number;
  produced_balang: number;
  sold_selesai_balang: number;
  adjusted_balang: number;
  reserved_active_balang: number;
  available_after_active_balang: number;
  stock_retail_value_sen: number;
}

export interface StockAdjustmentDetail {
  id: number;
  product_id: number;
  product_name: string;
  delta_balang: number;
  reason: AdjustmentReason;
  notes: string;
  adjusted_at: string;
  created_at: string;
}

interface AdjustmentPayload {
  product_id?: unknown;
  reason?: unknown;
  quantity?: unknown;
  delta_balang?: unknown;
  notes?: unknown;
  adjusted_at?: unknown;
}

export const stockRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

stockRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT
       p.id AS product_id,
       p.name AS product_name,
       p.is_active AS is_active,
       p.price_sen AS price_sen,
       p.stock_balang AS stock_balang,
       COALESCE(
         (SELECT SUM(pb.balang_produced) FROM production_batches pb WHERE pb.product_id = p.id),
         0
       ) AS produced_balang,
       COALESCE(
         (SELECT SUM(oi.quantity_balang)
          FROM order_items oi
          INNER JOIN orders o ON o.id = oi.order_id
          WHERE oi.product_id = p.id AND o.status = 'Selesai'),
         0
       ) AS sold_selesai_balang,
       COALESCE(
         (SELECT SUM(sa.delta_balang) FROM stock_adjustments sa WHERE sa.product_id = p.id),
         0
       ) AS adjusted_balang,
       COALESCE(
         (SELECT SUM(oi.quantity_balang)
          FROM order_items oi
          INNER JOIN orders o ON o.id = oi.order_id
          WHERE oi.product_id = p.id AND o.status IN ('Baru', 'Dalam proses', 'Siap')),
         0
       ) AS reserved_active_balang
     FROM products p
     ORDER BY p.is_active DESC, p.name ASC, p.id ASC`
  ).all<{
    product_id: number;
    product_name: string;
    is_active: number;
    price_sen: number;
    stock_balang: number;
    produced_balang: number;
    sold_selesai_balang: number;
    adjusted_balang: number;
    reserved_active_balang: number;
  }>();

  const items: StockOverviewItem[] = results.map((row) => ({
    product_id: row.product_id,
    product_name: row.product_name,
    is_active: row.is_active === 1,
    price_sen: row.price_sen,
    stock_balang: row.stock_balang,
    produced_balang: row.produced_balang,
    sold_selesai_balang: row.sold_selesai_balang,
    adjusted_balang: row.adjusted_balang,
    reserved_active_balang: row.reserved_active_balang,
    available_after_active_balang: row.stock_balang - row.reserved_active_balang,
    stock_retail_value_sen: Math.max(0, row.stock_balang) * row.price_sen,
  }));

  const totals = items.reduce(
    (acc, it) => ({
      total_stock_balang: acc.total_stock_balang + it.stock_balang,
      total_reserved_balang: acc.total_reserved_balang + it.reserved_active_balang,
      total_retail_value_sen: acc.total_retail_value_sen + it.stock_retail_value_sen,
      negative_stock_products:
        acc.negative_stock_products + (it.stock_balang < 0 ? 1 : 0),
    }),
    {
      total_stock_balang: 0,
      total_reserved_balang: 0,
      total_retail_value_sen: 0,
      negative_stock_products: 0,
    }
  );

  return c.json({ stock: items, totals });
});

stockRoutes.get('/adjustments', async (c) => {
  const monthFilter = c.req.query('month')?.trim();
  const productIdFilter = c.req.query('product_id')?.trim();

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (monthFilter) {
    if (!/^\d{4}-\d{2}$/.test(monthFilter)) {
      return c.json({ error: 'Month filter must be YYYY-MM' }, 400);
    }
    whereClauses.push(`substr(sa.adjusted_at, 1, 7) = ?`);
    params.push(monthFilter);
  }

  if (productIdFilter) {
    const pid = Number(productIdFilter);
    if (!Number.isInteger(pid) || pid <= 0) {
      return c.json({ error: 'Invalid product_id filter' }, 400);
    }
    whereClauses.push(`sa.product_id = ?`);
    params.push(pid);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const { results } = await c.env.DB.prepare(
    `SELECT
       sa.id,
       sa.product_id,
       p.name AS product_name,
       sa.delta_balang,
       sa.reason,
       sa.notes,
       sa.adjusted_at,
       sa.created_at
     FROM stock_adjustments sa
     INNER JOIN products p ON p.id = sa.product_id
     ${whereSql}
     ORDER BY sa.adjusted_at DESC, sa.id DESC`
  )
    .bind(...params)
    .all<StockAdjustmentDetail>();

  return c.json({ adjustments: results });
});

stockRoutes.post('/adjustments', async (c) => {
  let body: AdjustmentPayload;
  try {
    body = (await c.req.json()) as AdjustmentPayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const productId = Number(body.product_id);
  if (!Number.isInteger(productId) || productId <= 0) {
    return c.json({ error: 'Valid product_id is required' }, 400);
  }

  const reasonRaw = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!(ADJUSTMENT_REASONS as readonly string[]).includes(reasonRaw)) {
    return c.json(
      { error: `Reason must be one of: ${ADJUSTMENT_REASONS.join(', ')}` },
      400
    );
  }
  const reason = reasonRaw as AdjustmentReason;

  const product = await c.env.DB.prepare(
    `SELECT id, name FROM products WHERE id = ?`
  )
    .bind(productId)
    .first<{ id: number; name: string }>();

  if (!product) {
    return c.json({ error: 'Product not found' }, 404);
  }

  let deltaBalang: number;
  if (reason === 'breakage' || reason === 'gift' || reason === 'sample') {
    const rawVal =
      body.delta_balang !== undefined ? Number(body.delta_balang) : Number(body.quantity);
    if (!Number.isInteger(rawVal) || rawVal === 0) {
      return c.json(
        { error: 'Quantity for breakage, gift, or sample must be a non-zero whole number' },
        400
      );
    }
    deltaBalang = -Math.abs(rawVal);
  } else {
    const rawDelta =
      body.delta_balang !== undefined ? Number(body.delta_balang) : Number(body.quantity);
    if (!Number.isInteger(rawDelta) || rawDelta === 0) {
      return c.json(
        { error: 'Correction delta_balang must be a non-zero integer' },
        400
      );
    }
    deltaBalang = rawDelta;
  }

  const adjustedAt =
    typeof body.adjusted_at === 'string' && body.adjusted_at.trim() !== ''
      ? body.adjusted_at.trim()
      : todayMYT();
  if (!isValidISODate(adjustedAt)) {
    return c.json(
      { error: 'Adjustment date must be a valid YYYY-MM-DD calendar date' },
      400
    );
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

  const inserted = await c.env.DB.prepare(
    `INSERT INTO stock_adjustments (product_id, delta_balang, reason, notes, adjusted_at)
     VALUES (?, ?, ?, ?, ?)
     RETURNING id`
  )
    .bind(productId, deltaBalang, reason, notes, adjustedAt)
    .first<{ id: number }>();

  if (!inserted) {
    return c.json({ error: 'Failed to record stock adjustment' }, 500);
  }

  await c.env.DB.prepare(
    `UPDATE products
     SET stock_balang = stock_balang + ?,
         updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(deltaBalang, productId)
    .run();

  const adjustment = await c.env.DB.prepare(
    `SELECT
       sa.id,
       sa.product_id,
       p.name AS product_name,
       sa.delta_balang,
       sa.reason,
       sa.notes,
       sa.adjusted_at,
       sa.created_at
     FROM stock_adjustments sa
     INNER JOIN products p ON p.id = sa.product_id
     WHERE sa.id = ?`
  )
    .bind(inserted.id)
    .first<StockAdjustmentDetail>();

  const updatedProduct = await c.env.DB.prepare(
    `SELECT stock_balang FROM products WHERE id = ?`
  )
    .bind(productId)
    .first<{ stock_balang: number }>();

  return c.json(
    {
      adjustment,
      new_stock_balang: updatedProduct?.stock_balang ?? 0,
    },
    201
  );
});

stockRoutes.delete('/adjustments/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid adjustment ID' }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT id, product_id, delta_balang FROM stock_adjustments WHERE id = ?`
  )
    .bind(id)
    .first<{ id: number; product_id: number; delta_balang: number }>();

  if (!existing) {
    return c.json({ error: 'Stock adjustment not found' }, 404);
  }

  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM stock_adjustments WHERE id = ?`).bind(id),
    c.env.DB.prepare(
      `UPDATE products
       SET stock_balang = stock_balang - ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).bind(existing.delta_balang, existing.product_id),
  ]);

  return c.json({ ok: true });
});
