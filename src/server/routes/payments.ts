import { Hono } from 'hono';
import type { Env } from '../../env';
import type { AuthVariables } from '../auth';
import { toSen } from '../lib/money';
import {
  fetchOrderById,
  PAYMENT_STATUSES,
  type PaymentStatus,
} from './orders';

export interface PaymentPayload {
  payment_status?: unknown;
  amount_paid_sen?: unknown;
  amount_paid_rm?: unknown;
}

export function resolvePaymentState(
  totalSen: number,
  payload: PaymentPayload
): { paymentStatus: PaymentStatus; amountPaidSen: number } {
  const statusRaw =
    typeof payload.payment_status === 'string'
      ? payload.payment_status.trim()
      : undefined;

  if (
    statusRaw !== undefined &&
    !(PAYMENT_STATUSES as readonly string[]).includes(statusRaw)
  ) {
    throw new Error(`Payment status must be one of: ${PAYMENT_STATUSES.join(', ')}`);
  }

  let explicitAmountSen: number | undefined;
  if (
    payload.amount_paid_sen !== undefined &&
    payload.amount_paid_sen !== null &&
    payload.amount_paid_sen !== ''
  ) {
    const parsed = Number(payload.amount_paid_sen);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error('Amount paid must be a non-negative integer in sen');
    }
    explicitAmountSen = parsed;
  } else if (
    payload.amount_paid_rm !== undefined &&
    payload.amount_paid_rm !== null &&
    payload.amount_paid_rm !== ''
  ) {
    if (
      typeof payload.amount_paid_rm !== 'number' &&
      typeof payload.amount_paid_rm !== 'string'
    ) {
      throw new Error('Amount paid must be a valid RM value');
    }
    explicitAmountSen = toSen(payload.amount_paid_rm);
  }

  if (statusRaw === 'unpaid' && explicitAmountSen === undefined) {
    return { paymentStatus: 'unpaid', amountPaidSen: 0 };
  }

  if (statusRaw === 'paid' && explicitAmountSen === undefined) {
    return { paymentStatus: 'paid', amountPaidSen: totalSen };
  }

  const amountPaidSen = explicitAmountSen ?? 0;

  if (amountPaidSen > totalSen) {
    throw new Error('Amount paid cannot exceed the order total');
  }

  if (statusRaw === 'deposit' && (amountPaidSen <= 0 || amountPaidSen >= totalSen)) {
    throw new Error(
      'Deposit amount must be greater than RM 0.00 and less than the order total'
    );
  }

  if (statusRaw === 'unpaid' && amountPaidSen > 0) {
    throw new Error('Unpaid orders must have RM 0.00 paid');
  }

  if (statusRaw === 'paid' && amountPaidSen < totalSen) {
    throw new Error('Fully paid orders must match the full order total');
  }

  let derivedStatus: PaymentStatus;
  if (amountPaidSen <= 0) {
    derivedStatus = 'unpaid';
  } else if (amountPaidSen >= totalSen && totalSen > 0) {
    derivedStatus = 'paid';
  } else {
    derivedStatus = 'deposit';
  }

  return {
    paymentStatus: (statusRaw as PaymentStatus | undefined) ?? derivedStatus,
    amountPaidSen,
  };
}

export const paymentsRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

paymentsRoutes.patch('/:id/payment', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid order ID' }, 400);
  }

  const existing = await fetchOrderById(c.env.DB, id);
  if (!existing) {
    return c.json({ error: 'Order not found' }, 404);
  }

  let body: PaymentPayload;
  try {
    body = (await c.req.json()) as PaymentPayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  let resolved: { paymentStatus: PaymentStatus; amountPaidSen: number };
  try {
    resolved = resolvePaymentState(existing.total_sen, body);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid payment input' },
      400
    );
  }

  await c.env.DB.prepare(
    `UPDATE orders
     SET payment_status = ?,
         amount_paid_sen = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(resolved.paymentStatus, resolved.amountPaidSen, id)
    .run();

  const order = await fetchOrderById(c.env.DB, id);
  return c.json({ order });
});
