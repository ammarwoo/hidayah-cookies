-- Hidayah Cookies initial D1 schema
-- All monetary values are stored in integer sen (1 RM = 100 sen)

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price_sen INTEGER NOT NULL CHECK (price_sen >= 0),
  balang_per_uli INTEGER NOT NULL CHECK (balang_per_uli > 0),
  stock_balang INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
  ingredients_text TEXT NOT NULL DEFAULT '',
  cost_per_uli_sen INTEGER NOT NULL DEFAULT 0 CHECK (cost_per_uli_sen >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Baru' CHECK (status IN ('Baru', 'Dalam proses', 'Siap', 'Selesai', 'Dibatalkan')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'deposit', 'paid')),
  amount_paid_sen INTEGER NOT NULL DEFAULT 0 CHECK (amount_paid_sen >= 0),
  fulfillment_type TEXT NOT NULL DEFAULT 'pickup' CHECK (fulfillment_type IN ('pickup', 'delivery')),
  delivery_charge_sen INTEGER NOT NULL DEFAULT 0 CHECK (delivery_charge_sen >= 0),
  delivery_cost_sen INTEGER NOT NULL DEFAULT 0 CHECK (delivery_cost_sen >= 0),
  notes TEXT NOT NULL DEFAULT '',
  order_date TEXT NOT NULL DEFAULT (date('now')),
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  quantity_balang INTEGER NOT NULL CHECK (quantity_balang > 0),
  unit_price_sen INTEGER NOT NULL CHECK (unit_price_sen >= 0)
);

CREATE TABLE IF NOT EXISTS production_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  uli_count INTEGER NOT NULL CHECK (uli_count > 0),
  balang_produced INTEGER NOT NULL CHECK (balang_produced > 0),
  cost_per_uli_sen INTEGER NOT NULL CHECK (cost_per_uli_sen >= 0),
  total_cost_sen INTEGER NOT NULL CHECK (total_cost_sen >= 0),
  notes TEXT NOT NULL DEFAULT '',
  batch_date TEXT NOT NULL DEFAULT (date('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  delta_balang INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('breakage', 'gift', 'sample', 'correction')),
  notes TEXT NOT NULL DEFAULT '',
  adjusted_at TEXT NOT NULL DEFAULT (date('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS monthly_expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month_yyyy_mm TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('staff', 'utilities')),
  label TEXT NOT NULL,
  amount_sen INTEGER NOT NULL CHECK (amount_sen >= 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(order_date);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_production_date ON production_batches(batch_date);
CREATE INDEX IF NOT EXISTS idx_expenses_month ON monthly_expenses(month_yyyy_mm);
