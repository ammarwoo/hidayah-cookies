import { useEffect, useMemo, useState } from 'react';
import { formatRM, senToInputRM } from '../lib/money';
import type { ProductItem } from './ProductsPage';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaleRecorded: (warnings: string[]) => void;
}

export function BazaarQuickSaleModal({
  isOpen,
  onClose,
  onSaleRecorded,
}: Props) {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [customPrices, setCustomPrices] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setError(null);
    setQuantities({});
    setCustomPrices({});
    setNotes('');
    fetch('/api/products?active=true')
      .then(async (res) => {
        const data = (await res.json()) as {
          products?: ProductItem[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load products');
        }
        const list = data.products ?? [];
        setProducts(list);
        const defaults: Record<number, string> = {};
        for (const p of list) {
          defaults[p.id] = senToInputRM(p.price_sen);
        }
        setCustomPrices(defaults);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Unable to load products');
      })
      .finally(() => setLoading(false));
  }, [isOpen]);

  const selectedItems = useMemo(() => {
    return products
      .filter((p) => (quantities[p.id] ?? 0) > 0)
      .map((p) => {
        const qty = quantities[p.id] ?? 0;
        const rawPrice = Number(customPrices[p.id] ?? senToInputRM(p.price_sen));
        const unitPriceSen =
          Number.isFinite(rawPrice) && rawPrice >= 0
            ? Math.round(rawPrice * 100)
            : p.price_sen;
        return {
          product: p,
          quantity: qty,
          unitPriceSen,
          unitPriceRm: customPrices[p.id] ?? senToInputRM(p.price_sen),
          lineTotalSen: qty * unitPriceSen,
        };
      });
  }, [products, quantities, customPrices]);

  const grandTotalSen = useMemo(
    () => selectedItems.reduce((sum, it) => sum + it.lineTotalSen, 0),
    [selectedItems]
  );

  const totalBalang = useMemo(
    () => selectedItems.reduce((sum, it) => sum + it.quantity, 0),
    [selectedItems]
  );

  function adjustQty(productId: number, delta: number) {
    setQuantities((prev) => {
      const next = Math.max(0, (prev[productId] ?? 0) + delta);
      return { ...prev, [productId]: next };
    });
  }

  async function handleCompleteSale() {
    if (selectedItems.length === 0) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_walk_in: true,
          status: 'Selesai',
          payment_status: 'paid',
          fulfillment_type: 'pickup',
          notes: notes.trim(),
          items: selectedItems.map((it) => ({
            product_id: it.product.id,
            quantity_balang: it.quantity,
            unit_price_rm: it.unitPriceRm,
          })),
        }),
      });
      const data = (await res.json()) as {
        warnings?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to record bazaar sale');
      }
      onSaleRecorded(data.warnings ?? []);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete sale');
    } finally {
      setSubmitting(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/50 p-0 sm:items-center sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              Jualan Terus · Paid · Selesai
            </p>
            <h2 className="text-lg font-bold text-stone-900">
              Quick Bazaar / Walk-In Sale
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-200"
          >
            Close
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          {loading ? (
            <p className="py-8 text-center text-sm text-stone-500">
              Loading cookies...
            </p>
          ) : products.length === 0 ? (
            <p className="py-8 text-center text-sm text-stone-500">
              Add active cookie products first in Products & Recipes.
            </p>
          ) : (
            products.map((prod) => {
              const qty = quantities[prod.id] ?? 0;
              return (
                <div
                  key={prod.id}
                  className={`rounded-2xl border p-3.5 transition ${
                    qty > 0
                      ? 'border-amber-400 bg-amber-50/50'
                      : 'border-stone-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-stone-900">
                        {prod.name}
                      </p>
                      <p className="text-xs text-stone-500">
                        {formatRM(prod.price_sen)} / balang · Stock:{' '}
                        <strong
                          className={
                            prod.stock_balang <= 0
                              ? 'text-red-700'
                              : 'text-stone-700'
                          }
                        >
                          {prod.stock_balang}
                        </strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Decrease ${prod.name}`}
                        onClick={() => adjustQty(prod.id, -1)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-stone-300 bg-white text-lg font-bold text-stone-800 active:bg-stone-100"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-base font-extrabold text-stone-900">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${prod.name}`}
                        onClick={() => adjustQty(prod.id, 1)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-700 text-lg font-bold text-white shadow-sm active:bg-amber-800"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {qty > 0 && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-amber-200/70 pt-2 text-xs">
                      <label className="text-stone-600">
                        Unit price (RM, editable for discount):
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={customPrices[prod.id] ?? ''}
                        onChange={(e) =>
                          setCustomPrices((prev) => ({
                            ...prev,
                            [prod.id]: e.target.value,
                          }))
                        }
                        className="w-24 rounded-lg border border-stone-300 bg-white px-2 py-1 text-right text-xs font-semibold"
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}

          {products.length > 0 && (
            <input
              type="text"
              placeholder="Optional note (e.g. Shah Alam Bazaar / Promo)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-xs"
            />
          )}
        </div>

        <div className="border-t border-stone-200 bg-stone-50 px-5 py-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-600">
              {totalBalang} balang selected
            </span>
            <span className="text-xl font-extrabold text-stone-900">
              {formatRM(grandTotalSen)}
            </span>
          </div>
          <button
            type="button"
            disabled={selectedItems.length === 0 || submitting}
            onClick={() => void handleCompleteSale()}
            className="w-full rounded-2xl bg-emerald-700 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-40"
          >
            {submitting
              ? 'Recording Sale...'
              : `Complete Sale · ${formatRM(grandTotalSen)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
