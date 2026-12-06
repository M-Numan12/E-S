const pool = require('../config/db');
const { resolveEntryDateOnly, resolveEntryTimestamp } = require('../utils/entryDate');

const isAdmin = (req) => req.user.role === 'admin';

// Get all vehicles
exports.getVehicles = async (req, res) => {
  try {
    const { type, ownership_type } = req.query;
    let query = 'SELECT * FROM vehicles';
    let params = [];
    let conditions = ['(is_deleted IS NOT TRUE)'];

    if (isAdmin(req)) {
      if (type) {
        params.push(type);
        conditions.push(`module_type = $${params.length}`);
      }
    } else {
      params.push(req.user.module_type || 'Retail 1');
      conditions.push(`module_type = $${params.length}`);
    }

    if (ownership_type) {
      params.push(ownership_type);
      conditions.push(`ownership_type = $${params.length}`);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' ORDER BY created_at DESC';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { 
    console.error('Transport Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Add new vehicle
exports.addVehicle = async (req, res) => {
  try {
    const { 
      ownership_type, vehicle_number, driver_name, 
      driver_cnic, driver_phone, module_type 
    } = req.body;
    
    const finalModule = isAdmin(req) ? (module_type || 'Wholesale') : (req.user.module_type || 'Retail 1');

    const result = await pool.query(
      `INSERT INTO vehicles 
      (ownership_type, vehicle_number, driver_name, driver_cnic, driver_phone, total_earnings, user_id, module_type) 
      VALUES ($1, $2, $3, $4, $5, 0, $6, $7) RETURNING *`,
      [ownership_type, vehicle_number, driver_name, driver_cnic, driver_phone, req.user.id, finalModule]
    );
    res.json(result.rows[0]);
  } catch (err) { 
    console.error('Transport Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Update vehicle
exports.updateVehicle = async (req, res) => {
  try {
    const { 
      ownership_type, vehicle_number, driver_name, 
      driver_cnic, driver_phone 
    } = req.body;

    const result = await pool.query(
      `UPDATE vehicles SET 
        ownership_type=$1, vehicle_number=$2, driver_name=$3, driver_cnic=$4, driver_phone=$5
      WHERE id=$6 AND (module_type=$7 OR $8) RETURNING *`,
      [
        ownership_type, vehicle_number, driver_name, driver_cnic, driver_phone, 
        req.params.id, req.user.module_type || 'Retail 1', isAdmin(req)
      ]
    );
    res.json(result.rows[0]);
  } catch (err) { 
    console.error('Transport Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Get Vehicle Ledger
exports.getVehicleLedger = async (req, res) => {
  try {
    const vId = req.params.id;
    await pool.query(`ALTER TABLE sales ADD COLUMN IF NOT EXISTS vehicle_fares JSONB`);
    
    // 1. Trips from Sales
    const salesTrips = await pool.query(
      `SELECT id, customer_name as party_name, delivery_charges, vehicle_id, vehicle_id2, vehicle_ids, vehicle_fares, created_at as date, 
              CASE WHEN status = 'Returned' THEN 'Inward (Return)' ELSE 'Outward (Sale)' END as trip_type, 
              payment_type
       FROM sales 
       WHERE vehicle_id = $1 OR vehicle_id2 = $1 OR (vehicle_ids IS NOT NULL AND vehicle_ids @> $2::jsonb)`, 
      [vId, JSON.stringify([parseInt(vId)])]
    );

    const formattedSalesTrips = salesTrips.rows.map(row => {
      let amount = parseFloat(row.delivery_charges || 0);
      let usedCustomFare = false;
      if (row.vehicle_fares) {
        try {
          const faresMap = typeof row.vehicle_fares === 'string' ? JSON.parse(row.vehicle_fares) : row.vehicle_fares;
          if (faresMap && faresMap[String(vId)] !== undefined && faresMap[String(vId)] !== '' && !isNaN(parseFloat(faresMap[String(vId)]))) {
            amount = parseFloat(faresMap[String(vId)]);
            usedCustomFare = true;
          }
        } catch (e) {}
      }
      if (!usedCustomFare) {
        if (row.vehicle_ids) {
          let ids = [];
          try {
            ids = typeof row.vehicle_ids === 'string' ? JSON.parse(row.vehicle_ids) : row.vehicle_ids;
          } catch(e){}
          if (Array.isArray(ids) && ids.length > 0) {
            amount = amount / ids.length;
          }
        } else if (row.vehicle_id && row.vehicle_id2) {
          amount = amount / 2.0;
        }
      }
      return {
        id: row.id,
        party_name: row.party_name,
        amount: amount,
        date: row.date,
        trip_type: row.trip_type,
        payment_type: row.payment_type
      };
    });

    // 2. Trips from Purchases
    const purchaseTrips = await pool.query(
      `SELECT p.id, s.name as party_name, p.delivery_charges as amount, p.purchase_date as date, 'Inward (Stock)' as trip_type, p.fare_payment_type as payment_type
       FROM purchases p 
       JOIN suppliers s ON p.supplier_id = s.id
       WHERE p.vehicle_id = $1`, [vId]
    );

    // 3. Payments/Expenses made to Vehicle (exclude pending expenses as they are not paid/deducted yet)
    const payments = await pool.query(
      `SELECT id, description as party_name, amount, expense_date as date, 
              CASE WHEN category = 'Fare Payment' THEN 'Payment' ELSE 'Expense (Deduction)' END as trip_type, 
              payment_type
       FROM expenses WHERE vehicle_id = $1 AND (payment_type IS NULL OR payment_type != 'Pending')`, [vId]
    );

    const combined = [...formattedSalesTrips, ...purchaseTrips.rows, ...payments.rows].sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json(combined);
  } catch (err) { 
    console.error('Transport Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Record payment to vehicle
exports.payVehicle = async (req, res) => {
  try {
    const { vehicle_id, paid_amount, notes, payment_type, module_type, date, expense_date } = req.body;
    const finalModule = isAdmin(req) ? (module_type || 'Wholesale') : (req.user.module_type || 'Retail 1');
    const dOnly = resolveEntryDateOnly(date || expense_date);
    const dTs = resolveEntryTimestamp(date || expense_date);

    // 1. Fetch vehicle info
    const vehicleRes = await pool.query('SELECT * FROM vehicles WHERE id = $1', [vehicle_id]);
    if (vehicleRes.rows.length === 0) {
      return res.status(404).json({ error: 'Vehicle not found' });
    }
    const vehicle = vehicleRes.rows[0];

    // 2. Insert into expenses table
    if (payment_type !== 'Deduction') {
      await pool.query(
        `INSERT INTO expenses (description, amount, expense_type, category, payment_type, notes, user_id, module_type, vehicle_id, expense_date, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::date, CURRENT_DATE), COALESCE($11::timestamp, CURRENT_TIMESTAMP))`,
        [
          `Payment to Vehicle: ${vehicle.vehicle_number} - ${vehicle.driver_name}`,
          paid_amount,
          'Transport',
          'Fare Payment',
          payment_type,
          notes || 'Payment Sent',
          req.user.id,
          finalModule,
          vehicle_id,
          dOnly,
          dTs
        ]
      );
    }

    // 3. Update vehicle total_earnings
    const updateRes = await pool.query(
      `UPDATE vehicles SET total_earnings = total_earnings - $1 WHERE id = $2 RETURNING *`,
      [paid_amount, vehicle_id]
    );

    res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Transport Controller Error:', err);
    res.status(500).json({ error: err.message });
  }
};

// Delete vehicle
exports.deleteVehicle = async (req, res) => {
  try {
    await pool.query('UPDATE vehicles SET is_deleted=TRUE WHERE id=$1 AND (module_type=$2 OR $3)', [req.params.id, req.user.module_type || 'Retail 1', isAdmin(req)]);
    res.json({ message: 'Deleted' });
  } catch (err) { 
    console.error('Transport Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Get Steel Labour Ledger (Sales earnings with steel_labour > 0 and payments/expenses)
exports.getSteelLabourLedger = async (req, res) => {
  try {
    const { moduleType } = req.params;
    const activeModule = isAdmin(req) ? (moduleType || 'Retail 1') : (req.user.module_type || 'Retail 1');

    // 1. Sales where steel_labour > 0
    const salesRes = await pool.query(
      `SELECT id, customer_name as party_name, steel_labour as amount, created_at as date,
              'Steel Labour (Bill #' || id || ')' as trip_type, payment_type
       FROM sales
       WHERE (sale_type = $1 OR ($1 = 'Wholesale' AND sale_type IS NULL))
         AND steel_labour IS NOT NULL AND steel_labour > 0`,
      [activeModule]
    );

    const formattedSales = salesRes.rows.map(row => ({
      id: `sale-${row.id}`,
      party_name: row.party_name || 'Walk-in Customer',
      amount: parseFloat(row.amount || 0),
      date: row.date,
      trip_type: row.trip_type,
      payment_type: row.payment_type,
      is_earning: true
    }));

    // 2. Payments to Steel Labour from expenses
    const paymentsRes = await pool.query(
      `SELECT id, description as party_name, amount, expense_date as date,
              'Steel Labour Payment' as trip_type, payment_type, notes
       FROM expenses
       WHERE (module_type = $1 OR ($1 = 'Wholesale' AND module_type IS NULL))
         AND category = 'Steel Labour'
         AND (payment_type IS NULL OR payment_type != 'Pending')`,
      [activeModule]
    );

    const formattedPayments = paymentsRes.rows.map(row => ({
      id: `exp-${row.id}`,
      party_name: row.notes ? `${row.party_name} (${row.notes})` : row.party_name,
      amount: parseFloat(row.amount || 0),
      date: row.date,
      trip_type: row.trip_type,
      payment_type: row.payment_type,
      is_earning: false
    }));

    const combined = [...formattedSales, ...formattedPayments].sort((a, b) => new Date(b.date) - new Date(a.date));

    // Calculate totals
    const totalEarnings = formattedSales.reduce((sum, r) => sum + r.amount, 0);
    const totalPaid = formattedPayments.reduce((sum, r) => sum + r.amount, 0);
    const balance = totalEarnings - totalPaid;

    res.json({
      records: combined,
      totalEarnings,
      totalPaid,
      balance
    });
  } catch (err) {
    console.error('Steel Labour Ledger Error:', err);
    res.status(500).json({ error: err.message });
  }
};

// Record payment to Steel Labour
exports.paySteelLabour = async (req, res) => {
  try {
    const { paid_amount, notes, payment_type, module_type, date, expense_date } = req.body;
    const finalModule = isAdmin(req) ? (module_type || 'Retail 1') : (req.user.module_type || 'Retail 1');
    const amt = parseFloat(paid_amount);
    if (isNaN(amt) || amt <= 0) {
      return res.status(400).json({ error: 'Valid payment amount is required' });
    }
    const dOnly = resolveEntryDateOnly(date || expense_date);
    const dTs = resolveEntryTimestamp(date || expense_date);

    const insertExp = await pool.query(
      `INSERT INTO expenses (description, amount, expense_type, category, payment_type, notes, user_id, module_type, expense_date, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::date, CURRENT_DATE), COALESCE($10::timestamp, CURRENT_TIMESTAMP)) RETURNING *`,
      [
        `Payment to Steel Labour`,
        amt,
        'Transport',
        'Steel Labour',
        payment_type || 'Cash',
        notes || 'Steel Labour Payment Sent',
        req.user.id,
        finalModule,
        dOnly,
        dTs
      ]
    );

    res.json({ success: true, expense: insertExp.rows[0] });
  } catch (err) {
    console.error('Pay Steel Labour Error:', err);
    res.status(500).json({ error: err.message });
  }
};

// Get Delivery Adjustments (Remaining delivery fare after paying individual transport vehicles)
exports.getDeliveryAdjustments = async (req, res) => {
  try {
    const { moduleType } = req.params;
    const activeModule = isAdmin(req) ? (moduleType || 'Wholesale') : (req.user.module_type || 'Retail 1');

    await pool.query(`ALTER TABLE sales ADD COLUMN IF NOT EXISTS vehicle_fares JSONB`);
    await pool.query(`ALTER TABLE sales ADD COLUMN IF NOT EXISTS delivery_adjustment NUMERIC(15, 2) DEFAULT 0`);

    const [salesRes, vehRes] = await Promise.all([
      pool.query(
        `SELECT id, customer_name, delivery_charges, delivery_adjustment, vehicle_fares, vehicle_number, vehicle_type, created_at
         FROM sales
         WHERE (sale_type = $1 OR ($1 = 'Wholesale' AND sale_type IS NULL))
           AND (
             (delivery_adjustment IS NOT NULL AND delivery_adjustment > 0)
             OR (vehicle_fares IS NOT NULL AND delivery_charges > 0)
           )
         ORDER BY created_at DESC`,
        [activeModule]
      ),
      pool.query(`SELECT id, vehicle_number, driver_name FROM vehicles`)
    ]);

    const vehicleMap = {};
    vehRes.rows.forEach((v) => {
      vehicleMap[String(v.id)] = `${v.vehicle_number}${v.driver_name ? ` (${v.driver_name})` : ''}`;
    });

    const records = [];
    let totalDelivery = 0;
    let totalAssigned = 0;
    let totalAdjustment = 0;

    for (const row of salesRes.rows) {
      const del = parseFloat(row.delivery_charges || 0);
      let faresMap = {};
      if (row.vehicle_fares) {
        try {
          faresMap = typeof row.vehicle_fares === 'string' ? JSON.parse(row.vehicle_fares) : row.vehicle_fares;
        } catch (_) { faresMap = {}; }
      }
      const assigned = Object.values(faresMap || {}).reduce((s, v) => s + (parseFloat(v) || 0), 0);
      const savedAdj = parseFloat(row.delivery_adjustment || 0);
      const adjustment = savedAdj > 0 ? savedAdj : Math.max(0, Math.round((del - assigned) * 100) / 100);

      if (adjustment <= 0.001) continue;

      const breakdown = Object.entries(faresMap || {}).map(([vid, amt]) => ({
        vehicle_id: vid,
        vehicle_label: vehicleMap[String(vid)] || `Vehicle #${vid}`,
        amount: parseFloat(amt) || 0
      }));

      records.push({
        id: row.id,
        date: row.created_at,
        customer_name: row.customer_name || 'Walk-in Customer',
        delivery_charges: del,
        assigned_amount: assigned,
        adjustment_amount: adjustment,
        vehicle_number: row.vehicle_number || '',
        breakdown
      });

      totalDelivery += del;
      totalAssigned += assigned;
      totalAdjustment += adjustment;
    }

    res.json({
      records,
      totalDelivery,
      totalAssigned,
      totalAdjustment
    });
  } catch (err) {
    console.error('Delivery Adjustments Error:', err);
    res.status(500).json({ error: err.message });
  }
};

