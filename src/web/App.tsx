import { useEffect, useState } from 'react';
import { BazaarQuickSaleModal } from './components/BazaarQuickSaleModal';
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
  const [isBazaarOpen, setIsBazaarOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [bazaarBanner, setBazaarBanner] = useState<{
    message: string;
    warnings: string[];
  } | null>(null);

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

  const tabs: { key: ActiveTab; label: string; shortLabel: string }[] = [
    { key: 'dashboard', label: 'Dashboard', shortLabel: 'Home' },
    { key: 'orders', label: 'Orders', shortLabel: 'Orders' },
    { key: 'production', label: 'Production (Uli)', shortLabel: 'Uli' },
    { key: 'stock', label: 'Stock', shortLabel: 'Stock' },
    { key: 'expenses', label: 'Expenses', shortLabel: 'Costs' },
    { key: 'products', label: 'Products & Recipes', shortLabel: 'Cookies' },
  ];

  return (
    <div className="min-h-screen bg-stone-50 pb-20 text-stone-900 sm:pb-8">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              Hidayah Cookies
            </p>
            <h1 className="text-base font-bold text-stone-900">Owner Workspace</h1>
          </div>

          <div className="flex items-center gap-2.5">
            {me && (
              <button
                type="button"
                onClick={() => setIsBazaarOpen(true)}
                className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-800 active:bg-emerald-900"
              >
                + Bazaar Sale
              </button>
            )}

            {me && (
              <div className="hidden text-right sm:block">
                <p className="max-w-[160px] truncate text-xs font-medium text-stone-700">
                  {me.email}
                </p>
                <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                  {me.mode === 'access' ? 'Cloudflare Access' : 'Local Dev'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Desktop / Tablet horizontal tabs */}
        <nav className="mx-auto hidden max-w-2xl gap-1 overflow-x-auto px-4 pb-2 sm:flex">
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
        {bazaarBanner && (
          <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold">{bazaarBanner.message}</p>
                {bazaarBanner.warnings.length > 0 && (
                  <ul className="mt-1 list-disc pl-4 text-amber-900">
                    {bazaarBanner.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => setBazaarBanner(null)}
                className="font-semibold text-emerald-800 hover:underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {!me ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
            Checking owner session...
          </div>
        ) : activeTab === 'dashboard' ? (
          <DashboardPage key={`dash-${refreshTick}`} />
        ) : activeTab === 'orders' ? (
          <OrdersPage key={`ord-${refreshTick}`} />
        ) : activeTab === 'production' ? (
          <ProductionPage key={`prod-${refreshTick}`} />
        ) : activeTab === 'stock' ? (
          <StockPage key={`stk-${refreshTick}`} />
        ) : activeTab === 'expenses' ? (
          <ExpensesPage key={`exp-${refreshTick}`} />
        ) : (
          <ProductsPage key={`prd-${refreshTick}`} />
        )}
      </main>

      {/* Thumb-friendly fixed bottom navigation bar on mobile phones */}
      {me && (
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 px-1.5 py-1.5 backdrop-blur sm:hidden"
        >
          <div className="grid grid-cols-6 gap-1">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex flex-col items-center justify-center rounded-xl py-2 text-[11px] font-bold transition ${
                  activeTab === tab.key
                    ? 'bg-amber-700 text-white shadow-sm'
                    : 'text-stone-600 active:bg-stone-100'
                }`}
              >
                {tab.shortLabel}
              </button>
            ))}
          </div>
        </nav>
      )}

      <BazaarQuickSaleModal
        isOpen={isBazaarOpen}
        onClose={() => setIsBazaarOpen(false)}
        onSaleRecorded={(warnings) => {
          setBazaarBanner({
            message:
              'Bazaar walk-in sale recorded under "Jualan terus" (Selesai & Fully Paid).',
            warnings,
          });
          setRefreshTick((t) => t + 1);
        }}
      />
    </div>
  );
}
