import { Hono } from 'hono';
import type { Env } from '../env';
import { accessAuth, type AuthVariables } from './auth';
import { dashboardRoutes } from './routes/dashboard';
import { expensesRoutes } from './routes/expenses';
import { exportRoutes } from './routes/export';
import { ordersRoutes } from './routes/orders';
import { paymentsRoutes } from './routes/payments';
import { productionRoutes } from './routes/production';
import { productsRoutes } from './routes/products';
import { stockRoutes } from './routes/stock';

export function createApp(authMiddleware = accessAuth) {
  const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.use('/api/*', authMiddleware);

  app.get('/api/me', (c) =>
    c.json({
      email: c.get('userEmail'),
      mode: c.get('authMode'),
    })
  );

  app.route('/api/dashboard', dashboardRoutes);
  app.route('/api/export', exportRoutes);
  app.route('/api/products', productsRoutes);
  app.route('/api/orders', ordersRoutes);
  app.route('/api/orders', paymentsRoutes);
  app.route('/api/production', productionRoutes);
  app.route('/api/stock', stockRoutes);
  app.route('/api/expenses', expensesRoutes);

  app.all('*', (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.notFound();
  });

  return app;
}

const app = createApp();
export default app;
