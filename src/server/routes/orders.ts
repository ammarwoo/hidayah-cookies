import { Hono } from 'hono';
import type { Env } from '../../env';
import type { AuthVariables } from '../auth';
import { isValidISODate, todayMYT } from '../lib/dates';
import { toSen } from '../lib/money';
import { suggestedUli } from '../lib/uli';
import { resolvePaymentState } from './payments';

export const WALK_IN_CUSTOMER = 'Jualan terus';

export const ORDER_STATUSES = [
  'Baru',
  'Dalam proses',
  'Siap',
  'Selesai',
  'Dibatalkan',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ['unpaid', 'deposit', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FULFILLMENT_TYPES = ['pickup', 'delivery'] as const;
export type FulfillmentType = (typeof FULFILLMENT_TYPES)[number];

export interface OrderItemDetail {
  id: number;
  order_id: number;
  product_id: number;
  product_name: string;
  quantity_balang: number;
  unit_price_sen: number;
  line_total_sen: number;
  default_price_sen: number | null;
  balang_per_uli: number | null;
  suggested_uli: number | null;
}

export interface OrderDetail {
  id: number;
  customer_name: string;
  customer_phone: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  amount_paid_sen: number;
  fulfillment_type: FulfillmentType;
  delivery_charge_sen: number;
  delivery_cost_sen: number;
  notes: string;
  order_date: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  items: OrderItemDetail[];
  items_subtotal_sen: number;
  total_sen: number;
  balance_sen: number;
}

interface OrderRow {
  id: number;
  customer_name: string;
  customer_phone: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  amount_paid_sen: number;
  fulfillment_type: FulfillmentType;
  delivery_charge_sen: number;
  delivery_cost_sen: number;
  notes: string;
  order_date: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface OrderItemRow {
  id: number;
  order_id: number;
  product_id: number;
  product_name: string;
  quantity_balang: number;
  unit_price_sen: number;
  default_price_sen: number | null;
  balang_per_uli: number | null;
}

interface RawItemInput {
  product_id?: unknown;
  quantity_balang?: unknown;
  unit_price_sen?: unknown;
  unit_price_rm?: unknown;
}

interface OrderPayload {
  customer_name?: unknown;
  is_walk_in?: unknown;
  customer_phone?: unknown;
  status?: unknown;
  payment_status?: unknown;
  amount_paid_sen?: unknown;
  amount_paid_rm?: unknown;
  fulfillment_type?: unknown;
  delivery_charge_sen?: unknown;
  delivery_charge_rm?: unknown;
  delivery_cost_sen?: unknown;
  delivery_cost_rm?: unknown;
  notes?: unknown;
  order_date?: unknown;
  items?: unknown;
}

function parseOptionalMoney(
  senVal: unknown,
  rmVal: unknown,
  label: string
): number | undefined {
  if (senVal !== undefined && senVal !== null && senVal !== '') {
    const num = Number(senVal);
    if (!Number.isInteger(num) || num < 0) {
      throw new Error(`${label} must be a non-negative integer in sen`);
    }
    return num;
  }
  if (rmVal !== undefined && rmVal !== null && rmVal !== '') {
    if (typeof rmVal !== 'number' && typeof rmVal !== 'string') {
      throw new Error(`${label} must be a valid RM amount`);
    }
    return toSen(rmVal);
  }
  return undefined;
}

function hydrateOrders(
  orderRows: OrderRow[],
  itemRows: OrderItemRow[]
): OrderDetail[] {
  const itemsByOrder = new Map<number, OrderItemDetail[]>();
  for (const row of itemRows) {
    const lineTotal = row.quantity_balang * row.unit_price_sen;
    const item: OrderItemDetail = {
      id: row.id,
      order_id: row.order_id,
      product_id: row.product_id,
      product_name: row.product_name,
      quantity_balang: row.quantity_balang,
      unit_price_sen: row.unit_price_sen,
      line_total_sen: lineTotal,
      default_price_sen: row.default_price_sen,
      balang_per_uli: row.balang_per_uli,
      suggested_uli:
        row.balang_per_uli && row.balang_per_uli > 0
          ? suggestedUli(row.quantity_balang, row.balang_per_uli)
          : null,
    };
    const list = itemsByOrder.get(row.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(row.order_id, list);
  }

  return orderRows.map((order) => {
    const items = itemsByOrder.get(order.id) ?? [];
    const itemsSubtotal = items.reduce((sum, it) => sum + it.line_total_sen, 0);
    const deliveryCharge =
      order.fulfillment_type === 'delivery' ? order.delivery_charge_sen : 0;
    const totalSen = itemsSubtotal + deliveryCharge;
    const balanceSen = Math.max(0, totalSen - order.amount_paid_sen);

    return {
      ...order,
      items,
      items_subtotal_sen: itemsSubtotal,
      total_sen: totalSen,
      balance_sen: balanceSen,
    };
  });
}

export async function fetchOrderById(
  db: D1Database,
  id: number
): Promise<OrderDetail | null> {
  const orderRow = await db
    .prepare(`SELECT * FROM orders WHERE id = ?`)
    .bind(id)
    .first<OrderRow>();
  if (!orderRow) return null;

  const { results: itemRows } = await db
    .prepare(
      `SELECT
         oi.id,
         oi.order_id,
         oi.product_id,
         oi.product_name,
         oi.quantity_balang,
         oi.unit_price_sen,
         p.price_sen AS default_price_sen,
         p.balang_per_uli AS balang_per_uli
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ?
       ORDER BY oi.id ASC`
    )
    .bind(id)
    .all<OrderItemRow>();

  return hydrateOrders([orderRow], itemRows)[0] ?? null;
}

async function validateAndResolveOrderInput(
  db: D1Database,
  body: OrderPayload
) {
  const isWalkIn = body.is_walk_in === true;
  const rawCustomerName =
    typeof body.customer_name === 'string' ? body.customer_name.trim() : '';
  const customerName = isWalkIn
    ? WALK_IN_CUSTOMER
    : rawCustomerName;

  if (!customerName) {
    throw new Error('Customer name is required (or use "Jualan terus")');
  }

  const customerPhone =
    typeof body.customer_phone === 'string' ? body.customer_phone.trim() : '';

  const fulfillmentRaw =
    body.fulfillment_type === undefined ? 'pickup' : body.fulfillment_type;
  if (fulfillmentRaw !== 'pickup' && fulfillmentRaw !== 'delivery') {
    throw new Error('Fulfillment type must be "pickup" or "delivery"');
  }
  const fulfillmentType: FulfillmentType = fulfillmentRaw;

  const deliveryChargeSen =
    fulfillmentType === 'delivery'
      ? (parseOptionalMoney(
          body.delivery_charge_sen,
          body.delivery_charge_rm,
          'Delivery charge'
        ) ?? 0)
      : 0;

  const deliveryCostSen =
    fulfillmentType === 'delivery'
      ? (parseOptionalMoney(
          body.delivery_cost_sen,
          body.delivery_cost_rm,
          'Real delivery cost'
        ) ?? 0)
      : 0;

  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

  const orderDate =
    typeof body.order_date === 'string' && body.order_date.trim() !== ''
      ? body.order_date.trim()
      : todayMYT();
  if (!isValidISODate(orderDate)) {
    throw new Error('Order date must be a valid YYYY-MM-DD calendar date');
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new Error('Order must contain at least one product item');
  }

  const rawItems = body.items as RawItemInput[];
  const productIds = Array.from(
    new Set(
      rawItems.map((it) => {
        const pid = Number(it.product_id);
        if (!Number.isInteger(pid) || pid <= 0) {
          throw new Error('Each order item must specify a valid product_id');
        }
        return pid;
      })
    )
  );

  const placeholders = productIds.map(() => '?').join(', ');
  const { results: productRows } = await db
    .prepare(
      `SELECT id, name, price_sen FROM products WHERE id IN (${placeholders})`
    )
    .bind(...productIds)
    .all<{ id: number; name: string; price_sen: number }>();

  const productsMap = new Map(productRows.map((p) => [p.id, p]));

  const resolvedItems = rawItems.map((raw) => {
    const pid = Number(raw.product_id);
    const product = productsMap.get(pid);
    if (!product) {
      throw new Error(`Product ID ${pid} does not exist`);
    }

    const qty = Number(raw.quantity_balang);
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new Error(
        `Quantity for "${product.name}" must be a whole number greater than 0`
      );
    }

    const overridePrice = parseOptionalMoney(
      raw.unit_price_sen,
      raw.unit_price_rm,
      `Unit price for "${product.name}"`
    );

    return {
      productId: product.id,
      productName: product.name,
      quantityBalang: qty,
      unitPriceSen: overridePrice ?? product.price_sen,
    };
  });

  return {
    customerName,
    customerPhone,
    fulfillmentType,
    deliveryChargeSen,
    deliveryCostSen,
    notes,
    orderDate,
    resolvedItems,
  };
}

export const ordersRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

ordersRoutes.get('/', async (c) => {
  const statusFilter = c.req.query('status')?.trim();
  const paymentFilter = c.req.query('payment_status')?.trim();
  const monthFilter = c.req.query('month')?.trim();
  const searchQuery = c.req.query('q')?.trim();

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (statusFilter) {
    if (statusFilter === 'active') {
      whereClauses.push(`status IN ('Baru', 'Dalam proses', 'Siap')`);
    } else if ((ORDER_STATUSES as readonly string[]).includes(statusFilter)) {
      whereClauses.push(`status = ?`);
      params.push(statusFilter);
    } else {
      return c.json({ error: `Invalid status filter: ${statusFilter}` }, 400);
    }
  }

  if (paymentFilter) {
    if (paymentFilter === 'unsettled') {
      whereClauses.push(
        `payment_status IN ('unpaid', 'deposit') AND status != 'Dibatalkan'`
      );
    } else if ((PAYMENT_STATUSES as readonly string[]).includes(paymentFilter)) {
      whereClauses.push(`payment_status = ?`);
      params.push(paymentFilter);
    } else {
      return c.json({ error: `Invalid payment filter: ${paymentFilter}` }, 400);
    }
  }

  if (monthFilter) {
    if (!/^\d{4}-\d{2}$/.test(monthFilter)) {
      return c.json({ error: 'Month filter must be YYYY-MM' }, 400);
    }
    whereClauses.push(`substr(order_date, 1, 7) = ?`);
    params.push(monthFilter);
  }

  if (searchQuery) {
    whereClauses.push(
      `(customer_name LIKE ? OR customer_phone LIKE ? OR notes LIKE ?)`
    );
    const pattern = `%${searchQuery}%`;
    params.push(pattern, pattern, pattern);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const { results: orderRows } = await c.env.DB.prepare(
    `SELECT * FROM orders ${whereSql} ORDER BY order_date DESC, id DESC`
  )
    .bind(...params)
    .all<OrderRow>();

  if (orderRows.length === 0) {
    return c.json({ orders: [] });
  }

  const orderIds = orderRows.map((o) => o.id);
  const placeholders = orderIds.map(() => '?').join(', ');

  const { results: itemRows } = await c.env.DB.prepare(
    `SELECT
       oi.id,
       oi.order_id,
       oi.product_id,
       oi.product_name,
       oi.quantity_balang,
       oi.unit_price_sen,
       p.price_sen AS default_price_sen,
       p.balang_per_uli AS balang_per_uli
     FROM order_items oi
     LEFT JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id IN (${placeholders})
     ORDER BY oi.id ASC`
  )
    .bind(...orderIds)
    .all<OrderItemRow>();

  return c.json({ orders: hydrateOrders(orderRows, itemRows) });
});

ordersRoutes.get('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid order ID' }, 400);
  }

  const order = await fetchOrderById(c.env.DB, id);
  if (!order) {
    return c.json({ error: 'Order not found' }, 404);
  }
  return c.json({ order });
});

