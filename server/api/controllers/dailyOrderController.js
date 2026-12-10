const pool = require('../config/db');
const { resolveEntryDateOnly } = require('../utils/entryDate');

const isAdmin = (req) => req.user.role === 'admin';

let schemaReady = false;
let schemaPromise = null;
async function ensureDailyOrdersSchema(dbClient = pool) {
  if (schemaReady) return;
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    try {
      await dbClient.query(`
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
        )
      `);
      await dbClient.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone2 VARCHAR(100)`);
      await dbClient.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone3 VARCHAR(100)`);
      await dbClient.query(`CREATE INDEX IF NOT EXISTS idx_daily_orders_date_mod ON daily_orders (order_date DESC, module_type)`);
      schemaReady = true;
    } catch (err) {
      if (err && (err.code === '23505' || err.code === '42P07')) {
        schemaReady = true;
        return;
      }
      schemaPromise = null;
      throw err;
    }
  })();
  return schemaPromise;
}

// Get daily orders (optionally filtered by counter type, date range, or status)
exports.getDailyOrders = async (req, res) => {
  try {
    await ensureDailyOrdersSchema();
    const { type, date, from, to, status } = req.query;

    const conditions = [];
    const params = [];

    if (isAdmin(req)) {
      if (type && type !== 'All') {
        params.push(type);
        conditions.push(`o.module_type = $${params.length}`);
      } else {
        conditions.push(`COALESCE(o.module_type, 'Wholesale') NOT IN ('Retail 2', 'Retail 3')`);
      }
    } else {
      params.push(req.user.module_type || 'Retail 1');
      conditions.push(`o.module_type = $${params.length}`);
    }

    if (date) {
      const d = resolveEntryDateOnly(date);
      if (d) {
        params.push(d);
        conditions.push(`o.order_date = $${params.length}`);
      }
    } else if (from && to) {
      const fDate = resolveEntryDateOnly(from);
      const tDate = resolveEntryDateOnly(to);
      if (fDate && tDate) {
        params.push(fDate, tDate);
        conditions.push(`o.order_date BETWEEN $${params.length - 1} AND $${params.length}`);
      }
    }

    if (status && ['Pending', 'Delivered'].includes(status)) {
      params.push(status);
      conditions.push(`o.status = $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const query = `
      SELECT
        o.*,
        TO_CHAR(o.order_date, 'YYYY-MM-DD') AS order_date,
        COALESCE(NULLIF(o.customer_phone, ''), c.phone, '') AS display_phone,
        c.phone2 AS customer_phone2,
        c.phone3 AS customer_phone3,
        COALESCE(NULLIF(o.customer_address, ''), c.address, '') AS display_address,
        c.balance AS customer_balance,
        u.name AS created_by_name
      FROM daily_orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      LEFT JOIN users u ON o.user_id = u.id
      ${whereSql}
      ORDER BY
        CASE WHEN o.status = 'Pending' THEN 0 ELSE 1 END ASC,
        o.order_date DESC,
        o.id DESC
    `;

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('Get Daily Orders Error:', err);
    res.status(500).json({ error: err.message });
  }
};

// Create a new daily order
exports.createDailyOrder = async (req, res) => {
  try {
    await ensureDailyOrdersSchema();
    const {
      customer_id,
      customer_name,
      customer_phone,
      customer_address,
      order_date,
      product_details,
      quantity,
      vehicle_number,
      notes,
      status,
      module_type
    } = req.body;

    let resolvedCustomerId = customer_id ? parseInt(customer_id, 10) : null;
    if (isNaN(resolvedCustomerId)) resolvedCustomerId = null;

    let finalName = (customer_name || '').trim();
    let finalPhone = (customer_phone || '').trim();
    let finalAddress = (customer_address || '').trim();
    let finalModule = isAdmin(req) ? (module_type && module_type !== 'All' ? module_type : 'Wholesale') : (req.user.module_type || 'Retail 1');

    if (resolvedCustomerId) {
      const custRes = await pool.query(
        'SELECT id, name, phone, address, module_type FROM customers WHERE id = $1',
        [resolvedCustomerId]
      );
      if (custRes.rows.length > 0) {
        const cust = custRes.rows[0];
        if (!isAdmin(req) && (cust.module_type || 'Wholesale') !== (req.user.module_type || 'Retail 1')) {
          return res.status(403).json({ error: 'Unauthorized customer counter access' });
        }
        if (!finalName) finalName = cust.name;
        if (!finalPhone) finalPhone = cust.phone || '';
        if (!finalAddress) finalAddress = cust.address || '';
        if (cust.module_type) finalModule = cust.module_type;
      } else {
        resolvedCustomerId = null;
      }
    }

    if (!finalName) {
      return res.status(400).json({ error: 'Customer name zaroori hai.' });
    }

    const resolvedDate = resolveEntryDateOnly(order_date) || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
    const normalizedStatus = status === 'Delivered' ? 'Delivered' : 'Pending';
    const deliveredAt = normalizedStatus === 'Delivered' ? new Date() : null;
    const parsedQty = parseFloat(quantity);
    const finalQty = isNaN(parsedQty) ? 0 : parsedQty;

    const insertRes = await pool.query(
      `INSERT INTO daily_orders (
        customer_id, customer_name, customer_phone, customer_address,
        order_date, product_details, quantity, vehicle_number, notes,
        status, delivered_at, module_type, user_id
      ) VALUES (
        $1, $2, $3, $4,
        $5::date, $6, $7, $8, $9,
        $10, $11::timestamp, $12, $13
      ) RETURNING *, TO_CHAR(order_date, 'YYYY-MM-DD') AS order_date`,
      [
        resolvedCustomerId,
        finalName,
        finalPhone,
        finalAddress,
        resolvedDate,
        (product_details || '').trim(),
        finalQty,
        (vehicle_number || '').trim(),
        (notes || '').trim(),
        normalizedStatus,
        deliveredAt,
        finalModule,
        req.user.id
      ]
    );

    res.json(insertRes.rows[0]);
  } catch (err) {
    console.error('Create Daily Order Error:', err);
    res.status(500).json({ error: err.message });
  }
};

// Update an existing daily order
exports.updateDailyOrder = async (req, res) => {
  try {
    await ensureDailyOrdersSchema();
    const orderId = parseInt(req.params.id, 10);
    if (isNaN(orderId)) return res.status(400).json({ error: 'Invalid order ID' });

    const existingRes = await pool.query('SELECT * FROM daily_orders WHERE id = $1', [orderId]);
    if (existingRes.rows.length === 0) return res.status(404).json({ error: 'Order not found' });
    const existing = existingRes.rows[0];

    if (!isAdmin(req) && (existing.module_type || 'Wholesale') !== (req.user.module_type || 'Retail 1')) {
      return res.status(403).json({ error: 'Unauthorized access' });
    }

    const {
      customer_id,
      customer_name,
      customer_phone,
      customer_address,
      order_date,
      product_details,
      quantity,
      vehicle_number,
      notes,
      status
    } = req.body;

    let resolvedCustomerId = customer_id !== undefined ? (customer_id ? parseInt(customer_id, 10) : null) : existing.customer_id;
    if (isNaN(resolvedCustomerId)) resolvedCustomerId = null;

    const finalName = customer_name !== undefined ? (customer_name || '').trim() : existing.customer_name;
    if (!finalName) return res.status(400).json({ error: 'Customer name zaroori hai.' });

    const finalPhone = customer_phone !== undefined ? (customer_phone || '').trim() : existing.customer_phone;
    const finalAddress = customer_address !== undefined ? (customer_address || '').trim() : existing.customer_address;
    const resolvedDate = order_date ? resolveEntryDateOnly(order_date) : null;
    const normalizedStatus = status === 'Delivered' ? 'Delivered' : status === 'Pending' ? 'Pending' : existing.status;
    const deliveredAt = normalizedStatus === 'Delivered' ? (existing.delivered_at || new Date()) : null;
    const parsedQty = quantity !== undefined ? parseFloat(quantity) : parseFloat(existing.quantity || 0);
    const finalQty = isNaN(parsedQty) ? 0 : parsedQty;

    const updateRes = await pool.query(
      `UPDATE daily_orders SET
        customer_id = $1,
        customer_name = $2,
        customer_phone = $3,
        customer_address = $4,
        order_date = COALESCE($5::date, order_date),
        product_details = $6,
        quantity = $7,
        vehicle_number = $8,
        notes = $9,
        status = $10,
        delivered_at = $11::timestamp,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $12
      RETURNING *, TO_CHAR(order_date, 'YYYY-MM-DD') AS order_date`,
      [
        resolvedCustomerId,
        finalName,
        finalPhone,
        finalAddress,
        resolvedDate,
        product_details !== undefined ? (product_details || '').trim() : existing.product_details,
        finalQty,
        vehicle_number !== undefined ? (vehicle_number || '').trim() : existing.vehicle_number,
        notes !== undefined ? (notes || '').trim() : existing.notes,
        normalizedStatus,
        deliveredAt,
        orderId
      ]
    );

    res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Update Daily Order Error:', err);
    res.status(500).json({ error: err.message });
  }
};

// Fast toggle / set status (Pending <-> Delivered)
exports.updateDailyOrderStatus = async (req, res) => {
  try {
    await ensureDailyOrdersSchema();
    const orderId = parseInt(req.params.id, 10);
    if (isNaN(orderId)) return res.status(400).json({ error: 'Invalid order ID' });

    const existingRes = await pool.query('SELECT * FROM daily_orders WHERE id = $1', [orderId]);
    if (existingRes.rows.length === 0) return res.status(404).json({ error: 'Order not found' });
    const existing = existingRes.rows[0];

    if (!isAdmin(req) && (existing.module_type || 'Wholesale') !== (req.user.module_type || 'Retail 1')) {
      return res.status(403).json({ error: 'Unauthorized access' });
    }

    const nextStatus = req.body.status === 'Delivered' || req.body.status === 'Pending'
      ? req.body.status
      : (existing.status === 'Delivered' ? 'Pending' : 'Delivered');
    const deliveredAt = nextStatus === 'Delivered' ? new Date() : null;

    const updateRes = await pool.query(
      `UPDATE daily_orders SET
        status = $1,
        delivered_at = $2::timestamp,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $3
      RETURNING *, TO_CHAR(order_date, 'YYYY-MM-DD') AS order_date`,
      [nextStatus, deliveredAt, orderId]
    );

    res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Toggle Daily Order Status Error:', err);
    res.status(500).json({ error: err.message });
  }
};

// Delete daily order
exports.deleteDailyOrder = async (req, res) => {
  try {
    await ensureDailyOrdersSchema();
    const orderId = parseInt(req.params.id, 10);
    if (isNaN(orderId)) return res.status(400).json({ error: 'Invalid order ID' });

    const existingRes = await pool.query('SELECT module_type FROM daily_orders WHERE id = $1', [orderId]);
    if (existingRes.rows.length === 0) return res.status(404).json({ error: 'Order not found' });

    if (!isAdmin(req) && (existingRes.rows[0].module_type || 'Wholesale') !== (req.user.module_type || 'Retail 1')) {
      return res.status(403).json({ error: 'Unauthorized access' });
    }

    await pool.query('DELETE FROM daily_orders WHERE id = $1', [orderId]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete Daily Order Error:', err);
    res.status(500).json({ error: err.message });
  }
};
