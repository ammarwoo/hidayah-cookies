import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { formatRM } from '../lib/money';

interface ProductionPlanRow {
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

interface BatchItem {
  id: number;
  product_id: number;
  product_name: string;
  uli_count: number;
  balang_produced: number;
  cost_per_uli_sen: number;
  total_cost_sen: number;
  notes: string;
  batch_date: string;
}

interface ProductionSummary {
  total_uli: number;
  total_balang: number;
  total_ingredient_cost_sen: number;
}

function todayLocalISO(): string {
  const now = new Date();
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function ProductionPage() {
  const [plan, setPlan] = useState<ProductionPlanRow[]>([]);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [summary, setSummary] = useState<ProductionSummary>({
    total_uli: 0,
    total_balang: 0,
    total_ingredient_cost_sen: 0,
  });
  const [monthFilter, setMonthFilter] = useState(todayLocalISO().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Batch form state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [targetBalangHelper, setTargetBalangHelper] = useState('');
  const [uliCount, setUliCount] = useState('1');
  const [balangProduced, setBalangProduced] = useState('');
  const [batchDate, setBatchDate] = useState(todayLocalISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const batchUrl = monthFilter
        ? `/api/production?month=${encodeURIComponent(monthFilter)}`
        : '/api/production';
      const [planRes, batchRes] = await Promise.all([
        fetch('/api/production/plan'),
        fetch(batchUrl),
      ]);
      const planJson = (await planRes.json()) as {
        plan?: ProductionPlanRow[];
        error?: string;
      };
      const batchJson = (await batchRes.json()) as {
        batches?: BatchItem[];
        summary?: ProductionSummary;
        error?: string;
      };
      if (!planRes.ok) {
        throw new Error(planJson.error || 'Failed to load production plan');
      }
      if (!batchRes.ok) {
        throw new Error(batchJson.error || 'Failed to load production batches');
      }
      setPlan(planJson.plan ?? []);
      setBatches(batchJson.batches ?? []);
      setSummary(
        batchJson.summary ?? {
          total_uli: 0,
          total_balang: 0,
          total_ingredient_cost_sen: 0,
        }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load production');
    } finally {
      setLoading(false);
    }
  }, [monthFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedPlanItem = useMemo(
    () => plan.find((p) => String(p.product_id) === productId) ?? null,
    [plan, productId]
  );

  function openBatchForm(prefill?: { prodId: number; uli: number; note?: string }) {
    const item = prefill
      ? plan.find((p) => p.product_id === prefill.prodId)
      : plan[0];
    const uli = prefill ? Math.max(1, prefill.uli) : 1;
    setProductId(item ? String(item.product_id) : '');
    setTargetBalangHelper('');
    setUliCount(String(uli));
    setBalangProduced(item ? String(uli * item.balang_per_uli) : '');
    setBatchDate(todayLocalISO());
    setNotes(prefill?.note ?? '');
    setError(null);
    setIsFormOpen(true);
  }

  function handleProductSelect(nextId: string) {
    setProductId(nextId);
    const item = plan.find((p) => String(p.product_id) === nextId);
    const uli = Number(uliCount) || 1;
    if (item) {
      setBalangProduced(String(uli * item.balang_per_uli));
    }
  }

  function handleUliChange(nextUliStr: string) {
    setUliCount(nextUliStr);
    const uli = Number(nextUliStr);
    if (selectedPlanItem && Number.isInteger(uli) && uli > 0) {
      setBalangProduced(String(uli * selectedPlanItem.balang_per_uli));
    }
  }

  function handleTargetBalangChange(nextTargetStr: string) {
    setTargetBalangHelper(nextTargetStr);
    const target = Number(nextTargetStr);
    if (selectedPlanItem && Number.isFinite(target) && target > 0) {
      const suggested = Math.ceil(target / selectedPlanItem.balang_per_uli);
      setUliCount(String(suggested));
      setBalangProduced(String(suggested * selectedPlanItem.balang_per_uli));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: Number(productId),
          uli_count: Number(uliCount),
          balang_produced: balangProduced ? Number(balangProduced) : undefined,
          batch_date: batchDate,
          notes: notes.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to record batch');
      }
      setIsFormOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record batch');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteBatch(batch: BatchItem) {
    if (
      !window.confirm(
        `Delete batch of ${batch.uli_count} uli ${batch.product_name} (${batch.balang_produced} balang)? This will deduct ${batch.balang_produced} balang from stock.`
      )
    ) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/production/${batch.id}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete batch');
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete batch');
    }
  }

  const estimatedBatchCostSen =
    selectedPlanItem && Number.isInteger(Number(uliCount)) && Number(uliCount) > 0
      ? Number(uliCount) * selectedPlanItem.cost_per_uli_sen
      : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">
            Production (<em>Uli Doh</em>)
          </h2>
          <p className="text-xs text-stone-500">
            Suggested dough batches for active orders & finished-goods baking log.
          </p>
        </div>

        <button
          type="button"
          disabled={plan.length === 0}
          onClick={() => openBatchForm()}
          className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-amber-800 disabled:opacity-40"
        >
          + Record Uli Batch
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Suggested Uli Planner */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-stone-900">
            Suggested <em>Uli</em> Planner (Active Orders)
          </h3>
          <span className="text-[11px] text-stone-500">Rounds up automatically</span>
        </div>

        {plan.length === 0 ? (
          <p className="mt-2 text-xs text-stone-500">
            Add active cookie products first to plan dough batches.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-stone-100">
            {plan.map((item) => (
              <div
                key={item.product_id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div>
                  <p className="font-bold text-stone-900">
                    {item.product_name}{' '}
                    <span className="font-normal text-stone-500">
                      (1 uli = {item.balang_per_uli} balang)
                    </span>
                  </p>
                  <p className="mt-0.5 text-stone-600">
                    Active orders: <strong>{item.active_ordered_balang} balang</strong>{' '}
                    ({item.order_suggested_uli} uli) · Stock:{' '}
                    <strong
                      className={
                        item.current_stock_balang < 0
                          ? 'text-red-700'
                          : 'text-stone-800'
                      }
                    >
                      {item.current_stock_balang} balang
                    </strong>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {item.net_suggested_uli > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        openBatchForm({
                          prodId: item.product_id,
                          uli: item.net_suggested_uli,
                          note: `For active orders (${item.net_needed_balang} balang needed)`,
                        })
                      }
                      className="rounded-xl bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-200"
                    >
                      Bake {item.net_suggested_uli} uli (+
                      {item.extra_stock_after_bake_balang} extra stock)
                    </button>
                  ) : (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      Stock covers orders
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Record Uli Batch Form */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-stone-900">
              Record <em>Uli Doh</em> Batch
            </h3>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-xs font-medium text-stone-500 hover:text-stone-800"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Cookie Product
              </label>
              <select
                value={productId}
                onChange={(e) => handleProductSelect(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm"
              >
                {plan.map((p) => (
                  <option key={p.product_id} value={p.product_id}>
                    {p.product_name} (1 uli = {p.balang_per_uli} balang)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Quick Calculator: Target Balang (optional)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                placeholder="Type balang (e.g. 30) to suggest uli"
                value={targetBalangHelper}
                onChange={(e) => handleTargetBalangChange(e.target.value)}
                className="mt-1 w-full rounded-xl border border-dashed border-amber-300 bg-amber-50/40 px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Number of Uli
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                required
                value={uliCount}
                onChange={(e) => handleUliChange(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Balang Produced
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                required
                value={balangProduced}
                onChange={(e) => setBalangProduced(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Batch Date
              </label>
              <input
                type="date"
                required
                value={batchDate}
                onChange={(e) => setBatchDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700">
              Notes (optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Weekend bazaar stock"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
            <span>
              Adds <strong>+{balangProduced || 0} balang</strong> to finished-goods
              stock
            </span>
            <span>
              Ingredient cost: <strong>{formatRM(estimatedBatchCostSen)}</strong>
            </span>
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
              {saving ? 'Saving...' : 'Save Batch'}
            </button>
          </div>
        </form>
      )}

      {/* Monthly Filter & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-stone-700">Month:</span>
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
          />
          {monthFilter && (
            <button
              type="button"
              onClick={() => setMonthFilter('')}
              className="text-xs font-medium text-stone-500 hover:underline"
            >
              All Months
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-3 text-xs text-stone-700">
          <span>
            Batches: <strong>{summary.total_uli} uli</strong>
          </span>
          <span>
            Yield: <strong>{summary.total_balang} balang</strong>
          </span>
          <span>
            Ingredient Cost:{' '}
            <strong className="text-amber-900">
              {formatRM(summary.total_ingredient_cost_sen)}
            </strong>
          </span>
        </div>
      </div>

      {/* Batches History */}
      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Loading production batches...
        </div>
      ) : batches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-xs text-stone-500">
          No <em>uli doh</em> batches recorded for this period.
        </div>
      ) : (
        <div className="space-y-2.5">
          {batches.map((b) => (
            <article
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
            >
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-stone-900">
                    {b.product_name}
                  </h4>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                    {b.uli_count} uli → +{b.balang_produced} balang
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-stone-500">
                  {b.batch_date} · Ingredient cost: {formatRM(b.total_cost_sen)} (
                  {formatRM(b.cost_per_uli_sen)}/uli)
                  {b.notes ? ` · ${b.notes}` : ''}
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleDeleteBatch(b)}
                className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                Delete
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