ordersRoutes.post('/', async (c) => {
  let body: OrderPayload;
  try {
    body = (await c.req.json()) as OrderPayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  let parsed: Awaited<ReturnType<typeof validateAndResolveOrderInput>>;
  try {
    parsed = await validateAndResolveOrderInput(c.env.DB, body);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid order input' },
      400
    );
  }

  const initialStatusRaw =
    body.status === undefined ? 'Baru' : String(body.status).trim();
  if (!(ORDER_STATUSES as readonly string[]).includes(initialStatusRaw)) {
    return c.json(
      { error: `Status must be one of: ${ORDER_STATUSES.join(', ')}` },
      400
    );
  }
  const initialStatus = initialStatusRaw as OrderStatus;

  const subtotalSen = parsed.resolvedItems.reduce(
    (sum, it) => sum + it.quantityBalang * it.unitPriceSen,
    0
  );
  const totalSen = subtotalSen + parsed.deliveryChargeSen;

  let initialPayment: { paymentStatus: PaymentStatus; amountPaidSen: number };
  try {
    initialPayment = resolvePaymentState(totalSen, {
      payment_status: body.payment_status,
      amount_paid_sen: body.amount_paid_sen,
      amount_paid_rm: body.amount_paid_rm,
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid payment input' },
      400
    );
  }

  const inserted = await c.env.DB.prepare(
    `INSERT INTO orders (
       customer_name,
       customer_phone,
       status,
       payment_status,
       amount_paid_sen,
       fulfillment_type,
       delivery_charge_sen,
       delivery_cost_sen,
       notes,
       order_date,
       completed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'Selesai' THEN datetime('now') ELSE NULL END)
     RETURNING id`
  )
    .bind(
      parsed.customerName,
      parsed.customerPhone,
      initialStatus,
      initialPayment.paymentStatus,
      initialPayment.amountPaidSen,
      parsed.fulfillmentType,
      parsed.deliveryChargeSen,
      parsed.deliveryCostSen,
      parsed.notes,
      parsed.orderDate,
      initialStatus
    )
    .first<{ id: number }>();

  if (!inserted) {
    return c.json({ error: 'Failed to create order' }, 500);
  }

  const statements: D1PreparedStatement[] = parsed.resolvedItems.map((item) =>
    c.env.DB.prepare(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity_balang, unit_price_sen)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(
      inserted.id,
      item.productId,
      item.productName,
      item.quantityBalang,
      item.unitPriceSen
    )
  );

  if (initialStatus === 'Selesai') {
    for (const item of parsed.resolvedItems) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE products SET stock_balang = stock_balang - ?, updated_at = datetime('now') WHERE id = ?`
        ).bind(item.quantityBalang, item.productId)
      );
    }
  }

  await c.env.DB.batch(statements);

  const warnings: string[] = [];
  if (initialStatus === 'Selesai') {
    const productIds = Array.from(
      new Set(parsed.resolvedItems.map((it) => it.productId))
    );
    const placeholders = productIds.map(() => '?').join(', ');
    const { results: updatedProducts } = await c.env.DB.prepare(
      `SELECT name, stock_balang FROM products WHERE id IN (${placeholders})`
    )
      .bind(...productIds)
      .all<{ name: string; stock_balang: number }>();
    for (const prod of updatedProducts) {
      if (prod.stock_balang < 0) {
        warnings.push(
          `"${prod.name}" stock is now ${prod.stock_balang} balang. Record an uli doh batch to replenish stock.`
        );
      }
    }
  }

  const order = await fetchOrderById(c.env.DB, inserted.id);
  return c.json({ order, warnings }, 201);
});

ordersRoutes.put('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid order ID' }, 400);
  }

  const existing = await fetchOrderById(c.env.DB, id);
  if (!existing) {
    return c.json({ error: 'Order not found' }, 404);
  }

  let body: OrderPayload;
  try {
    body = (await c.req.json()) as OrderPayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  let parsed: Awaited<ReturnType<typeof validateAndResolveOrderInput>>;
  try {
    parsed = await validateAndResolveOrderInput(c.env.DB, body);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid order input' },
      400
    );
  }

  // Reconcile amount_paid_sen and payment_status if total changed relative to existing amount_paid_sen
  const newSubtotal = parsed.resolvedItems.reduce(
    (sum, it) => sum + it.quantityBalang * it.unitPriceSen,
    0
  );
  const newTotal = newSubtotal + parsed.deliveryChargeSen;
  const nextAmountPaidSen = Math.min(existing.amount_paid_sen, newTotal);
  let nextPaymentStatus: PaymentStatus = existing.payment_status;
  if (nextAmountPaidSen <= 0) {
    nextPaymentStatus = 'unpaid';
  } else if (nextAmountPaidSen >= newTotal && newTotal > 0) {
    nextPaymentStatus = 'paid';
  } else {
    nextPaymentStatus = 'deposit';
  }

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE orders
       SET customer_name = ?,
           customer_phone = ?,
           fulfillment_type = ?,
           delivery_charge_sen = ?,
           delivery_cost_sen = ?,
           notes = ?,
           order_date = ?,
           payment_status = ?,
           amount_paid_sen = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).bind(
      parsed.customerName,
      parsed.customerPhone,
      parsed.fulfillmentType,
      parsed.deliveryChargeSen,
      parsed.deliveryCostSen,
      parsed.notes,
      parsed.orderDate,
      nextPaymentStatus,
      nextAmountPaidSen,
      id
    ),
    c.env.DB.prepare(`DELETE FROM order_items WHERE order_id = ?`).bind(id),
    ...parsed.resolvedItems.map((item) =>
      c.env.DB.prepare(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity_balang, unit_price_sen)
         VALUES (?, ?, ?, ?, ?)`
      ).bind(
        id,
        item.productId,
        item.productName,
        item.quantityBalang,
        item.unitPriceSen
      )
    ),
  ];

  // If this order was already marked Selesai, keep finished-goods stock in sync when items change
  if (existing.status === 'Selesai') {
    for (const oldItem of existing.items) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE products SET stock_balang = stock_balang + ?, updated_at = datetime('now') WHERE id = ?`
        ).bind(oldItem.quantity_balang, oldItem.product_id)
      );
    }
    for (const newItem of parsed.resolvedItems) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE products SET stock_balang = stock_balang - ?, updated_at = datetime('now') WHERE id = ?`
        ).bind(newItem.quantityBalang, newItem.productId)
      );
    }
  }

  await c.env.DB.batch(statements);

  const warnings: string[] = [];
  if (existing.status === 'Selesai') {
    const productIds = Array.from(
      new Set(parsed.resolvedItems.map((it) => it.productId))
    );
    const placeholders = productIds.map(() => '?').join(', ');
    const { results: updatedProducts } = await c.env.DB.prepare(
      `SELECT name, stock_balang FROM products WHERE id IN (${placeholders})`
    )
      .bind(...productIds)
      .all<{ name: string; stock_balang: number }>();
    for (const prod of updatedProducts) {
      if (prod.stock_balang < 0) {
        warnings.push(
          `"${prod.name}" stock is now ${prod.stock_balang} balang. Record an uli doh batch to replenish stock.`
        );
      }
    }
  }

  const order = await fetchOrderById(c.env.DB, id);
  return c.json({ order, warnings });
});

