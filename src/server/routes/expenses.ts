import { Hono } from 'hono';
import type { Env } from '../../env';
import type { AuthVariables } from '../auth';
import { todayMYT } from '../lib/dates';
import { toSen } from '../lib/money';

export const EXPENSE_CATEGORIES = ['staff', 'utilities'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface MonthlyExpenseItem {
  id: number;
  month_yyyy_mm: string;
  category: ExpenseCategory;
  label: string;
  amount_sen: number;
  created_at: string;
}

interface ExpensePayload {
  month_yyyy_mm?: unknown;
  category?: unknown;
  label?: unknown;
  amount_sen?: unknown;
  amount_rm?: unknown;
}

function validateExpensePayload(body: ExpensePayload) {
  const month =
    typeof body.month_yyyy_mm === 'string' && body.month_yyyy_mm.trim() !== ''
      ? body.month_yyyy_mm.trim()
      : todayMYT().slice(0, 7);

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('Month must be in YYYY-MM format');
  }

  const catRaw = typeof body.category === 'string' ? body.category.trim() : '';
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(catRaw)) {
    throw new Error('Category must be "staff" or "utilities"');
  }
  const category = catRaw as ExpenseCategory;

  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (!label) {
    throw new Error(
      category === 'staff'
        ? 'Staff member name is required'
        : 'Utility name is required'
    );
  }

  let amountSen: number;
  if (
    body.amount_sen !== undefined &&
    body.amount_sen !== null &&
    body.amount_sen !== ''
  ) {
    const parsed = Number(body.amount_sen);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error('Amount must be a non-negative integer in sen');
    }
    amountSen = parsed;
  } else if (
    body.amount_rm !== undefined &&
    body.amount_rm !== null &&
    body.amount_rm !== ''
  ) {
    if (
      typeof body.amount_rm !== 'number' &&
      typeof body.amount_rm !== 'string'
    ) {
      throw new Error('Amount must be a valid RM number');
    }
    amountSen = toSen(body.amount_rm);
  } else {
    throw new Error('Expense amount is required');
  }

  return { month, category, label, amountSen };
}

function previousMonth(yyyyMm: string): string {
  const [yStr, mStr] = yyyyMm.split('-');
  let year = Number(yStr);
  let month = Number(mStr) - 1;
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export const expensesRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

expensesRoutes.get('/', async (c) => {
  const monthFilter = c.req.query('month')?.trim();
  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (monthFilter) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthFilter)) {
      return c.json({ error: 'Month filter must be YYYY-MM' }, 400);
    }
    whereClauses.push(`month_yyyy_mm = ?`);
    params.push(monthFilter);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const { results } = await c.env.DB.prepare(
    `SELECT id, month_yyyy_mm, category, label, amount_sen, created_at
     FROM monthly_expenses
     ${whereSql}
     ORDER BY month_yyyy_mm DESC, category ASC, label ASC, id ASC`
  )
    .bind(...params)
    .all<MonthlyExpenseItem>();

  const summary = results.reduce(
    (acc, item) => ({
      staff_total_sen:
        acc.staff_total_sen + (item.category === 'staff' ? item.amount_sen : 0),
      utilities_total_sen:
        acc.utilities_total_sen +
        (item.category === 'utilities' ? item.amount_sen : 0),
      total_sen: acc.total_sen + item.amount_sen,
    }),
    { staff_total_sen: 0, utilities_total_sen: 0, total_sen: 0 }
  );

  return c.json({ expenses: results, summary });
});

expensesRoutes.post('/', async (c) => {
  let body: ExpensePayload;
  try {
    body = (await c.req.json()) as ExpensePayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  let parsed: ReturnType<typeof validateExpensePayload>;
  try {
    parsed = validateExpensePayload(body);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid expense input' },
      400
    );
  }

  const expense = await c.env.DB.prepare(
    `INSERT INTO monthly_expenses (month_yyyy_mm, category, label, amount_sen)
     VALUES (?, ?, ?, ?)
     RETURNING id, month_yyyy_mm, category, label, amount_sen, created_at`
  )
    .bind(parsed.month, parsed.category, parsed.label, parsed.amountSen)
    .first<MonthlyExpenseItem>();

  return c.json({ expense }, 201);
});

expensesRoutes.post('/copy-previous-staff', async (c) => {
  let body: { target_month?: unknown };
  try {
    body = (await c.req.json()) as { target_month?: unknown };
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const targetMonth =
    typeof body.target_month === 'string' ? body.target_month.trim() : '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(targetMonth)) {
    return c.json({ error: 'target_month must be in YYYY-MM format' }, 400);
  }

  const prevMonth = previousMonth(targetMonth);

  const { results: prevStaff } = await c.env.DB.prepare(
    `SELECT label, amount_sen
     FROM monthly_expenses
     WHERE month_yyyy_mm = ? AND category = 'staff'
     ORDER BY id ASC`
  )
    .bind(prevMonth)
    .all<{ label: string; amount_sen: number }>();

  if (prevStaff.length === 0) {
    return c.json({ copied: 0, source_month: prevMonth });
  }

  const { results: existingStaff } = await c.env.DB.prepare(
    `SELECT LOWER(label) AS lower_label
     FROM monthly_expenses
     WHERE month_yyyy_mm = ? AND category = 'staff'`
  )
    .bind(targetMonth)
    .all<{ lower_label: string }>();

  const existingNames = new Set(existingStaff.map((s) => s.lower_label));
  const toInsert = prevStaff.filter(
    (s) => !existingNames.has(s.label.toLowerCase())
  );

  if (toInsert.length > 0) {
    await c.env.DB.batch(
      toInsert.map((s) =>
        c.env.DB.prepare(
          `INSERT INTO monthly_expenses (month_yyyy_mm, category, label, amount_sen)
           VALUES (?, 'staff', ?, ?)`
        ).bind(targetMonth, s.label, s.amount_sen)
      )
    );
  }

  return c.json({ copied: toInsert.length, source_month: prevMonth });
});

expensesRoutes.put('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid expense ID' }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT id FROM monthly_expenses WHERE id = ?`
  )
    .bind(id)
    .first<{ id: number }>();

  if (!existing) {
    return c.json({ error: 'Expense not found' }, 404);
  }

  let body: ExpensePayload;
  try {
    body = (await c.req.json()) as ExpensePayload;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  let parsed: ReturnType<typeof validateExpensePayload>;
  try {
    parsed = validateExpensePayload(body);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid expense input' },
      400
    );
  }

  const expense = await c.env.DB.prepare(
    `UPDATE monthly_expenses
     SET month_yyyy_mm = ?, category = ?, label = ?, amount_sen = ?
     WHERE id = ?
     RETURNING id, month_yyyy_mm, category, label, amount_sen, created_at`
  )
    .bind(parsed.month, parsed.category, parsed.label, parsed.amountSen, id)
    .first<MonthlyExpenseItem>();

  return c.json({ expense });
});

expensesRoutes.delete('/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid expense ID' }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT id FROM monthly_expenses WHERE id = ?`
  )
    .bind(id)
    .first<{ id: number }>();

  if (!existing) {
    return c.json({ error: 'Expense not found' }, 404);
  }

  await c.env.DB.prepare(`DELETE FROM monthly_expenses WHERE id = ?`)
    .bind(id)
    .run();

  return c.json({ ok: true });
});
