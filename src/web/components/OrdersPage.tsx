import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { formatRM, senToInputRM } from '../lib/money';
import type { ProductItem } from './ProductsPage';

export type OrderStatus =
  | 'Baru'
  | 'Dalam proses'
  | 'Siap'
  | 'Selesai'
  | 'Dibatalkan';
export type PaymentStatus = 'unpaid' | 'deposit' | 'paid';
export type FulfillmentType = 'pickup' | 'delivery';

export interface OrderItemView {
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

export interface OrderView {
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
  items: OrderItemView[];
  items_subtotal_sen: number;
  total_sen: number;
  balance_sen: number;
}

interface LineDraft {
  key: string;
  productId: string;
  quantityBalang: string;
  unitPriceRm: string;
}

function todayLocalISO(): string {
  const now = new Date();
  const offsetMs = 8 * 60 * 60 * 1000;
  return new Date(now.getTime() + offsetMs).toISOString().slice(0, 10);
}

export function OrdersPage() {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderDate, setOrderDate] = useState(todayLocalISO());
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('pickup');
  const [deliveryChargeRm, setDeliveryChargeRm] = useState('0.00');
  const [deliveryCostRm, setDeliveryCostRm] = useState('0.00');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordersRes, productsRes] = await Promise.all([
        fetch('/api/orders'),
        fetch('/api/products'),
      ]);
      const ordersJson = (await ordersRes.json()) as {
        orders?: OrderView[];
        error?: string;
      };
      const productsJson = (await productsRes.json()) as {
        products?: ProductItem[];
        error?: string;
      };
      if (!ordersRes.ok) {
        throw new Error(ordersJson.error || 'Failed to load orders');
      }
      if (!productsRes.ok) {
        throw new Error(productsJson.error || 'Failed to load products');
      }
      setOrders(ordersJson.orders ?? []);
      setProducts(productsJson.products ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load orders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeProducts = useMemo(
    () => products.filter((p) => p.is_active),
    [products]
  );

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  function createDefaultLine(): LineDraft {
    const first = activeProducts[0] ?? products[0];
    return {
      key: `${Date.now()}-${Math.random()}`,
      productId: first ? String(first.id) : '',
      quantityBalang: '1',
      unitPriceRm: first ? senToInputRM(first.price_sen) : '0.00',
    };
  }

  function openNewOrder(walkIn = false) {
    setEditingOrderId(null);
    setCustomerName(walkIn ? 'Jualan terus' : '');
    setCustomerPhone('');
    setOrderDate(todayLocalISO());
    setFulfillmentType('pickup');
    setDeliveryChargeRm('0.00');
    setDeliveryCostRm('0.00');
    setNotes('');
    setLines([createDefaultLine()]);
    setError(null);
    setIsFormOpen(true);
  }

  function openEditOrder(order: OrderView) {
    setEditingOrderId(order.id);
    setCustomerName(order.customer_name);
    setCustomerPhone(order.customer_phone);
    setOrderDate(order.order_date);
    setFulfillmentType(order.fulfillment_type);
    setDeliveryChargeRm(senToInputRM(order.delivery_charge_sen));
    setDeliveryCostRm(senToInputRM(order.delivery_cost_sen));
    setNotes(order.notes);
    setLines(
      order.items.map((item) => ({
        key: `item-${item.id}`,
        productId: String(item.product_id),
        quantityBalang: String(item.quantity_balang),
        unitPriceRm: senToInputRM(item.unit_price_sen),
      }))
    );
    setError(null);
    setIsFormOpen(true);
  }

  function closeForm() {
    setIsFormOpen(false);
    setEditingOrderId(null);
  }

  function handleLineProductChange(index: number, nextProductId: string) {
    const prod = productById.get(Number(nextProductId));
    setLines((prev) =>
      prev.map((line, i) =>
        i === index
          ? {
              ...line,
              productId: nextProductId,
              unitPriceRm: prod ? senToInputRM(prod.price_sen) : line.unitPriceRm,
            }
          : line
      )
    );
  }

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setLines((prev) =>
      prev.map((line, i) => (i === index ? { ...line, ...patch } : line))
    );
  }

  function removeLine(index: number) {
    setLines((prev) => prev.filter((_, i) => i !== index));
  }

  const draftTotals = useMemo(() => {
    let subtotalSen = 0;
    for (const line of lines) {
      const qty = Number(line.quantityBalang);
      const price = Number(line.unitPriceRm);
      if (Number.isFinite(qty) && qty > 0 && Number.isFinite(price) && price >= 0) {
        subtotalSen += Math.round(qty * Math.round(price * 100));
      }
    }
    const delCharge =
      fulfillmentType === 'delivery' && Number.isFinite(Number(deliveryChargeRm))
        ? Math.max(0, Math.round(Number(deliveryChargeRm) * 100))
        : 0;
    return {
      subtotalSen,
      deliveryChargeSen: delCharge,
      totalSen: subtotalSen + delCharge,
    };
  }, [lines, fulfillmentType, deliveryChargeRm]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const payload = {
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        order_date: orderDate,
        fulfillment_type: fulfillmentType,
        delivery_charge_rm:
          fulfillmentType === 'delivery' ? deliveryChargeRm || '0' : '0',
        delivery_cost_rm:
          fulfillmentType === 'delivery' ? deliveryCostRm || '0' : '0',
        notes: notes.trim(),
        items: lines.map((line) => ({
          product_id: Number(line.productId),
          quantity_balang: Number(line.quantityBalang),
          unit_price_rm: line.unitPriceRm,
        })),
      };

      const url = editingOrderId ? `/api/orders/${editingOrderId}` : '/api/orders';
      const method = editingOrderId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save order');
      }

      closeForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save order');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Orders</h2>
          <p className="text-xs text-stone-500">
            Record WhatsApp orders and walk-in <em>Jualan terus</em> sales.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={products.length === 0}
            onClick={() => openNewOrder(true)}
            className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
          >
            + Jualan terus
          </button>
          <button
            type="button"
            disabled={products.length === 0}
            onClick={() => openNewOrder(false)}
            className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-amber-800 disabled:opacity-40"
          >
            + New Order
          </button>
        </div>
      </div>

      {products.length === 0 && !loading && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Add at least one cookie product in the <strong>Products</strong> tab before
          recording orders.
        </div>
      )}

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
              {editingOrderId ? `Edit Order #${editingOrderId}` : 'New Order'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              className="text-xs font-medium text-stone-500 hover:text-stone-800"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-stone-700">
                  Customer Name
                </label>
                <button
                  type="button"
                  onClick={() => setCustomerName('Jualan terus')}
                  className="text-[11px] font-semibold text-amber-700 hover:underline"
                >
                  Use &ldquo;Jualan terus&rdquo;
                </button>
              </div>
              <input
                type="text"
                required
                placeholder="e.g. Kak Aishah or Jualan terus"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-stone-700">
                  WhatsApp / Phone
                </label>
                <input
                  type="tel"
                  placeholder="012-3456789"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700">
                  Order Date
                </label>
                <input
                  type="date"
                  required
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 border-t border-stone-100 pt-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                Cookie Items
              </p>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, createDefaultLine()])}
                className="text-xs font-semibold text-amber-700 hover:underline"
              >
                + Add Item
              </button>
            </div>

            {lines.map((line, index) => {
              const selectedProd = productById.get(Number(line.productId));
              const isOverridden =
                selectedProd !== undefined &&
                Math.round(Number(line.unitPriceRm) * 100) !== selectedProd.price_sen;

              return (
                <div
                  key={line.key}
                  className="rounded-xl border border-stone-200 bg-stone-50 p-3"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <label className="block text-[11px] font-semibold text-stone-600">
                        Product
                      </label>
                      <select
                        value={line.productId}
                        onChange={(e) => handleLineProductChange(index, e.target.value)}
                        className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatRM(p.price_sen)})
                            {!p.is_active ? ' [Archived]' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:col-span-5">
                      <div>
                        <label className="block text-[11px] font-semibold text-stone-600">
                          Balang
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          step="1"
                          required
                          value={line.quantityBalang}
                          onChange={(e) =>
                            updateLine(index, { quantityBalang: e.target.value })
                          }
                          className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-stone-600">
                          Price / Balang (RM)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          required
                          value={line.unitPriceRm}
                          onChange={(e) =>
                            updateLine(index, { unitPriceRm: e.target.value })
                          }
                          className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm"
                        />
                      </div>
                    </div>

                    <div className="flex items-end justify-end sm:col-span-1">
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeLine(index)}
                          className="rounded-lg px-2 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>

                  {isOverridden && selectedProd && (
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-amber-800">
                      <span>
                        Custom order price (catalog stays{' '}
                        {formatRM(selectedProd.price_sen)})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateLine(index, {
                            unitPriceRm: senToInputRM(selectedProd.price_sen),
                          })
                        }
                        className="font-semibold underline"
                      >
                        Reset to default
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="space-y-3 border-t border-stone-100 pt-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Fulfillment
              </label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFulfillmentType('pickup')}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    fulfillmentType === 'pickup'
                      ? 'border-amber-700 bg-amber-50 text-amber-900'
                      : 'border-stone-300 bg-white text-stone-600'
                  }`}
                >
                  Self Pickup
                </button>
                <button
                  type="button"
                  onClick={() => setFulfillmentType('delivery')}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    fulfillmentType === 'delivery'
                      ? 'border-amber-700 bg-amber-50 text-amber-900'
                      : 'border-stone-300 bg-white text-stone-600'
                  }`}
                >
                  Delivery (Lalamove / Courier)
                </button>
              </div>
            </div>

            {fulfillmentType === 'delivery' && (
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700">
                    Charged to Customer (RM)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={deliveryChargeRm}
                    onChange={(e) => setDeliveryChargeRm(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700">
                    Real Cost You Pay (RM)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={deliveryCostRm}
                    onChange={(e) => setDeliveryCostRm(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Notes (optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Pickup Saturday 3pm / Event discount"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <span>Order Total</span>
            <strong className="text-base">{formatRM(draftTotals.totalSen)}</strong>
          </div>

          <div className="flex justify-end gap-2">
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
              {saving ? 'Saving...' : editingOrderId ? 'Save Order' : 'Record Order'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Loading orders...
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center">
          <p className="text-sm font-medium text-stone-700">No orders recorded yet</p>
          <p className="mt-1 text-xs text-stone-500">
            Record a confirmed WhatsApp order or a walk-in <em>Jualan terus</em> sale.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <article
              key={order.id}
              className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-stone-400">
                      #{order.id}
                    </span>
                    <h3 className="text-base font-bold text-stone-900">
                      {order.customer_name}
                    </h3>
                    {order.customer_name === 'Jualan terus' && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        Walk-in
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {order.order_date}
                    {order.customer_phone ? ` · ${order.customer_phone}` : ''}
                    {` · ${order.fulfillment_type === 'delivery' ? 'Delivery' : 'Pickup'}`}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-base font-bold text-stone-900">
                    {formatRM(order.total_sen)}
                  </p>
                  <span className="inline-block rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                    {order.status}
                  </span>
                </div>
              </div>

              <ul className="mt-3 divide-y divide-stone-100 rounded-xl border border-stone-100 bg-stone-50 px-3 py-1.5 text-xs">
                {order.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between py-1.5"
                  >
                    <span className="text-stone-800">
                      <strong>{item.quantity_balang}×</strong> {item.product_name}{' '}
                      <span className="text-stone-500">
                        @ {formatRM(item.unit_price_sen)}
                      </span>
                      {item.default_price_sen !== null &&
                        item.unit_price_sen !== item.default_price_sen && (
                          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Custom price
                          </span>
                        )}
                    </span>
                    <span className="font-semibold text-stone-800">
                      {formatRM(item.line_total_sen)}
                    </span>
                  </li>
                ))}
                {order.fulfillment_type === 'delivery' && (
                  <li className="flex items-center justify-between py-1.5 text-stone-600">
                    <span>
                      Delivery charge{' '}
                      <span className="text-stone-400">
                        (real cost: {formatRM(order.delivery_cost_sen)})
                      </span>
                    </span>
                    <span className="font-semibold">
                      {formatRM(order.delivery_charge_sen)}
                    </span>
                  </li>
                )}
              </ul>

              {order.notes && (
                <p className="mt-2 text-xs text-stone-600">
                  <span className="font-semibold">Note:</span> {order.notes}
                </p>
              )}

              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => openEditOrder(order)}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Edit Order
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
