import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { formatRM, senToInputRM } from '../lib/money';

type ExpenseCategory = 'staff' | 'utilities';

interface ExpenseItem {
  id: number;
  month_yyyy_mm: string;
  category: ExpenseCategory;
  label: string;
  amount_sen: number;
}

interface ExpenseSummary {
  staff_total_sen: number;
  utilities_total_sen: number;
  total_sen: number;
}

function currentMonthMYT(): string {
  const now = new Date();
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

const QUICK_UTILITIES = ['Electricity (TNB)', 'Water', 'Cooking Gas', 'Internet'];

export function ExpensesPage() {
  const [selectedMonth, setSelectedMonth] = useState(currentMonthMYT());
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary>({
    staff_total_sen: 0,
    utilities_total_sen: 0,
    total_sen: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Form state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [category, setCategory] = useState<ExpenseCategory>('staff');
  const [label, setLabel] = useState('');
  const [amountRm, setAmountRm] = useState('');
  const [saving, setSaving] = useState(false);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/expenses?month=${encodeURIComponent(selectedMonth)}`
      );
      const data = (await res.json()) as {
        expenses?: ExpenseItem[];
        summary?: ExpenseSummary;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load monthly expenses');
      }
      setExpenses(data.expenses ?? []);
      setSummary(
        data.summary ?? {
          staff_total_sen: 0,
          utilities_total_sen: 0,
          total_sen: 0,
        }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load expenses');
    } finally {
      setLoading(false);
    }
  }, [selectedMonth]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  function openNewForm(cat: ExpenseCategory) {
    setEditingId(null);
    setCategory(cat);
    setLabel('');
    setAmountRm(cat === 'staff' ? '1700.00' : '');
    setError(null);
    setInfoMsg(null);
    setIsFormOpen(true);
  }

  function openEditForm(item: ExpenseItem) {
    setEditingId(item.id);
    setCategory(item.category);
    setLabel(item.label);
    setAmountRm(senToInputRM(item.amount_sen));
    setError(null);
    setInfoMsg(null);
    setIsFormOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setInfoMsg(null);

    try {
      const payload = {
        month_yyyy_mm: selectedMonth,
        category,
        label: label.trim(),
        amount_rm: amountRm.trim(),
      };
      const url = editingId ? `/api/expenses/${editingId}` : '/api/expenses';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save expense');
      }
      setIsFormOpen(false);
      setEditingId(null);
      await loadExpenses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save expense');
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyPreviousStaff() {
    setError(null);
    setInfoMsg(null);
    try {
      const res = await fetch('/api/expenses/copy-previous-staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_month: selectedMonth }),
      });
      const data = (await res.json()) as {
        copied?: number;
        source_month?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to copy previous staff');
      }
      setInfoMsg(
        data.copied && data.copied > 0
          ? `Copied ${data.copied} staff entry(s) from ${data.source_month}.`
          : `No new staff entries to copy from ${data.source_month}.`
      );
      await loadExpenses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to copy staff');
    }
  }

  async function handleDelete(item: ExpenseItem) {
    if (!window.confirm(`Delete "${item.label}" (${formatRM(item.amount_sen)})?`)) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/expenses/${item.id}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete expense');
      }
      await loadExpenses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete expense');
    }
  }

  const staffList = expenses.filter((e) => e.category === 'staff');
  const utilitiesList = expenses.filter((e) => e.category === 'utilities');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Monthly Expenses</h2>
          <p className="text-xs text-stone-500">
            Staff cost per staff member & monthly utility bills.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="month"
            aria-label="Select expense month"
            value={selectedMonth}
            onChange={(e) => {
              if (e.target.value) setSelectedMonth(e.target.value);
            }}
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-800"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {infoMsg && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          {infoMsg}
        </div>
      )}

      {/* Monthly Totals */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-stone-500">
            Staff Cost
          </p>
          <p className="mt-1 text-base font-bold text-stone-900">
            {formatRM(summary.staff_total_sen)}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-stone-500">
            Utilities
          </p>
          <p className="mt-1 text-base font-bold text-stone-900">
            {formatRM(summary.utilities_total_sen)}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-stone-500">
            Total Overhead
          </p>
          <p className="mt-1 text-base font-bold text-amber-900">
            {formatRM(summary.total_sen)}
          </p>
        </div>
      </div>

      {/* Add / Edit Expense Form */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-stone-900">
              {editingId ? 'Edit Expense' : `Add Expense (${selectedMonth})`}
            </h3>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-xs font-medium text-stone-500 hover:text-stone-800"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setCategory('staff')}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                category === 'staff'
                  ? 'border-amber-700 bg-amber-50 text-amber-900'
                  : 'border-stone-300 bg-white text-stone-600'
              }`}
            >
              Staff Salary / Cost
            </button>
            <button
              type="button"
              onClick={() => setCategory('utilities')}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                category === 'utilities'
                  ? 'border-amber-700 bg-amber-50 text-amber-900'
                  : 'border-stone-300 bg-white text-stone-600'
              }`}
            >
              Utility Bill
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-stone-700">
                {category === 'staff' ? 'Staff Member Name' : 'Utility Name'}
              </label>
              <input
                type="text"
                required
                placeholder={
                  category === 'staff'
                    ? 'e.g. Siti'
                    : 'e.g. Electricity (TNB) / Cooking Gas'
                }
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
              />
              {category === 'utilities' && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {QUICK_UTILITIES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLabel(preset)}
                      className="rounded-lg bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700 hover:bg-stone-200"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Monthly Amount (RM)
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                placeholder={category === 'staff' ? '1700.00' : '180.00'}
                value={amountRm}
                onChange={(e) => setAmountRm(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Expense'}
            </button>
          </div>
        </form>
      )}

      {/* Staff Section */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-stone-900">
              Staff Costs ({selectedMonth})
            </h3>
            <p className="text-xs text-stone-500">Entered monthly per staff member</p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyPreviousStaff()}
              className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Copy Last Month
            </button>
            <button
              type="button"
              onClick={() => openNewForm('staff')}
              className="rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
            >
              + Add Staff
            </button>
          </div>
        </div>

        {loading ? (
          <p className="mt-3 text-xs text-stone-500">Loading...</p>
        ) : staffList.length === 0 ? (
          <p className="mt-3 text-xs text-stone-500">
            No staff salaries recorded for {selectedMonth}.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-stone-100">
            {staffList.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between py-2.5 text-sm"
              >
                <span className="font-semibold text-stone-800">{item.label}</span>
                <div className="flex items-center gap-2">
                  <strong className="text-stone-900">
                    {formatRM(item.amount_sen)}
                  </strong>
                  <button
                    type="button"
                    onClick={() => openEditForm(item)}
                    className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs text-stone-700 hover:bg-stone-100"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    className="rounded-lg border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Utilities Section */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-stone-900">
              Utilities ({selectedMonth})
            </h3>
            <p className="text-xs text-stone-500">
              Electricity, water, gas, internet, etc.
            </p>
          </div>

          <button
            type="button"
            onClick={() => openNewForm('utilities')}
            className="rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
          >
            + Add Utility
          </button>
        </div>

        {loading ? (
          <p className="mt-3 text-xs text-stone-500">Loading...</p>
        ) : utilitiesList.length === 0 ? (
          <p className="mt-3 text-xs text-stone-500">
            No utility bills recorded for {selectedMonth}.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-stone-100">
            {utilitiesList.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between py-2.5 text-sm"
              >
                <span className="font-semibold text-stone-800">{item.label}</span>
                <div className="flex items-center gap-2">
                  <strong className="text-stone-900">
                    {formatRM(item.amount_sen)}
                  </strong>
                  <button
                    type="button"
                    onClick={() => openEditForm(item)}
                    className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs text-stone-700 hover:bg-stone-100"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    className="rounded-lg border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
