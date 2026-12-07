import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { formatRM, senToInputRM } from '../lib/money';
import { toWhatsAppUrl } from '../lib/whatsapp';
import type { ProductItem } from './ProductsPage';

export type OrderStatus =
  | 'Baru'
  | 'Dalam proses'
  | 'Siap'
  | 'Selesai'
  | 'Dibatalkan';
export type PaymentStatus = 'unpaid' | 'deposit' | 'paid';
export type FulfillmentType = 'pickup' | 'delivery';

const ALL_STATUSES: OrderStatus[] = [
  'Baru',
  'Dalam proses',
  'Siap',
  'Selesai',
  'Dibatalkan',
];

type StatusFilter = 'all' | 'active' | OrderStatus;
type PaymentFilter = 'all' | 'unsettled' | PaymentStatus;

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

function statusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case 'Baru':
      return 'bg-sky-100 text-sky-800';
    case 'Dalam proses':
      return 'bg-amber-100 text-amber-900';
    case 'Siap':
      return 'bg-purple-100 text-purple-800';
    case 'Selesai':
      return 'bg-emerald-100 text-emerald-800';
    case 'Dibatalkan':
      return 'bg-stone-200 text-stone-600 line-through';
  }
}

function paymentBadge(status: PaymentStatus): { label: string; cls: string } {
  switch (status) {
    case 'unpaid':
      return { label: 'Unpaid', cls: 'bg-red-100 text-red-800' };
    case 'deposit':
      return { label: 'Deposit', cls: 'bg-amber-100 text-amber-900' };
    case 'paid':
      return { label: 'Fully Paid', cls: 'bg-emerald-100 text-emerald-800' };
  }
}

function nextWorkflowStatus(status: OrderStatus): {
  next: OrderStatus;
  label: string;
} | null {
  switch (status) {
    case 'Baru':
      return { next: 'Dalam proses', label: 'Start → Dalam proses' };
    case 'Dalam proses':
      return { next: 'Siap', label: 'Ready → Siap' };
    case 'Siap':
      return { next: 'Selesai', label: 'Complete → Selesai' };
    default:
      return null;
  }
}

