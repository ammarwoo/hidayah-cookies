import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/index';
import type { MonthlyExpenseItem } from '../src/server/routes/expenses';

describe('Monthly Staff & Utilities Expenses API (Feature 8)', () => {
  const devEnv = () => ({
    DB: env.DB,
    DEV_USER_EMAIL: 'owner@hidayahcookies.local',
  });

  beforeEach(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.prepare('DELETE FROM monthly_expenses').run();
  });

  it('records monthly per-staff salaries and utilities, copies previous month staff, edits, and deletes', async () => {
    const app = createApp();

    // November staff
    await app.request(
      'http://example.com/api/expenses',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month_yyyy_mm: '2026-11',
          category: 'staff',
          label: 'Siti',
          amount_rm: '1700.00',
        }),
      },
      devEnv()
    );

    // Copy November staff into December
    const copyRes = await app.request(
      'http://example.com/api/expenses/copy-previous-staff',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_month: '2026-12' }),
      },
      devEnv()
    );
    expect(copyRes.status).toBe(200);
    expect(await copyRes.json()).toEqual({ copied: 1, source_month: '2026-11' });

    // Add December utility (TNB Electricity RM 220.50)
    const utilRes = await app.request(
      'http://example.com/api/expenses',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month_yyyy_mm: '2026-12',
          category: 'utilities',
          label: 'Electricity (TNB)',
          amount_rm: '220.50',
        }),
      },
      devEnv()
    );
    expect(utilRes.status).toBe(201);
    const utilItem = ((await utilRes.json()) as { expense: MonthlyExpenseItem })
      .expense;

    // Verify December summary
    const decRes = await app.request(
      'http://example.com/api/expenses?month=2026-12',
      {},
      devEnv()
    );
    expect(decRes.status).toBe(200);
    const decBody = (await decRes.json()) as {
      expenses: MonthlyExpenseItem[];
      summary: {
        staff_total_sen: number;
        utilities_total_sen: number;
        total_sen: number;
      };
    };
    expect(decBody.expenses).toHaveLength(2);
    expect(decBody.summary).toEqual({
      staff_total_sen: 170000,
      utilities_total_sen: 22050,
      total_sen: 192050,
    });

    // Update utility to RM 250.00
    const updRes = await app.request(
      `http://example.com/api/expenses/${utilItem.id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month_yyyy_mm: '2026-12',
          category: 'utilities',
          label: 'Electricity (TNB)',
          amount_rm: '250.00',
        }),
      },
      devEnv()
    );
    expect(updRes.status).toBe(200);

    // Delete utility
    const delRes = await app.request(
      `http://example.com/api/expenses/${utilItem.id}`,
      { method: 'DELETE' },
      devEnv()
    );
    expect(delRes.status).toBe(200);
  });
});
