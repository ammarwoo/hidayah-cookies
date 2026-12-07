import { useEffect, useState } from 'react';
import { DashboardPage } from './components/DashboardPage';
import { ExpensesPage } from './components/ExpensesPage';
import { OrdersPage } from './components/OrdersPage';
import { ProductionPage } from './components/ProductionPage';
import { ProductsPage } from './components/ProductsPage';
import { StockPage } from './components/StockPage';

interface MeResponse {
  email: string;
  mode: 'access' | 'dev';
}

type ActiveTab =
  | 'dashboard'
  | 'orders'
  | 'production'
  | 'stock'
  | 'expenses'
  | 'products';

export function App() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  useEffect(() => {
    fetch('/api/me')
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Authentication required (${res.status})`);
        }
        return (await res.json()) as MeResponse;
      })
      .then(setMe)
      .catch((err: unknown) => {
        setAuthError(err instanceof Error ? err.message : 'Unable to verify session');
      });
  }, []);

  if (authError) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">
        <section className="rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
            Hidayah Cookies
          </p>
          <h1 className="mt-1 text-xl font-bold text-stone-900">Sign-In Required</h1>
          <p className="mt-2 text-sm text-red-700">{authError}</p>
        </section>
      </main>
    );
  }

  const tabs: { key: ActiveTab; label: string }[] = [
    { key: 'dashboard', label: 'Dashboard' },
    { key: 'orders', label: 'Orders' },
    { key: 'production', label: 'Production (Uli)' },
    { key: 'stock', label: 'Stock' },
    { key: 'expenses', label: 'Expenses' },
    { key: 'products', label: 'Products & Recipes' },
  ];

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="sticky top-0 z-10 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              Hidayah Cookies
            </p>
            <h1 className="text-base font-bold text-stone-900">Owner Workspace</h1>
          </div>

          {me && (
            <div className="text-right">
              <p className="max-w-[180px] truncate text-xs font-medium text-stone-700">
                {me.email}
              </p>
              <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                {me.mode === 'access' ? 'Cloudflare Access' : 'Local Dev'}
              </span>
            </div>
          )}
        </div>

        <nav className="mx-auto flex max-w-2xl gap-1 overflow-x-auto px-4 pb-2">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`shrink-0 rounded-xl px-4 py-1.5 text-xs font-semibold transition ${
                activeTab === tab.key
                  ? 'bg-amber-700 text-white shadow-sm'
                  : 'text-stone-600 hover:bg-stone-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-5">
        {!me ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
            Checking owner session...
          </div>
        ) : activeTab === 'dashboard' ? (
          <DashboardPage />
        ) : activeTab === 'orders' ? (
          <OrdersPage />
        ) : activeTab === 'production' ? (
          <ProductionPage />
        ) : activeTab === 'stock' ? (
          <StockPage />
        ) : activeTab === 'expenses' ? (
          <ExpensesPage />
        ) : (
          <ProductsPage />
        )}
      </main>
    </div>
  );
}