ordersRoutes.patch('/:id/status', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid order ID' }, 400);
  }

  let body: { status?: unknown };
  try {
    body = (await c.req.json()) as { status?: unknown };
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const nextStatusRaw = typeof body.status === 'string' ? body.status.trim() : '';
  if (!(ORDER_STATUSES as readonly string[]).includes(nextStatusRaw)) {
    return c.json(
      { error: `Status must be one of: ${ORDER_STATUSES.join(', ')}` },
      400
    );
  }
  const nextStatus = nextStatusRaw as OrderStatus;

  const existing = await fetchOrderById(c.env.DB, id);
  if (!existing) {
    return c.json({ error: 'Order not found' }, 404);
  }

  if (existing.status === nextStatus) {
    return c.json({ order: existing, warnings: [] });
  }

  const statements: D1PreparedStatement[] = [];
  const movingToSelesai = existing.status !== 'Selesai' && nextStatus === 'Selesai';
  const leavingSelesai = existing.status === 'Selesai' && nextStatus !== 'Selesai';

  if (movingToSelesai) {
    statements.push(
      c.env.DB.prepare(
        `UPDATE orders
         SET status = 'Selesai',
             completed_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ?`
      ).bind(id)
    );
    for (const item of existing.items) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE products
           SET stock_balang = stock_balang - ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).bind(item.quantity_balang, item.product_id)
      );
    }
  } else if (leavingSelesai) {
    statements.push(
      c.env.DB.prepare(
        `UPDATE orders
         SET status = ?,
             completed_at = NULL,
             updated_at = datetime('now')
         WHERE id = ?`
      ).bind(nextStatus, id)
    );
    for (const item of existing.items) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE products
           SET stock_balang = stock_balang + ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).bind(item.quantity_balang, item.product_id)
      );
    }
  } else {
    statements.push(
      c.env.DB.prepare(
        `UPDATE orders
         SET status = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).bind(nextStatus, id)
    );
  }

  await c.env.DB.batch(statements);

  const warnings: string[] = [];
  if (movingToSelesai && existing.items.length > 0) {
    const productIds = Array.from(new Set(existing.items.map((it) => it.product_id)));
    const placeholders = productIds.map(() => '?').join(', ');
    const { results: updatedProducts } = await c.env.DB.prepare(
      `SELECT name, stock_balang FROM products WHERE id IN (${placeholders})`
    )
      .bind(...productIds)
      .all<{ name: string; stock_balang: number }>();

    for (const prod of updatedProducts) {
      if (prod.stock_balang < 0) {
        warnings.push(
          `"${prod.name}" stock is now ${prod.stock_balang} balang. Record an uli doh batch to replenish stock.`
        );
      }
    }
  }

  const order = await fetchOrderById(c.env.DB, id);
  return c.json({ order, warnings });
});
