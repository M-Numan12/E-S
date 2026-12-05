-- ============================================================================
-- HAJI CEMENT TRADERS ERP — COMPLETE FRESH START RESET (Neon PostgreSQL)
-- Keeps ONLY: users (login accounts) & user_devices (approved devices)
-- Wipes ALL operational data (customers, suppliers, sales, purchases,
-- products, stock, vehicles, expenses, salary, staff, banks, ledgers, etc.)
-- and resets all IDs back to #1.
-- ============================================================================

DO $$
DECLARE
  tbl RECORD;
BEGIN
  FOR tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT IN ('users', 'user_devices')
  LOOP
    EXECUTE format('TRUNCATE TABLE %I.%I RESTART IDENTITY CASCADE;', 'public', tbl.tablename);
  END LOOP;
END $$;

-- Re-create clean Rs. 0 Cash Accounts for Wholesale & Retail 1 counters
INSERT INTO bank_accounts (bank_name, account_title, account_number, opening_balance, current_balance, module_type)
VALUES
  ('Cash Account', 'Main Wholesale Cash', 'CASH-W', 0, 0, 'Wholesale'),
  ('Cash Account', 'Retail 1 Counter Cash', 'CASH-R1', 0, 0, 'Retail 1');
