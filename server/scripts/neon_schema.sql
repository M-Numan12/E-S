-- ============================================================================
-- Haji Tariq Cement ERP — Complete Neon PostgreSQL Schema (Idempotent)
-- Paste & Run this once inside Neon Console -> SQL Editor
-- ============================================================================

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password TEXT NOT NULL,
  password_vault TEXT,
  role VARCHAR(100) DEFAULT 'user',
  module_type VARCHAR(100),
  permissions JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. User Devices (Device Authorization & Security Tracking)
CREATE TABLE IF NOT EXISTS user_devices (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address VARCHAR(100),
  user_agent TEXT,
  device_name VARCHAR(255),
  is_approved BOOLEAN DEFAULT FALSE,
  device_key_hash TEXT,
  location TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  last_login_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, ip_address, user_agent)
);

-- 3. Password Resets
CREATE TABLE IF NOT EXISTS password_resets (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  code VARCHAR(20) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Bank & Cash Accounts
CREATE TABLE IF NOT EXISTS bank_accounts (
  id SERIAL PRIMARY KEY,
  bank_name VARCHAR(255) NOT NULL,
  account_title VARCHAR(255),
  account_number VARCHAR(100),
  opening_balance NUMERIC(15, 2) DEFAULT 0,
  current_balance NUMERIC(15, 2) DEFAULT 0,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. Products
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  brand VARCHAR(255),
  category VARCHAR(255),
  unit VARCHAR(100),
  price NUMERIC(15, 2) DEFAULT 0,
  cost_price NUMERIC(15, 2) DEFAULT 0,
  stock_quantity NUMERIC(15, 2) DEFAULT 0,
  minimum_stock NUMERIC(15, 2) DEFAULT 0,
  description TEXT,
  image_url TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. Stock Logs
CREATE TABLE IF NOT EXISTS stock (
  id SERIAL PRIMARY KEY,
  product_name VARCHAR(255),
  supplier_name VARCHAR(255),
  quantity_added NUMERIC(15, 2) DEFAULT 0,
  remaining_stock NUMERIC(15, 2) DEFAULT 0,
  purchase_price NUMERIC(15, 2) DEFAULT 0,
  sale_price NUMERIC(15, 2) DEFAULT 0,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 7. Suppliers
CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(100),
  email VARCHAR(255),
  company VARCHAR(255),
  address TEXT,
  balance NUMERIC(15, 2) DEFAULT 0,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 8. Customers
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(100),
  phone2 VARCHAR(100),
  phone3 VARCHAR(100),
  email VARCHAR(255),
  cnic VARCHAR(50),
  address TEXT,
  balance NUMERIC(15, 2) DEFAULT 0,
  opening_balance NUMERIC(15, 2) DEFAULT 0,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 9. Transport Vehicles
CREATE TABLE IF NOT EXISTS vehicles (
  id SERIAL PRIMARY KEY,
  ownership_type VARCHAR(100),
  vehicle_number VARCHAR(100) NOT NULL,
  driver_name VARCHAR(255),
  driver_cnic VARCHAR(100),
  driver_phone VARCHAR(100),
  total_earnings NUMERIC(15, 2) DEFAULT 0,
  is_deleted BOOLEAN DEFAULT FALSE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 10. Purchases
CREATE TABLE IF NOT EXISTS purchases (
  id SERIAL PRIMARY KEY,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  vehicle_number TEXT,
  quantity NUMERIC(15, 2) DEFAULT 0,
  rate NUMERIC(15, 2) DEFAULT 0,
  total_amount NUMERIC(15, 2) DEFAULT 0,
  paid_amount NUMERIC(15, 2) DEFAULT 0,
  adjustment_amount NUMERIC(15, 2) DEFAULT 0,
  balance_amount NUMERIC(15, 2) DEFAULT 0,
  delivery_charges NUMERIC(15, 2) DEFAULT 0,
  fare_payment_type VARCHAR(100) DEFAULT 'Pending',
  payment_type VARCHAR(255) DEFAULT 'Cash',
  gatepass VARCHAR(255),
  purchase_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 11. Sales
CREATE TABLE IF NOT EXISTS sales (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(255),
  customer_phone VARCHAR(100),
  customer_address TEXT,
  total_amount NUMERIC(15, 2) DEFAULT 0,
  discount NUMERIC(15, 2) DEFAULT 0,
  delivery_charges NUMERIC(15, 2) DEFAULT 0,
  delivery_adjustment NUMERIC(15, 2) DEFAULT 0,
  net_amount NUMERIC(15, 2) DEFAULT 0,
  paid_amount NUMERIC(15, 2) DEFAULT 0,
  balance_amount NUMERIC(15, 2) DEFAULT 0,
  payment_type TEXT DEFAULT 'Cash',
  sale_type VARCHAR(100) DEFAULT 'Wholesale',
  status VARCHAR(100) DEFAULT 'Completed',
  vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  vehicle_id2 INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  vehicle_number TEXT,
  vehicle_number2 VARCHAR(255),
  vehicle_ids JSONB,
  vehicle_fares JSONB,
  vehicle_type VARCHAR(100),
  items JSONB,
  labour_group VARCHAR(255),
  steel_labour NUMERIC(15, 2) DEFAULT 0,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 12. Sale Items
CREATE TABLE IF NOT EXISTS sale_items (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(255),
  qty NUMERIC(15, 2) DEFAULT 0,
  rate NUMERIC(15, 2) DEFAULT 0,
  subtotal NUMERIC(15, 2) DEFAULT 0
);

-- 13. Expenses
CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  description TEXT,
  expense_type VARCHAR(100) DEFAULT 'Office',
  category VARCHAR(100),
  amount NUMERIC(15, 2) DEFAULT 0,
  expense_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  notes TEXT,
  payment_type VARCHAR(255) DEFAULT 'Cash',
  vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 14. Other Expenses
CREATE TABLE IF NOT EXISTS other_expenses (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255),
  category VARCHAR(100),
  amount NUMERIC(15, 2) DEFAULT 0,
  date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  notes TEXT,
  payment_method VARCHAR(255) DEFAULT 'Cash',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 15. Rent
CREATE TABLE IF NOT EXISTS rent (
  id SERIAL PRIMARY KEY,
  property_name VARCHAR(255),
  landlord_name VARCHAR(255),
  amount NUMERIC(15, 2) DEFAULT 0,
  rent_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  rent_month VARCHAR(100),
  status VARCHAR(50) DEFAULT 'Paid',
  rent_type VARCHAR(50) DEFAULT 'Paid',
  is_property BOOLEAN DEFAULT FALSE,
  payment_type VARCHAR(255) DEFAULT 'Cash',
  notes TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 16. Investment
CREATE TABLE IF NOT EXISTS investment (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255),
  investor VARCHAR(255),
  category VARCHAR(100),
  amount NUMERIC(15, 2) DEFAULT 0,
  date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  notes TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 17. Salary (Employee Roster)
CREATE TABLE IF NOT EXISTS salary (
  id SERIAL PRIMARY KEY,
  employee_name VARCHAR(255) NOT NULL,
  designation VARCHAR(255),
  cnic VARCHAR(100),
  amount NUMERIC(15, 2) DEFAULT 0,
  advance_salary NUMERIC(15, 2) DEFAULT 0,
  joining_date DATE,
  payment_date DATE,
  month VARCHAR(100),
  status VARCHAR(50) DEFAULT 'Paid',
  notes TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 18. Salary Payments
CREATE TABLE IF NOT EXISTS salary_payments (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER REFERENCES salary(id) ON DELETE SET NULL,
  employee_name VARCHAR(255),
  amount NUMERIC(15, 2) DEFAULT 0,
  payment_type VARCHAR(255) DEFAULT 'Cash',
  transaction_type VARCHAR(100) DEFAULT 'Salary',
  month VARCHAR(100),
  payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  notes TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 19. Salary Deductions
CREATE TABLE IF NOT EXISTS salary_deductions (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER REFERENCES salary(id) ON DELETE CASCADE,
  amount NUMERIC(15, 2) DEFAULT 0,
  target_month VARCHAR(100),
  notes TEXT,
  is_applied BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 20. Staff
CREATE TABLE IF NOT EXISTS staff (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(100),
  address TEXT,
  opening_balance NUMERIC(15, 2) DEFAULT 0,
  current_balance NUMERIC(15, 2) DEFAULT 0,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 21. Staff Ledger
CREATE TABLE IF NOT EXISTS staff_ledger (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  description TEXT,
  debit NUMERIC(15, 2) DEFAULT 0,
  credit NUMERIC(15, 2) DEFAULT 0,
  balance NUMERIC(15, 2) DEFAULT 0,
  payment_method VARCHAR(255) DEFAULT 'Cash',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 22. Labours
CREATE TABLE IF NOT EXISTS labours (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  group_name VARCHAR(255),
  contact VARCHAR(100),
  rate_per_day NUMERIC(15, 2) DEFAULT 0,
  cnic VARCHAR(100),
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 23. Labour Work History
CREATE TABLE IF NOT EXISTS labour_work_history (
  id SERIAL PRIMARY KEY,
  group_name VARCHAR(255),
  bill_id INTEGER,
  description TEXT,
  amount NUMERIC(15, 2) DEFAULT 0,
  status VARCHAR(50) DEFAULT 'Unpaid',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 24. Daily Orders (Customer Daily Order & Delivery Tracking)
CREATE TABLE IF NOT EXISTS daily_orders (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(255) NOT NULL,
  customer_phone VARCHAR(100),
  customer_address TEXT,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  product_details TEXT,
  quantity NUMERIC(15, 2) DEFAULT 0,
  vehicle_number VARCHAR(120),
  notes TEXT,
  status VARCHAR(50) NOT NULL DEFAULT 'Pending',
  delivered_at TIMESTAMP,
  module_type VARCHAR(100) DEFAULT 'Wholesale',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_daily_orders_date_mod ON daily_orders (order_date DESC, module_type);

-- ============================================================================
-- Initial Admin & Counter Accounts (Passwords auto-upgrade to bcrypt on 1st login)
-- ============================================================================
INSERT INTO users (name, email, password, role, module_type, permissions)
VALUES
  ('Haji Tariq Admin', 'hajitariqcement@gmail.com', 'Hajitariqcement@@!!', 'admin', 'admin', '[]'::jsonb),
  ('Wholesale Operator', 'wholesale@hajitariqcement.com', 'Wholesale@123', 'Wholesale', 'Wholesale', '["wholesale","products","stock","billing","customers","suppliers","transport","expenses"]'::jsonb),
  ('Retail 1 Operator', 'retail1@hajitariqcement.com', 'Retail1@123', 'Retail 1', 'Retail 1', '["retail1","products","stock","billing","customers","suppliers","expenses"]'::jsonb)
ON CONFLICT (email) DO NOTHING;

-- Default Cash Accounts per Counter
INSERT INTO bank_accounts (bank_name, account_title, account_number, opening_balance, current_balance, module_type)
SELECT 'Cash Account', 'Main Wholesale Cash', 'CASH-W', 0, 0, 'Wholesale'
WHERE NOT EXISTS (SELECT 1 FROM bank_accounts WHERE account_number = 'CASH-W');

INSERT INTO bank_accounts (bank_name, account_title, account_number, opening_balance, current_balance, module_type)
SELECT 'Cash Account', 'Retail 1 Counter Cash', 'CASH-R1', 0, 0, 'Retail 1'
WHERE NOT EXISTS (SELECT 1 FROM bank_accounts WHERE account_number = 'CASH-R1');
