import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { formatRM, senToInputRM } from '../lib/money';

export interface ProductItem {
  id: number;
  name: string;
  price_sen: number;
  balang_per_uli: number;
  stock_balang: number;
  is_active: boolean;
  ingredients_text: string;
  ingredients: string[];
  cost_per_uli_sen: number;
  cost_per_balang_sen: number;
}

interface FormState {
  name: string;
  priceRm: string;
  balangPerUli: string;
  ingredientsText: string;
  costPerUliRm: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  priceRm: '',
  balangPerUli: '15',
  ingredientsText: '',
  costPerUliRm: '',
};

export function ProductsPage() {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/products');
      const data = (await res.json()) as { products?: ProductItem[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Failed to load products (${res.status})`);
      }
      setProducts(data.products ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load products');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const visibleProducts = useMemo(
    () => (showArchived ? products : products.filter((p) => p.is_active)),
    [products, showArchived]
  );

  const archivedCount = useMemo(
    () => products.filter((p) => !p.is_active).length,
    [products]
  );

  const livePreview = useMemo(() => {
    const price = Number(form.priceRm);
    const yieldBalang = Number(form.balangPerUli);
    const uliCost = form.costPerUliRm.trim() === '' ? 0 : Number(form.costPerUliRm);
    if (
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isInteger(yieldBalang) ||
      yieldBalang <= 0 ||
      !Number.isFinite(uliCost) ||
      uliCost < 0
    ) {
      return null;
    }
    const costPerBalangSen = Math.round((uliCost * 100) / yieldBalang);
    const marginPerBalangSen = Math.round(price * 100) - costPerBalangSen;
    return { costPerBalangSen, marginPerBalangSen };
  }, [form.priceRm, form.balangPerUli, form.costPerUliRm]);

  function openNewForm() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
    setIsFormOpen(true);
  }

  function openEditForm(product: ProductItem) {
    setEditingId(product.id);
    setForm({
      name: product.name,
      priceRm: senToInputRM(product.price_sen),
      balangPerUli: String(product.balang_per_uli),
      ingredientsText: product.ingredients_text,
      costPerUliRm: senToInputRM(product.cost_per_uli_sen),
    });
    setError(null);
    setIsFormOpen(true);
  }

  function closeForm() {
    setIsFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const payload = {
        name: form.name.trim(),
        price_rm: form.priceRm.trim(),
        balang_per_uli: Number(form.balangPerUli),
        ingredients_text: form.ingredientsText,
        cost_per_uli_rm: form.costPerUliRm.trim() === '' ? '0' : form.costPerUliRm.trim(),
      };

      const url = editingId ? `/api/products/${editingId}` : '/api/products';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { product?: ProductItem; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save product');
      }

      closeForm();
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(product: ProductItem) {
    setError(null);
    try {
      const res = await fetch(`/api/products/${product.id}/active`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !product.is_active }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update product status');
      }
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update product');
    }
  }

  async function handleDelete(product: ProductItem) {
    if (!window.confirm(`Delete "${product.name}" and its recipe?`)) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/products/${product.id}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete product');
      }
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete product');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Products & Recipes</h2>
          <p className="text-xs text-stone-500">
            Fixed price per <em>balang</em>, yield per <em>uli doh</em>, and recipe cost.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              {showArchived ? 'Hide Archived' : `Show Archived (${archivedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={openNewForm}
            className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-amber-800 active:bg-amber-900"
          >
            + Add Cookie
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-stone-900">
              {editingId ? 'Edit Product & Recipe' : 'New Product & Recipe'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              className="text-xs font-medium text-stone-500 hover:text-stone-800"
            >
              Cancel
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700">
              Cookie Name
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Tart Nanas"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Selling Price / Balang (RM)
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                required
                placeholder="28.00"
                value={form.priceRm}
                onChange={(e) => setForm({ ...form, priceRm: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Balang per 1 Uli
              </label>
              <input
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                required
                placeholder="15"
                value={form.balangPerUli}
                onChange={(e) => setForm({ ...form, balangPerUli: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-stone-100 pt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              Recipe (1 Uli Doh)
            </p>

            <div className="mt-2">
              <label className="block text-xs font-semibold text-stone-700">
                Ingredient Names (comma- or line-separated)
              </label>
              <textarea
                rows={2}
                placeholder="e.g. Butter, Wheat flour, Pineapple jam, Egg yolk, Sugar"
                value={form.ingredientsText}
                onChange={(e) => setForm({ ...form, ingredientsText: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div className="mt-3">
              <label className="block text-xs font-semibold text-stone-700">
                Ingredient Cost for 1 Uli (RM)
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="45.00"
                value={form.costPerUliRm}
                onChange={(e) => setForm({ ...form, costPerUliRm: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none"
              />
            </div>
          </div>

          {livePreview && form.priceRm.trim() !== '' && (
            <div className="flex items-center justify-between rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <span>
                Est. ingredient cost:{' '}
                <strong>{formatRM(livePreview.costPerBalangSen)}</strong> / balang
              </span>
              <span>
                Gross margin:{' '}
                <strong>{formatRM(livePreview.marginPerBalangSen)}</strong> / balang
              </span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeForm}
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Product'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Loading products...
        </div>
      ) : visibleProducts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center">
          <p className="text-sm font-medium text-stone-700">No cookie products yet</p>
          <p className="mt-1 text-xs text-stone-500">
            Add your first cookie product with its price, <em>balang</em> per{' '}
            <em>uli</em>, and recipe cost.
          </p>
          {!isFormOpen && (
            <button
              type="button"
              onClick={openNewForm}
              className="mt-4 rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800"
            >
              + Add First Cookie
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleProducts.map((product) => (
            <article
              key={product.id}
              className={`rounded-2xl border bg-white p-4 shadow-sm transition ${
                product.is_active
                  ? 'border-stone-200'
                  : 'border-stone-200 bg-stone-50/70 opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-stone-900">
                      {product.name}
                    </h3>
                    {!product.is_active && (
                      <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                        Archived
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm font-semibold text-amber-800">
                    {formatRM(product.price_sen)}{' '}
                    <span className="text-xs font-normal text-stone-500">
                      / balang · 1 uli = {product.balang_per_uli} balang
                    </span>
                  </p>
                </div>

                <span className="rounded-xl bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-700">
                  Stock: {product.stock_balang} balang
                </span>
              </div>

              <div className="mt-3 rounded-xl border border-stone-100 bg-stone-50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-stone-700">
                    Recipe cost: {formatRM(product.cost_per_uli_sen)} / uli
                  </span>
                  <span className="text-stone-500">
                    ~{formatRM(product.cost_per_balang_sen)} / balang
                  </span>
                </div>

                {product.ingredients.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {product.ingredients.map((ingredient, idx) => (
                      <span
                        key={`${product.id}-ing-${idx}`}
                        className="rounded-lg border border-stone-200 bg-white px-2 py-0.5 text-xs text-stone-700"
                      >
                        {ingredient}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs italic text-stone-400">
                    No ingredients listed
                  </p>
                )}
              </div>

              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => openEditForm(product)}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleActive(product)}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
                >
                  {product.is_active ? 'Archive' : 'Restore'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(product)}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
