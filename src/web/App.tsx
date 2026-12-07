import { useEffect, useState } from 'react';

interface MeResponse {
  email: string;
  mode: 'access' | 'dev';
}

export function App() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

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
        setError(err instanceof Error ? err.message : 'Unable to verify session');
      });
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">
      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
          Hidayah Cookies
        </p>
        <h1 className="mt-1 text-2xl font-bold text-stone-900">
          Business Tracker
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Orders, dough batches (<em>uli doh</em>), finished-goods stock, monthly
          expenses, and profit tracking.
        </p>

        <div className="mt-5 rounded-xl border border-stone-100 bg-stone-50 px-4 py-3 text-sm">
          {error ? (
            <p className="font-medium text-red-700">{error}</p>
          ) : me ? (
            <p className="text-stone-700">
              Signed in as <span className="font-semibold text-stone-900">{me.email}</span>{' '}
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                {me.mode === 'access' ? 'Cloudflare Access' : 'Local Dev'}
              </span>
            </p>
          ) : (
            <p className="text-stone-500">Checking owner session...</p>
          )}
        </div>
      </section>
    </main>
  );
}