export function OrdersPage() {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [searchText, setSearchText] = useState('');
  const [monthFilter, setMonthFilter] = useState('');

  // Inline payment editor state
  const [paymentEditorOrderId, setPaymentEditorOrderId] = useState<number | null>(
    null
  );
  const [paymentDraftRm, setPaymentDraftRm] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  // Order creation / editing form state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderDate, setOrderDate] = useState(todayLocalISO());
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('pickup');
  const [deliveryChargeRm, setDeliveryChargeRm] = useState('0.00');
  const [deliveryCostRm, setDeliveryCostRm] = useState('0.00');
  const [initialPaymentChoice, setInitialPaymentChoice] =
    useState<PaymentStatus>('unpaid');
  const [initialDepositRm, setInitialDepositRm] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (monthFilter) params.set('month', monthFilter);
      const queryStr = params.toString();
      const ordersUrl = queryStr ? `/api/orders?${queryStr}` : '/api/orders';

      const [ordersRes, productsRes] = await Promise.all([
        fetch(ordersUrl),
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
  }, [monthFilter]);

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

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: orders.length,
      active: 0,
      Baru: 0,
      'Dalam proses': 0,
      Siap: 0,
      Selesai: 0,
      Dibatalkan: 0,
    };
    for (const o of orders) {
      counts[o.status] = (counts[o.status] ?? 0) + 1;
      if (o.status === 'Baru' || o.status === 'Dalam proses' || o.status === 'Siap') {
        counts.active += 1;
      }
    }
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter === 'active') {
        if (
          order.status !== 'Baru' &&
          order.status !== 'Dalam proses' &&
          order.status !== 'Siap'
        ) {
          return false;
        }
      } else if (statusFilter !== 'all' && order.status !== statusFilter) {
        return false;
      }

      if (paymentFilter === 'unsettled') {
        if (
          order.status === 'Dibatalkan' ||
          (order.payment_status !== 'unpaid' && order.payment_status !== 'deposit')
        ) {
          return false;
        }
      } else if (
        paymentFilter !== 'all' &&
        order.payment_status !== paymentFilter
      ) {
        return false;
      }

      if (q) {
        const hay = `${order.customer_name} ${order.customer_phone} ${order.notes} #${order.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, statusFilter, paymentFilter, searchText]);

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
    setInitialPaymentChoice(walkIn ? 'paid' : 'unpaid');
    setInitialDepositRm('');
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
      const basePayload: Record<string, unknown> = {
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

      if (!editingOrderId) {
        basePayload.payment_status = initialPaymentChoice;
        if (initialPaymentChoice === 'deposit') {
          basePayload.amount_paid_rm = initialDepositRm.trim();
        }
      }

      const url = editingOrderId ? `/api/orders/${editingOrderId}` : '/api/orders';
      const method = editingOrderId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(basePayload),
      });
      const data = (await res.json()) as {
        warnings?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save order');
      }
      if (data.warnings && data.warnings.length > 0) {
        setWarnings(data.warnings);
      }

      closeForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save order');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(orderId: number, status: OrderStatus) {
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as {
        order?: OrderView;
        warnings?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update status');
      }
      if (data.warnings && data.warnings.length > 0) {
        setWarnings(data.warnings);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status');
    }
  }

  async function handleQuickPayment(
    orderId: number,
    payload: { payment_status?: PaymentStatus; amount_paid_rm?: string }
  ) {
    setSavingPayment(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/payment`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update payment');
      }
      setPaymentEditorOrderId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payment');
    } finally {
      setSavingPayment(false);
    }
  }

  const filterOptions: { key: StatusFilter; label: string }[] = [
    { key: 'all', label: `All (${statusCounts.all ?? 0})` },
    { key: 'active', label: `Active (${statusCounts.active ?? 0})` },
    { key: 'Baru', label: `Baru (${statusCounts.Baru ?? 0})` },
    {
      key: 'Dalam proses',
      label: `Dalam proses (${statusCounts['Dalam proses'] ?? 0})`,
    },
    { key: 'Siap', label: `Siap (${statusCounts.Siap ?? 0})` },
    { key: 'Selesai', label: `Selesai (${statusCounts.Selesai ?? 0})` },
    { key: 'Dibatalkan', label: `Dibatalkan (${statusCounts.Dibatalkan ?? 0})` },
  ];

  const paymentOptions: { key: PaymentFilter; label: string }[] = [
    { key: 'all', label: 'All Payments' },
    { key: 'unsettled', label: 'Unsettled Balance' },
    { key: 'unpaid', label: 'Unpaid' },
    { key: 'deposit', label: 'Deposit' },
    { key: 'paid', label: 'Fully Paid' },
  ];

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

      {warnings.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-bold">Stock Warning (Negative Stock Allowed)</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => setWarnings([])}
              className="font-semibold text-amber-800 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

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

      {/* Search, Month, Status & Payment Filters */}
      <div className="space-y-2 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="search"
            placeholder="Search customer, phone, notes..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            className="rounded-xl border border-stone-300 px-3 py-2 text-xs focus:border-amber-600 focus:outline-none sm:col-span-2"
          />
          <div className="flex items-center gap-1.5">
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-2.5 py-2 text-xs focus:border-amber-600 focus:outline-none"
            />
            {monthFilter && (
              <button
                type="button"
                onClick={() => setMonthFilter('')}
                className="rounded-lg px-2 py-1.5 text-xs font-medium text-stone-500 hover:bg-stone-100"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {filterOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setStatusFilter(opt.key)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                statusFilter === opt.key
                  ? 'bg-stone-900 text-white'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {paymentOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setPaymentFilter(opt.key)}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                paymentFilter === opt.key
                  ? 'bg-amber-700 text-white'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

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

            {!editingOrderId && (
              <div>
                <label className="block text-xs font-semibold text-stone-700">
                  Initial Payment
                </label>
                <div className="mt-1 grid grid-cols-3 gap-2">
                  {(['unpaid', 'deposit', 'paid'] as const).map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => setInitialPaymentChoice(choice)}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-semibold capitalize ${
                        initialPaymentChoice === choice
                          ? 'border-amber-700 bg-amber-50 text-amber-900'
                          : 'border-stone-300 bg-white text-stone-600'
                      }`}
                    >
                      {choice === 'paid' ? 'Fully Paid' : choice}
                    </button>
                  ))}
                </div>
                {initialPaymentChoice === 'deposit' && (
                  <div className="mt-2">
                    <label className="block text-xs font-semibold text-stone-700">
                      Deposit Received (RM)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="0.01"
                      required
                      placeholder="e.g. 50.00"
                      value={initialDepositRm}
                      onChange={(e) => setInitialDepositRm(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                )}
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
      ) : filteredOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center">
          <p className="text-sm font-medium text-stone-700">No matching orders</p>
          <p className="mt-1 text-xs text-stone-500">
            {orders.length === 0
              ? 'Record a confirmed WhatsApp order or a walk-in Jualan terus sale.'
              : 'Try clearing your status or payment filters.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const nextStep = nextWorkflowStatus(order.status);
            const pBadge = paymentBadge(order.payment_status);
            const isEditingPayment = paymentEditorOrderId === order.id;

            return (
              <article
                key={order.id}
                className={`rounded-2xl border bg-white p-4 shadow-sm ${
                  order.status === 'Dibatalkan'
                    ? 'border-stone-200 opacity-75'
                    : 'border-stone-200'
                }`}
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
                      {order.customer_phone ? (
                        <>
                          {' · '}
                          {toWhatsAppUrl(order.customer_phone) ? (
                            <a
                              href={toWhatsAppUrl(order.customer_phone)!}
                              target="_blank"
                              rel="noreferrer"
                              className="font-semibold text-emerald-700 underline"
                            >
                              {order.customer_phone}
                            </a>
                          ) : (
                            order.customer_phone
                          )}
                        </>
                      ) : (
                        ''
                      )}
                      {` · ${order.fulfillment_type === 'delivery' ? 'Delivery' : 'Pickup'}`}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-base font-bold text-stone-900">
                      {formatRM(order.total_sen)}
                    </p>
                    <div className="mt-0.5 flex flex-wrap justify-end gap-1">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(
                          order.status
                        )}`}
                      >
                        {order.status}
                      </span>
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${pBadge.cls}`}
                      >
                        {pBadge.label}
                      </span>
                    </div>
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

                {/* Payment summary & quick actions */}
                <div className="mt-2.5 rounded-xl border border-stone-100 bg-stone-50/80 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-stone-700">
                      Received:{' '}
                      <strong className="text-stone-900">
                        {formatRM(order.amount_paid_sen)}
                      </strong>
                      {order.balance_sen > 0 && (
                        <span className="ml-2 text-red-700">
                          · Balance: <strong>{formatRM(order.balance_sen)}</strong>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {order.payment_status !== 'paid' && (
                        <button
                          type="button"
                          disabled={savingPayment}
                          onClick={() =>
                            void handleQuickPayment(order.id, {
                              payment_status: 'paid',
                            })
                          }
                          className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          Mark Paid
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingPayment) {
                            setPaymentEditorOrderId(null);
                          } else {
                            setPaymentEditorOrderId(order.id);
                            setPaymentDraftRm(senToInputRM(order.amount_paid_sen));
                          }
                        }}
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                      >
                        {isEditingPayment ? 'Close' : 'Record Deposit / Edit'}
                      </button>
                    </div>
                  </div>

                  {isEditingPayment && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-stone-200 pt-2">
                      <label className="text-[11px] font-semibold text-stone-600">
                        Total RM Received:
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={paymentDraftRm}
                        onChange={(e) => setPaymentDraftRm(e.target.value)}
                        className="w-28 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingPayment}
                        onClick={() =>
                          void handleQuickPayment(order.id, {
                            amount_paid_rm: paymentDraftRm,
                          })
                        }
                        className="rounded-lg bg-amber-700 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800"
                      >
                        Save Amount
                      </button>
                      {order.amount_paid_sen > 0 && (
                        <button
                          type="button"
                          disabled={savingPayment}
                          onClick={() =>
                            void handleQuickPayment(order.id, {
                              payment_status: 'unpaid',
                            })
                          }
                          className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                        >
                          Reset Unpaid
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {order.notes && (
                  <p className="mt-2 text-xs text-stone-600">
                    <span className="font-semibold">Note:</span> {order.notes}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {nextStep && (
                      <button
                        type="button"
                        onClick={() => void handleStatusChange(order.id, nextStep.next)}
                        className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-800"
                      >
                        {nextStep.label}
                      </button>
                    )}

                    <select
                      aria-label="Change order status"
                      value={order.status}
                      onChange={(e) =>
                        void handleStatusChange(order.id, e.target.value as OrderStatus)
                      }
                      className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs font-medium text-stone-700"
                    >
                      {ALL_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          Status: {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => openEditOrder(order)}
                    className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    Edit
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
