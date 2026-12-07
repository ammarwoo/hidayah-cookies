import { Hono } from 'hono';
import * as XLSX from 'xlsx';
import type { Env } from '../../env';
import type { AuthVariables } from '../auth';
import { todayMYT } from '../lib/dates';
import { fromSen } from '../lib/money';
import { costPerBalangSen } from '../lib/uli';

export const exportRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

exportRoutes.get('/excel', async (c) => {
  // 1) Orders
  const { results: ordersRaw } = await c.env.DB.prepare(
    `SELECT
       o.id,
       o.order_date,
       o.customer_name,
       o.customer_phone,
       o.status,
       o.payment_status,
       o.fulfillment_type,
       o.delivery_charge_sen,
       o.delivery_cost_sen,
       o.amount_paid_sen,
       o.notes,
       o.completed_at,
       o.created_at,
       COALESCE(
         (SELECT SUM(oi.quantity_balang * oi.unit_price_sen)
          FROM order_items oi
          WHERE oi.order_id = o.id),
         0
       ) AS items_subtotal_sen
     FROM orders o
     ORDER BY o.order_date ASC, o.id ASC`
  ).all<{
    id: number;
    order_date: string;
    customer_name: string;
    customer_phone: string;
    status: string;
    payment_status: string;
    fulfillment_type: string;
    delivery_charge_sen: number;
    delivery_cost_sen: number;
    amount_paid_sen: number;
    notes: string;
    completed_at: string | null;
    created_at: string;
    items_subtotal_sen: number;
  }>();

  const ordersRows = ordersRaw.map((o) => {
    const delCharge = o.fulfillment_type === 'delivery' ? o.delivery_charge_sen : 0;
    const delCost = o.fulfillment_type === 'delivery' ? o.delivery_cost_sen : 0;
    const totalSen = o.items_subtotal_sen + delCharge;
    const balanceSen = Math.max(0, totalSen - o.amount_paid_sen);

    return {
      order_id: o.id,
      order_date: o.order_date,
      month: o.order_date.slice(0, 7),
      customer_name: o.customer_name,
      customer_phone: o.customer_phone,
      status: o.status,
      payment_status: o.payment_status,
      fulfillment_type: o.fulfillment_type,
      items_subtotal_rm: fromSen(o.items_subtotal_sen),
      delivery_charge_rm: fromSen(delCharge),
      total_rm: fromSen(totalSen),
      amount_paid_rm: fromSen(o.amount_paid_sen),
      balance_rm: fromSen(balanceSen),
      delivery_cost_rm: fromSen(delCost),
      notes: o.notes,
      completed_at: o.completed_at ?? '',
      created_at: o.created_at,
    };
  });

  // 2) Order Items
  const { results: itemsRaw } = await c.env.DB.prepare(
    `SELECT
       oi.id,
       oi.order_id,
       o.order_date,
       o.status AS order_status,
       o.customer_name,
       oi.product_id,
       oi.product_name,
       oi.quantity_balang,
       oi.unit_price_sen
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     ORDER BY o.order_date ASC, oi.order_id ASC, oi.id ASC`
  ).all<{
    id: number;
    order_id: number;
    order_date: string;
    order_status: string;
    customer_name: string;
    product_id: number;
    product_name: string;
    quantity_balang: number;
    unit_price_sen: number;
  }>();

  const orderItemsRows = itemsRaw.map((it) => ({
    item_id: it.id,
    order_id: it.order_id,
    order_date: it.order_date,
    month: it.order_date.slice(0, 7),
    order_status: it.order_status,
    customer_name: it.customer_name,
    product_id: it.product_id,
    product_name: it.product_name,
    quantity_balang: it.quantity_balang,
    unit_price_rm: fromSen(it.unit_price_sen),
    line_total_rm: fromSen(it.quantity_balang * it.unit_price_sen),
  }));

  // 3) Products & Recipes
  const { results: productsRaw } = await c.env.DB.prepare(
    `SELECT
       p.id,
       p.name,
       p.is_active,
       p.price_sen,
       p.balang_per_uli,
       p.stock_balang,
       COALESCE(r.ingredients_text, '') AS ingredients_text,
       COALESCE(r.cost_per_uli_sen, 0) AS cost_per_uli_sen,
       p.created_at,
       p.updated_at
     FROM products p
     LEFT JOIN recipes r ON r.product_id = p.id
     ORDER BY p.id ASC`
  ).all<{
    id: number;
    name: string;
    is_active: number;
    price_sen: number;
    balang_per_uli: number;
    stock_balang: number;
    ingredients_text: string;
    cost_per_uli_sen: number;
    created_at: string;
    updated_at: string;
  }>();

  const productsRows = productsRaw.map((p) => ({
    product_id: p.id,
    name: p.name,
    is_active: p.is_active === 1 ? 'Active' : 'Archived',
    price_rm: fromSen(p.price_sen),
    balang_per_uli: p.balang_per_uli,
    stock_balang: p.stock_balang,
    ingredients: p.ingredients_text,
    cost_per_uli_rm: fromSen(p.cost_per_uli_sen),
    est_cost_per_balang_rm: fromSen(
      costPerBalangSen(p.cost_per_uli_sen, p.balang_per_uli)
    ),
    created_at: p.created_at,
    updated_at: p.updated_at,
  }));

  // 4) Production (Uli Doh)
  const { results: prodRaw } = await c.env.DB.prepare(
    `SELECT
       pb.id,
       pb.batch_date,
       pb.product_id,
       p.name AS product_name,
       pb.uli_count,
       pb.balang_produced,
       pb.cost_per_uli_sen,
       pb.total_cost_sen,
       pb.notes,
       pb.created_at
     FROM production_batches pb
     INNER JOIN products p ON p.id = pb.product_id
     ORDER BY pb.batch_date ASC, pb.id ASC`
  ).all<{
    id: number;
    batch_date: string;
    product_id: number;
    product_name: string;
    uli_count: number;
    balang_produced: number;
    cost_per_uli_sen: number;
    total_cost_sen: number;
    notes: string;
    created_at: string;
  }>();

  const productionRows = prodRaw.map((b) => ({
    batch_id: b.id,
    batch_date: b.batch_date,
    month: b.batch_date.slice(0, 7),
    product_id: b.product_id,
    product_name: b.product_name,
    uli_count: b.uli_count,
    balang_produced: b.balang_produced,
    cost_per_uli_rm: fromSen(b.cost_per_uli_sen),
    total_cost_rm: fromSen(b.total_cost_sen),
    notes: b.notes,
    created_at: b.created_at,
  }));

  // 5) Stock Adjustments
  const { results: adjRaw } = await c.env.DB.prepare(
    `SELECT
       sa.id,
       sa.adjusted_at,
       sa.product_id,
       p.name AS product_name,
       sa.reason,
       sa.delta_balang,
       sa.notes,
       sa.created_at
     FROM stock_adjustments sa
     INNER JOIN products p ON p.id = sa.product_id
     ORDER BY sa.adjusted_at ASC, sa.id ASC`
  ).all<{
    id: number;
    adjusted_at: string;
    product_id: number;
    product_name: string;
    reason: string;
    delta_balang: number;
    notes: string;
    created_at: string;
  }>();

  const adjustmentsRows = adjRaw.map((a) => ({
    adjustment_id: a.id,
    adjusted_at: a.adjusted_at,
    month: a.adjusted_at.slice(0, 7),
    product_id: a.product_id,
    product_name: a.product_name,
    reason: a.reason,
    delta_balang: a.delta_balang,
    notes: a.notes,
    created_at: a.created_at,
  }));

  // 6) Monthly Expenses
  const { results: expRaw } = await c.env.DB.prepare(
    `SELECT
       id,
       month_yyyy_mm,
       category,
       label,
       amount_sen,
       created_at
     FROM monthly_expenses
     ORDER BY month_yyyy_mm ASC, category ASC, id ASC`
  ).all<{
    id: number;
    month_yyyy_mm: string;
    category: string;
    label: string;
    amount_sen: number;
    created_at: string;
  }>();

  const expensesRows = expRaw.map((e) => ({
    expense_id: e.id,
    month: e.month_yyyy_mm,
    category: e.category,
    label: e.label,
    amount_rm: fromSen(e.amount_sen),
    created_at: e.created_at,
  }));

  const wb = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(ordersRows, {
      header: [
        'order_id',
        'order_date',
        'month',
        'customer_name',
        'customer_phone',
        'status',
        'payment_status',
        'fulfillment_type',
        'items_subtotal_rm',
        'delivery_charge_rm',
        'total_rm',
        'amount_paid_rm',
        'balance_rm',
        'delivery_cost_rm',
        'notes',
        'completed_at',
        'created_at',
      ],
    }),
    'Orders'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(orderItemsRows, {
      header: [
        'item_id',
        'order_id',
        'order_date',
        'month',
        'order_status',
        'customer_name',
        'product_id',
        'product_name',
        'quantity_balang',
        'unit_price_rm',
        'line_total_rm',
      ],
    }),
    'Order Items'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(productsRows, {
      header: [
        'product_id',
        'name',
        'is_active',
        'price_rm',
        'balang_per_uli',
        'stock_balang',
        'ingredients',
        'cost_per_uli_rm',
        'est_cost_per_balang_rm',
        'created_at',
        'updated_at',
      ],
    }),
    'Products'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(productionRows, {
      header: [
        'batch_id',
        'batch_date',
        'month',
        'product_id',
        'product_name',
        'uli_count',
        'balang_produced',
        'cost_per_uli_rm',
        'total_cost_rm',
        'notes',
        'created_at',
      ],
    }),
    'Production'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(adjustmentsRows, {
      header: [
        'adjustment_id',
        'adjusted_at',
        'month',
        'product_id',
        'product_name',
        'reason',
        'delta_balang',
        'notes',
        'created_at',
      ],
    }),
    'Stock Adjustments'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(expensesRows, {
      header: ['expense_id', 'month', 'category', 'label', 'amount_rm', 'created_at'],
    }),
    'Expenses'
  );

  const buffer = XLSX.write(wb, {
    type: 'array',
    bookType: 'xlsx',
  }) as ArrayBuffer;

  const filename = `hidayah-cookies-${todayMYT()}.xlsx`;

  return new Response(buffer, {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
});
