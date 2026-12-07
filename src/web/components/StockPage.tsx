import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { formatRM } from '../lib/money';

type AdjustmentReason = 'breakage' | 'gift' | 'sample' | 'correction';

interface StockRow {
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

interface StockTotals {
  total_stock_balang: number;
  total_reserved_balang: number;
  total_retail_value_sen: number;
  negative_stock_products: number;
}

interface AdjustmentItem {
  id: number;
  product_id: number;
  product_name: string;
  delta_balang: number;
  reason: AdjustmentReason;
  notes: string;
  adjusted_at: string;
}

function todayLocalISO(): string {
  const now = new Date();
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function reasonBadge(reason: AdjustmentReason): { label: string; cls: string } {
  switch (reason) {
    case 'breakage':
      return { label: 'Breakage', cls: 'bg-red-100 text-red-800' };
    case 'gift':
      return { label: 'Gift', cls: 'bg-purple-100 text-purple-800' };
    case 'sample':
      return { label: 'Sample', cls: 'bg-amber-100 text-amber-900' };
    case 'correction':
      return { label: 'Stocktake Correction', cls: 'bg-sky-100 text-sky-800' };
  }
}

export function StockPage() {
  const [stock, setStock] = useState<StockRow[]>([]);
  const [totals, setTotals] = useState<StockTotals>({
    total_stock_balang: 0,
    total_reserved_balang: 0,
    total_retail_value_sen: 0,
    negative_stock_products: 0,
  });
  const [adjustments, setAdjustments] = useState<AdjustmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Adjustment form state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [reason, setReason] = useState<AdjustmentReason>('breakage');
  const [quantityStr, setQuantityStr] = useState('1');
  const [adjustedAt, setAdjustedAt] = useState(todayLocalISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [stockRes, adjRes] = await Promise.all([
        fetch('/api/stock'),
        fetch('/api/stock/adjustments'),
      ]);
      const stockJson = (await stockRes.json()) as {
        stock?: StockRow[];
        totals?: StockTotals;
        error?: string;
      };
      const adjJson = (await adjRes.json()) as {
        adjustments?: AdjustmentItem[];
        error?: string;
      };
      if (!stockRes.ok) {
        throw new Error(stockJson.error || 'Failed to load stock');
      }
      if (!adjRes.ok) {
        throw new Error(adjJson.error || 'Failed to load adjustments');
      }
      setStock(stockJson.stock ?? []);
      setTotals(
        stockJson.totals ?? {
          total_stock_balang: 0,
          total_reserved_balang: 0,
          total_retail_value_sen: 0,
          negative_stock_products: 0,
        }
      );
      setAdjustments(adjJson.adjustments ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load stock');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openAdjustmentForm(prefillProductId?: number) {
    const firstId = prefillProductId ?? stock[0]?.product_id;
    setProductId(firstId ? String(firstId) : '');
    setReason('breakage');
    setQuantityStr('1');
    setAdjustedAt(todayLocalISO());
    setNotes('');
    setError(null);
    setIsFormOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const payload =
        reason === 'correction'
          ? {
              product_id: Number(productId),
              reason,
              delta_balang: Number(quantityStr),
              adjusted_at: adjustedAt,
              notes: notes.trim(),
            }
          : {
              product_id: Number(productId),
              reason,
              quantity: Math.abs(Number(quantityStr)),
              adjusted_at: adjustedAt,
              notes: notes.trim(),
            };

      const res = await fetch('/api/stock/adjustments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to record stock adjustment');
      }
      setIsFormOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save adjustment');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteAdjustment(adj: AdjustmentItem) {
    if (
      !window.confirm(
        `Delete ${adj.reason} adjustment (${adj.delta_balang} balang of ${adj.product_name})?`
      )
    ) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/stock/adjustments/${adj.id}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete adjustment');
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete adjustment');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Finished-Goods Stock</h2>
          <p className="text-xs text-stone-500">
            Live cookie jars on hand & manual adjustments for breakage, gifts, or
            samples.
          </p>
        </div>

        <button
          type="button"
          disabled={stock.length === 0}
          onClick={() => openAdjustmentForm()}
          className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-amber-800 disabled:opacity-40"
        >
          + Adjust Stock
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-stone-500">
            On Hand
          </p>
          <p
            className={`mt-1 text-lg font-bold ${
              totals.total_stock_balang < 0 ? 'text-red-700' : 'text-stone-900'
            }`}
          >
            {totals.total_stock_balang} balang
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-stone-500">
            Reserved (Active)
          </p>
          <p className="mt-1 text-lg font-bold text-amber-800">
            {totals.total_reserved_balang} balang
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-stone-500">
            Stock Retail Value
          </p>
          <p className="mt-1 text-lg font-bold text-stone-900">
            {formatRM(totals.total_retail_value_sen)}
          </p>
        </div>
      </div>

      {totals.negative_stock_products > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <strong>{totals.negative_stock_products} product(s)</strong> currently have
          negative finished-goods stock from completed orders. Record an{' '}
          <em>uli doh</em> batch in the <strong>Production</strong> tab to replenish.
        </div>
      )}

      {/* Adjustment Form */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-stone-900">
              Record Stock Adjustment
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
                onChange={(e) => setProductId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm"
              >
                {stock.map((item) => (
                  <option key={item.product_id} value={item.product_id}>
                    {item.product_name} (Stock: {item.stock_balang} balang)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Reason
              </label>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                {(
                  [
                    { key: 'breakage', label: 'Breakage (-)' },
                    { key: 'gift', label: 'Gift (-)' },
                    { key: 'sample', label: 'Sample (-)' },
                    { key: 'correction', label: 'Correction (+/-)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setReason(opt.key)}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-semibold ${
                      reason === opt.key
                        ? 'border-amber-700 bg-amber-50 text-amber-900'
                        : 'border-stone-300 bg-white text-stone-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700">
                {reason === 'correction'
                  ? 'Delta Balang (e.g. +2 or -2)'
                  : 'Balang Removed'}
              </label>
              <input
                type="number"
                inputMode="numeric"
                step="1"
                min={reason === 'correction' ? undefined : '1'}
                required
                value={quantityStr}
                onChange={(e) => setQuantityStr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Date
              </label>
              <input
                type="date"
                required
                value={adjustedAt}
                onChange={(e) => setAdjustedAt(e.target.value)}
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
              placeholder="e.g. Bazaar tasting jar / Cracked lid"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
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
              {saving ? 'Saving...' : 'Save Adjustment'}
            </button>
          </div>
        </form>
      )}

      {/* Per-Product Stock Breakdown */}
      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Loading stock levels...
        </div>
      ) : stock.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-xs text-stone-500">
          Add cookie products first to track finished-goods stock.
        </div>
      ) : (
        <div className="space-y-2.5">
          {stock.map((item) => (
            <article
              key={item.product_id}
              className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-stone-900">
                    {item.product_name}
                  </h3>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Produced: +{item.produced_balang} · Sold (Selesai): -
                    {item.sold_selesai_balang} · Adjustments:{' '}
                    {item.adjusted_balang >= 0
                      ? `+${item.adjusted_balang}`
                      : item.adjusted_balang}
                  </p>
                </div>

                <div className="text-right">
                  <span
                    className={`inline-block rounded-xl px-3 py-1 text-sm font-bold ${
                      item.stock_balang < 0
                        ? 'bg-red-100 text-red-800'
                        : item.stock_balang === 0
                          ? 'bg-stone-100 text-stone-600'
                          : 'bg-emerald-100 text-emerald-900'
                    }`}
                  >
                    {item.stock_balang} balang
                  </span>
                  <p className="mt-1 text-[11px] text-stone-500">
                    After active orders: {item.available_after_active_balang} balang
                  </p>
                </div>
              </div>

              <div className="mt-2.5 flex justify-end">
                <button
                  type="button"
                  onClick={() => openAdjustmentForm(item.product_id)}
                  className="rounded-lg border border-stone-300 px-3 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Adjust (Breakage / Gift / Sample)
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Adjustments History */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <h3 className="text-sm font-bold text-stone-900">Recent Adjustments</h3>
        {adjustments.length === 0 ? (
          <p className="mt-2 text-xs text-stone-500">
            No manual stock adjustments recorded yet.
          </p>
        ) : (
          <div className="mt-2 divide-y divide-stone-100">
            {adjustments.map((adj) => {
              const badge = reasonBadge(adj.reason);
              return (
                <div
                  key={adj.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-stone-900">
                        {adj.product_name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <span
                        className={`font-bold ${
                          adj.delta_balang < 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {adj.delta_balang > 0
                          ? `+${adj.delta_balang}`
                          : adj.delta_balang}{' '}
                        balang
                      </span>
                    </div>
                    <p className="mt-0.5 text-stone-500">
                      {adj.adjusted_at}
                      {adj.notes ? ` · ${adj.notes}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDeleteAdjustment(adj)}
                    className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                  >
                    Undo
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
