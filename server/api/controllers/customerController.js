const pool = require('../config/db');
const { resolveEntryTimestamp } = require('../utils/entryDate');

const isAdmin = (req) => req.user.role === 'admin';

// Ensure optional CNIC & extra phone columns exist on customers table automatically
let customerColsReady = false;
const ensureCustomerExtraColumns = async () => {
  if (customerColsReady) return;
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS cnic VARCHAR(50)`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone2 VARCHAR(100)`);
  await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone3 VARCHAR(100)`);
  customerColsReady = true;
};

// Get all customers (with isolation & high-speed aggregated join)
exports.getCustomers = async (req, res) => {
  try {
    await ensureCustomerExtraColumns();
    const { type } = req.query;
    let query = `
      SELECT c.*,
        s_agg.last_transaction_date,
        s_agg.last_payment_date,
        CASE 
          WHEN c.balance > 0 AND (
            s_agg.last_payment_date <= NOW() - INTERVAL '10 days'
            OR (
              s_agg.last_payment_date IS NULL 
              AND (
                c.created_at <= NOW() - INTERVAL '10 days'
                OR s_agg.first_transaction_date <= NOW() - INTERVAL '10 days'
                OR c.created_at IS NULL
              )
            )
          ) THEN true
          ELSE false
        END as is_payment_overdue
      FROM customers c
      LEFT JOIN (
        SELECT 
          customer_id,
          MAX(created_at) as last_transaction_date,
          MAX(CASE WHEN paid_amount > 0 THEN created_at END) as last_payment_date,
          MIN(created_at) as first_transaction_date
        FROM sales
        WHERE customer_id IS NOT NULL
        GROUP BY customer_id
      ) s_agg ON s_agg.customer_id = c.id
    `;
    let params = [];

    if (isAdmin(req)) {
      if (type) {
        query += ' WHERE c.module_type = $1';
        params.push(type);
      }
    } else {
      query += ' WHERE c.module_type = $1';
      params.push(req.user.module_type || 'Retail 1');
    }

    query += ' ORDER BY c.name ASC';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { 
    console.error('Customer Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Add a customer
exports.addCustomer = async (req, res) => {
  try {
    await ensureCustomerExtraColumns();
    const { name, phone, phone2, phone3, email, cnic, address, balance, module_type } = req.body;
    const finalModule = isAdmin(req) ? (module_type || 'Wholesale') : (req.user.module_type || 'Retail 1');
    const parsedBalance = parseFloat(balance);
    const finalBalance = isNaN(parsedBalance) ? 0 : parsedBalance;
    const cleanCnic = (cnic || '').trim() || null;
    const cleanPhone2 = (phone2 || '').trim() || null;
    const cleanPhone3 = (phone3 || '').trim() || null;
    const custCreatedAtParam = resolveEntryTimestamp(req.body.date || req.body.created_at);
    
    const result = await pool.query(
      'INSERT INTO customers (name,phone,phone2,phone3,email,cnic,address,balance,opening_balance,user_id,module_type,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP)) RETURNING *',
      [name, phone, cleanPhone2, cleanPhone3, email, cleanCnic, address, finalBalance, finalBalance, req.user.id, finalModule, custCreatedAtParam]
    );
    res.json(result.rows[0]);
  } catch (err) { 
    console.error('Customer Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Update a customer
exports.updateCustomer = async (req, res) => {
  try {
    await ensureCustomerExtraColumns();
    const { name, phone, phone2, phone3, email, cnic, address, balance } = req.body;
    const cleanCnic = (cnic || '').trim() || null;
    const cleanPhone2 = (phone2 || '').trim() || null;
    const cleanPhone3 = (phone3 || '').trim() || null;
    let query;
    let params;
    
    if (isAdmin(req)) {
      const parsedBalance = parseFloat(balance);
      const finalBalance = isNaN(parsedBalance) ? 0 : parsedBalance;
      query = 'UPDATE customers SET name=$1,phone=$2,phone2=$3,phone3=$4,email=$5,cnic=$6,address=$7,balance=$8 WHERE id=$9 AND (module_type=$10 OR $11) RETURNING *';
      params = [name, phone, cleanPhone2, cleanPhone3, email, cleanCnic, address, finalBalance, req.params.id, req.user.module_type || 'Retail 1', true];
    } else {
      query = 'UPDATE customers SET name=$1,phone=$2,phone2=$3,phone3=$4,email=$5,cnic=$6,address=$7 WHERE id=$8 AND (module_type=$9 OR $10) RETURNING *';
      params = [name, phone, cleanPhone2, cleanPhone3, email, cleanCnic, address, req.params.id, req.user.module_type || 'Retail 1', false];
    }

    const result = await pool.query(query, params);
    res.json(result.rows[0]);
  } catch (err) { 
    console.error('Customer Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Delete a customer
exports.deleteCustomer = async (req, res) => {
  try {
    await pool.query('DELETE FROM customers WHERE id=$1 AND (module_type=$2 OR $3)', [req.params.id, req.user.module_type || 'Retail 1', isAdmin(req)]);
    res.json({ message: 'Deleted' });
  } catch (err) { 
    console.error('Customer Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};
