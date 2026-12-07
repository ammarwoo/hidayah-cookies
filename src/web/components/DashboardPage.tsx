import { useCallback, useEffect, useState } from 'react';
import { formatRM } from '../lib/money';

interface DashboardData {
  month: string;
  sales_sen: number;
  money_received_sen: number;
  unpaid_sen: number;
  all_time_unpaid_sen: number;
  orders_summary: {
    month_total_orders: number;
    month_completed_orders: number;
    active_orders_total: number;
    active_by_status: {
      Baru: number;
      'Dalam proses': number;
      Siap: number;
    };
  };
  profit: {
    money_received_sen: number;
    ingredient_cost_sen: number;
    utilities_cost_sen: number;
    staff_cost_sen: number;
    delivery_cost_sen: number;
    total_expenses_sen: number;
    monthly_profit_sen: number;
  };
  best_sellers: {
    product_id: number;
    product_name: string;
    balang_sold: number;
    revenue_sen: number;
  }[];
  stock: {
    product_id: number;
    product_name: string;
    stock_balang: number;
    price_sen: number;
  }[];
}

function currentMonthMYT(): string {
  const now = new Date();
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

export function DashboardPage() {
  const [month, setMonth] = useState(currentMonthMYT());
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDownloadExcel() {
    setDownloading(true);
    setError(null);
    try {
      const res = await fetch('/api/export/excel');
      if (!res.ok) {
        throw new Error(`Excel export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = /filename="([^"]+)"/.exec(disposition);
      a.download = match ? match[1] : 'hidayah-cookies.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export Excel file');
    } finally {
      setDownloading(false);
    }
  }

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/dashboard?month=${encodeURIComponent(month)}`
      );
      const json = (await res.json()) as DashboardData & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Failed to load dashboard');
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const maxSold =
    data && data.best_sellers.length > 0
      ? Math.max(...data.best_sellers.map((b) => b.balang_sold), 1)
      : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Monthly Dashboard</h2>
          <p className="text-xs text-stone-500">
            Sales, money received, unpaid balances, profit, best sellers & stock.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            aria-label="Select dashboard month"
            value={month}
            onChange={(e) => {
              if (e.target.value) setMonth(e.target.value);
            }}
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-800"
          />
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadExcel()}
            className="rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
          >
            {downloading ? 'Exporting...' : 'Download Excel (.xlsx)'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading || !data ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Loading dashboard...
        </div>
      ) : (
        <>
          {/* Hero Monthly Profit Card */}
          <section
            className={`rounded-2xl border p-5 shadow-sm ${
              data.profit.monthly_profit_sen >= 0
                ? 'border-emerald-200 bg-emerald-50/60'
                : 'border-red-200 bg-red-50/60'
            }`}
          >
            <p className="text-xs font-bold uppercase tracking-wide text-stone-600">
              Monthly Profit ({data.month})
            </p>
            <p
              className={`mt-1 text-3xl font-extrabold ${
                data.profit.monthly_profit_sen >= 0
                  ? 'text-emerald-900'
                  : 'text-red-800'
              }`}
            >
              {formatRM(data.profit.monthly_profit_sen)}
            </p>
            <p className="mt-1 text-xs text-stone-600">
              Money received ({formatRM(data.profit.money_received_sen)}) minus
              total expenses ({formatRM(data.profit.total_expenses_sen)})
            </p>
          </section>

          {/* Sales, Money Received, Unpaid, Active Orders */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase text-stone-500">
                Total Sales
              </p>
              <p className="mt-1 text-base font-bold text-stone-900">
                {formatRM(data.sales_sen)}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                {data.orders_summary.month_total_orders} orders (
                {data.orders_summary.month_completed_orders} Selesai)
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase text-stone-500">
                Money Received
              </p>
              <p className="mt-1 text-base font-bold text-emerald-800">
                {formatRM(data.money_received_sen)}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                Deposits & paid orders
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase text-stone-500">
                Unpaid ({data.month})
              </p>
              <p
                className={`mt-1 text-base font-bold ${
                  data.unpaid_sen > 0 ? 'text-red-700' : 'text-stone-900'
                }`}
              >
                {formatRM(data.unpaid_sen)}
              </p>
              {data.all_time_unpaid_sen !== data.unpaid_sen && (
                <p className="mt-0.5 text-[11px] text-stone-500">
                  All-time unpaid: {formatRM(data.all_time_unpaid_sen)}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase text-stone-500">
                Active Orders Now
              </p>
              <p className="mt-1 text-base font-bold text-amber-800">
                {data.orders_summary.active_orders_total} active
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                {data.orders_summary.active_by_status.Baru} Baru ·{' '}
                {data.orders_summary.active_by_status['Dalam proses']} Proses ·{' '}
                {data.orders_summary.active_by_status.Siap} Siap
              </p>
            </div>
          </div>

          {/* Expenses Breakdown */}
          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-900">
                Monthly Expenses Breakdown ({data.month})
              </h3>
              <strong className="text-sm text-stone-900">
                {formatRM(data.profit.total_expenses_sen)}
              </strong>
            </div>

            <div className="mt-3 divide-y divide-stone-100 text-xs">
              <div className="flex items-center justify-between py-2">
                <span className="text-stone-600">
                  Ingredients (from <em>uli doh</em> batches made this month)
                </span>
                <strong className="text-stone-900">
                  {formatRM(data.profit.ingredient_cost_sen)}
                </strong>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-stone-600">Staff Salaries</span>
                <strong className="text-stone-900">
                  {formatRM(data.profit.staff_cost_sen)}
                </strong>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-stone-600">Utilities</span>
                <strong className="text-stone-900">
                  {formatRM(data.profit.utilities_cost_sen)}
                </strong>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-stone-600">
                  Real Delivery Cost (e.g. Lalamove)
                </span>
                <strong className="text-stone-900">
                  {formatRM(data.profit.delivery_cost_sen)}
                </strong>
              </div>
            </div>
          </section>

          {/* Best Sellers & Live Stock side by side */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-stone-900">
                Best Sellers ({data.month})
              </h3>
              {data.best_sellers.length === 0 ? (
                <p className="mt-3 text-xs text-stone-500">
                  No cookie sales recorded for {data.month}.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {data.best_sellers.map((item, idx) => {
                    const pct = Math.max(
                      8,
                      Math.round((item.balang_sold / maxSold) * 100)
                    );
                    return (
                      <div key={item.product_id} className="text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-stone-800">
                            {idx + 1}. {item.product_name}
                          </span>
                          <span className="text-stone-600">
                            <strong>{item.balang_sold} balang</strong> ·{' '}
                            {formatRM(item.revenue_sen)}
                          </span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-stone-100">
                          <div
                            className="h-full rounded-full bg-amber-600"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-stone-900">
                Finished-Goods Stock
              </h3>
              {data.stock.length === 0 ? (
                <p className="mt-3 text-xs text-stone-500">
                  No active products yet.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-stone-100 text-xs">
                  {data.stock.map((item) => (
                    <div
                      key={item.product_id}
                      className="flex items-center justify-between py-2"
                    >
                      <span className="font-semibold text-stone-800">
                        {item.product_name}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-bold ${
                          item.stock_balang < 0
                            ? 'bg-red-100 text-red-800'
                            : item.stock_balang <= 5
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {item.stock_balang} balang
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
