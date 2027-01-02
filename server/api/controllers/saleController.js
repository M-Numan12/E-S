const pool = require('../config/db');
const { sendWhatsAppBill, sendWhatsAppMessage, sendWhatsAppDocument, sanitizeWhatsAppPhone, extractWhatsAppPhones, isWhatsAppGatewayConfigured } = require('../utils/whatsapp');
const { generateCustomerLedgerPdfBuffer } = require('../utils/ledgerPdfGenerator');
const { resolveEntryTimestamp, resolveEntryDateOnly } = require('../utils/entryDate');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const querystring = require('querystring');

const isAdmin = (req) => req.user.role === 'admin';

// Get all sales
exports.getSales = async (req, res) => {
  try {
    const { type } = req.query;
    let query = 'SELECT s.*, u.name AS cashier_name FROM sales s LEFT JOIN users u ON s.user_id = u.id';
    let params = [];

    const activeTab = type || (isAdmin(req) ? '' : (req.user.module_type || 'Retail 1'));

    let conditions = [];
    if (activeTab) {
      if (activeTab === 'Wholesale') {
        conditions.push('(s.sale_type = $1 OR s.sale_type IS NULL)');
      } else {
        conditions.push('s.sale_type = $1');
      }
      params.push(activeTab);
    }

    if (!isAdmin(req) && req.query.ignore_date_limit !== 'true') {
      // Limit non-admin users to the last 3 months in default history
      conditions.push("s.created_at >= NOW() - INTERVAL '3 months'");
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    const limit = req.query.limit ? parseInt(req.query.limit) : 5000;
    query += ` ORDER BY s.created_at DESC LIMIT $${params.length + 1}`;
    params.push(limit);
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { 
    console.error('Sale Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

let salesVehicleFaresColReady = false;
const ensureSalesVehicleFaresColumn = async (dbClient = pool) => {
  if (salesVehicleFaresColReady) return;
  await dbClient.query(`ALTER TABLE sales ADD COLUMN IF NOT EXISTS vehicle_fares JSONB`);
  await dbClient.query(`ALTER TABLE sales ADD COLUMN IF NOT EXISTS delivery_adjustment NUMERIC(15, 2) DEFAULT 0`);
  salesVehicleFaresColReady = true;
};

const resolveVehicleFareMap = (vehicleIds, deliveryCharges, rawVehicleFares) => {
  const result = {};
  if (!Array.isArray(vehicleIds) || vehicleIds.length === 0) return result;
  let parsed = null;
  if (rawVehicleFares) {
    try {
      parsed = typeof rawVehicleFares === 'string' ? JSON.parse(rawVehicleFares) : rawVehicleFares;
    } catch (_) { parsed = null; }
  }
  const hasExplicitFares = parsed && typeof parsed === 'object' && vehicleIds.some(
    (id) => parsed[String(id)] !== undefined && parsed[String(id)] !== '' && !isNaN(parseFloat(parsed[String(id)]))
  );
  if (hasExplicitFares) {
    let explicitSum = 0;
    for (const id of vehicleIds) {
      const v = parseFloat(parsed[String(id)]);
      const safeV = (isNaN(v) || v < 0) ? 0 : v;
      result[String(id)] = safeV;
      explicitSum += safeV;
    }
    const maxDelivery = Math.max(0, parseFloat(deliveryCharges) || 0);
    if (explicitSum > maxDelivery + 0.01) {
      throw new Error(`Total per-vehicle fares (Rs. ${explicitSum.toLocaleString()}) cannot exceed Delivery Charges (Rs. ${maxDelivery.toLocaleString()}).`);
    }
    return result;
  }
  const totalFare = parseFloat(deliveryCharges) || 0;
  const equalShare = totalFare / vehicleIds.length;
  for (const id of vehicleIds) {
    result[String(id)] = equalShare;
  }
  return result;
};

// Create a new sale (Bill)
exports.createSale = async (req, res) => {
  const client = await pool.connect();
  try {
    await ensureSalesVehicleFaresColumn(client);
    await client.query('BEGIN');

    const {
      customer_name, customer_phone, total_amount, discount,
      delivery_charges, net_amount, paid_amount, balance_amount,
      payment_type, items, sale_type, vehicle_type, vehicle_id, labour_group,
      steel_labour
    } = req.body;

    const finalModule = sale_type || (req.user.module_type === 'Wholesale & Retail 1' ? 'Wholesale' : (req.user.module_type || 'Wholesale'));

    // 0. Walk-in Customer Credit Restriction Check
    const genericWalkInNames = ['walk-in customer', 'walking customer', 'walk-in', 'walking'];
    const cleanCustomerName = (customer_name || '').trim().toLowerCase();
    const isWalkInName = !customer_name || cleanCustomerName === '' || genericWalkInNames.includes(cleanCustomerName);

    if (isWalkInName && parseFloat(balance_amount || 0) > 0.01) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: "Walking/Walk-in customers cannot have a pending balance (credit). Full payment is required or register the customer."
      });
    }

    // Auto-Create or find Customer
    let finalCustomerId = null;
    if (customer_name && !genericWalkInNames.includes(cleanCustomerName)) {
      let cQuery = 'SELECT id FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM($1))';
      let cParams = [customer_name];
      if (customer_phone) { cQuery += ' AND phone=$2'; cParams.push(customer_phone); }

      let c = await client.query(cQuery, cParams);
      if (c.rows.length > 0) {
        finalCustomerId = c.rows[0].id;
        if (req.body.customer_address) {
          await client.query('UPDATE customers SET address=$1 WHERE id=$2', [req.body.customer_address, finalCustomerId]);
        }
      }
      // Do not auto-create a new customer when billing; keep finalCustomerId as null if not found.
    }

    // 1. Insert into sales table
    let vehicleIds = [];
    if (req.body.vehicle_ids) {
      vehicleIds = Array.isArray(req.body.vehicle_ids) ? req.body.vehicle_ids.map(Number) : [Number(req.body.vehicle_ids)];
    } else if (vehicle_id && vehicle_id !== '') {
      vehicleIds = [Number(vehicle_id)];
    }
    vehicleIds = vehicleIds.filter(id => !isNaN(id) && id > 0);

    let vehicleNumbers = [];
    if (vehicleIds.length > 0) {
      const placeholders = vehicleIds.map((_, i) => `$${i + 1}`).join(', ');
      const vRes = await client.query(`SELECT vehicle_number FROM vehicles WHERE id IN (${placeholders})`, vehicleIds);
      vehicleNumbers = vRes.rows.map(r => r.vehicle_number);
    }

    const vNumber1 = (vehicle_type === 'Supplier' && req.body.vehicle_number) ? req.body.vehicle_number : (vehicleNumbers.join(', ') || null);
    const vId = vehicleIds[0] || null;
    const vId2 = vehicleIds[1] || null;
    const vNumber2 = vehicleNumbers[1] || null;
    const vehicleIdsJSON = vehicleIds.length > 0 ? JSON.stringify(vehicleIds) : null;
    const resolvedVehicleFares = (vehicle_type && vehicleIds.length > 0)
      ? resolveVehicleFareMap(vehicleIds, delivery_charges, req.body.vehicle_fares)
      : null;
    const vehicleFaresJSON = resolvedVehicleFares ? JSON.stringify(resolvedVehicleFares) : null;
    const assignedFareSum = resolvedVehicleFares
      ? Object.values(resolvedVehicleFares).reduce((s, v) => s + (parseFloat(v) || 0), 0)
      : 0;
    const deliveryAdjustment = (vehicle_type && vehicleIds.length > 0)
      ? Math.max(0, Math.round(((parseFloat(delivery_charges) || 0) - assignedFareSum) * 100) / 100)
      : 0;

    const saleCreatedAtParam = resolveEntryTimestamp(req.body.sale_date || req.body.date || req.body.created_at);
    const saleResult = await client.query(
      `INSERT INTO sales 
      (customer_id, customer_name, customer_phone, customer_address, total_amount, discount, delivery_charges, delivery_adjustment, net_amount, paid_amount, balance_amount, payment_type, sale_type, user_id, vehicle_id, vehicle_id2, vehicle_number, vehicle_number2, vehicle_ids, vehicle_fares, items, status, labour_group, vehicle_type, steel_labour, created_at) 
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, COALESCE($26::timestamp, CURRENT_TIMESTAMP)) RETURNING id, created_at`,
      [finalCustomerId, customer_name, customer_phone || '', req.body.customer_address || '', total_amount, discount, delivery_charges, deliveryAdjustment, net_amount, paid_amount, balance_amount, payment_type, finalModule, req.user.id, vId, vId2, vNumber1, vNumber2, vehicleIdsJSON, vehicleFaresJSON, JSON.stringify(items), 'Completed', labour_group || null, vehicle_type || null, parseFloat(steel_labour || 0), saleCreatedAtParam]
    );
    const saleId = saleResult.rows[0].id;
    const saleCreatedAt = saleResult.rows[0].created_at;

    // 2. Inventory Pre-check
    const productIds = [...new Set(items.map(item => item.product_id || item.id))];
    if (productIds.length > 0) {
      const placeholders = productIds.map((_, i) => `$${i + 1}`).join(', ');
      const productsCheck = await client.query(
        `SELECT id, name, stock_quantity FROM products WHERE id IN (${placeholders})`,
        productIds
      );

      const productMap = {};
      productsCheck.rows.forEach(p => { productMap[p.id] = p; });

      for (const item of items) {
        const prodId = item.product_id || item.id;
        const requestedQty = parseFloat(item.qty || 0);
        const pData = productMap[prodId];

        if (pData) {
          const currentInv = parseFloat(pData.stock_quantity || 0);
          if (requestedQty > currentInv) {
            throw new Error(`OUT OF STOCK PREVENTED: Available: ${currentInv}, Requested: ${requestedQty} for "${pData.name}". Transaction blocked.`);
          }
        }
      }
    }

    // 3. Insert items and update stock
    const operations = items.map(async (item) => {
      const prodId = item.product_id || item.id;
      const prodName = item.product_name || item.name;
      const rate = parseFloat(item.rate || item.price) || 0;
      const parsedQty = parseFloat(item.qty) || 0;
      const subtotal = parsedQty * rate;

      await client.query(
        'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1, $2, $3, $4, $5, $6)',
        [saleId, prodId, prodName, parsedQty, rate, subtotal]
      );

      await client.query(
        'UPDATE products SET stock_quantity = stock_quantity - $1 WHERE id = $2',
        [parsedQty, prodId]
      );
    });

    await Promise.all(operations);

    // Update customer balance if credit sale
    const balAmt = parseFloat(balance_amount);
    if (finalCustomerId && !isNaN(balAmt) && balAmt !== 0) {
      await client.query(
        'UPDATE customers SET balance = balance + $1 WHERE id = $2',
        [balAmt, finalCustomerId]
      );
    }

    // Automatic Transport Earnings Update (supports custom per-vehicle fare split)
    if (vehicle_type && vehicleIds.length > 0 && resolvedVehicleFares) {
      for (const id of vehicleIds) {
        const fareForVehicle = parseFloat(resolvedVehicleFares[String(id)]) || 0;
        if (fareForVehicle !== 0) {
          await client.query(
            `UPDATE vehicles SET total_earnings = total_earnings + $1 WHERE id = $2`,
            [fareForVehicle, id]
          );
        }
      }
    }

    // Fetch updated customer balance & all customer phone numbers (phone, phone2, phone3)
    let customerBalance = 0;
    let allCustomerPhones = customer_phone || '';
    if (finalCustomerId) {
      await client.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone2 VARCHAR(100)`);
      await client.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone3 VARCHAR(100)`);
      const custRes = await client.query('SELECT balance, phone, phone2, phone3 FROM customers WHERE id = $1', [finalCustomerId]);
      if (custRes.rows.length > 0) {
        customerBalance = parseFloat(custRes.rows[0].balance || 0);
        const phoneList = [
          customer_phone,
          custRes.rows[0].phone,
          custRes.rows[0].phone2,
          custRes.rows[0].phone3
        ]
          .map(p => (p || '').trim())
          .filter(Boolean);
        allCustomerPhones = [...new Set(phoneList)].join(', ');
      }
    }

    await client.query('COMMIT');

    // WhatsApp notification async (automatically delivers to 1st, 2nd & 3rd saved numbers)
    const fullSale = {
      id: saleId,
      customer_name,
      customer_phone: allCustomerPhones,
      payment_type,
      sale_type: finalModule,
      total_amount,
      discount,
      delivery_charges,
      net_amount,
      paid_amount,
      balance_amount,
      customer_balance: customerBalance,
      cashier_name: req.user?.name || req.user?.email || 'Staff',
      created_at: saleCreatedAt || new Date()
    };
    sendWhatsAppBill(fullSale, items).catch(err => console.error('WhatsApp failed:', err));

    res.json({ success: true, saleId, customer_balance: customerBalance });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Sale Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Get sale details with items
exports.getSaleById = async (req, res) => {
  try {
    const sale = await pool.query('SELECT s.*, u.name AS cashier_name FROM sales s LEFT JOIN users u ON s.user_id = u.id WHERE s.id = $1', [req.params.id]);
    if (sale.rows.length === 0) return res.status(404).json({ error: 'Sale not found' });

    if (!isAdmin(req)) {
      const userModule = req.user.module_type || 'Retail 1';
      const saleType = sale.rows[0].sale_type;
      const isWholesaleMatch = (userModule === 'Wholesale' && (saleType === 'Wholesale' || saleType === null));
      const isOtherMatch = (saleType === userModule);
      if (!isWholesaleMatch && !isOtherMatch) {
        return res.status(403).json({ error: 'Unauthorized to view this sale' });
      }
    }

    const items = await pool.query('SELECT * FROM sale_items WHERE sale_id = $1', [req.params.id]);
    res.json({ ...sale.rows[0], items: items.rows });
  } catch (err) { 
    console.error('Sale Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Get customer ledger
exports.getCustomerLedger = async (req, res) => {
  try {
    const { from, to } = req.query;
    let query = `
      SELECT s.*, 
      COALESCE(s.vehicle_number, v1.vehicle_number, '—') as vehicle_number,
      v2.vehicle_number as vehicle_number2,
      (SELECT JSON_AGG(si) FROM (
        SELECT si.id, si.product_id, si.product_name as name, si.qty, si.rate, si.subtotal, p.brand 
        FROM sale_items si 
        LEFT JOIN products p ON si.product_id = p.id 
        WHERE si.sale_id = s.id
      ) si) as items
      FROM sales s 
      LEFT JOIN vehicles v1 ON s.vehicle_id = v1.id
      LEFT JOIN vehicles v2 ON s.vehicle_id2 = v2.id
      WHERE s.customer_id = $1`;
    let params = [req.params.customerId];

    if (from && to) {
      query += ` AND s.created_at >= $2 AND s.created_at <= $3`;
      params.push(from + " 00:00:00", to + " 23:59:59");
    }

    query += ' ORDER BY s.created_at DESC';
    const ledger = await pool.query(query, params);
    res.json(ledger.rows);
  } catch (err) { 
    console.error('Sale Controller Error:', err);
    res.status(500).json({ error: err.message }); 
  }
};

// Receive Payment from Customer
exports.receivePayment = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, amount, payment_reference, payment_type, module_type } = req.body;
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'Invalid payment amount' });
    }

    const finalModule = isAdmin(req) ? (module_type || 'Wholesale') : (req.user.module_type || 'Retail 1');

    const cust = await client.query('SELECT name, module_type FROM customers WHERE id=$1', [customer_id]);
    if (cust.rows.length === 0) throw new Error('Customer not found');
    const custName = cust.rows[0].name || 'Unknown';
    const custModule = cust.rows[0].module_type || 'Wholesale';

    if (!isAdmin(req)) {
      if (custModule !== req.user.module_type) {
        // Customers are shared across all users; allow payment from any authorized counter.
      }
    }

    await client.query(
      'UPDATE customers SET balance = balance - $1 WHERE id = $2',
      [parsedAmount, customer_id]
    );

    const paymentCreatedAtParam = resolveEntryTimestamp(req.body.payment_date || req.body.date || req.body.created_at);
    const insertRes = await client.query(
      `INSERT INTO sales 
      (customer_id, customer_name, total_amount, net_amount, paid_amount, balance_amount, payment_type, sale_type, user_id, created_at) 
      VALUES ($1, $2, 0, 0, $3, $4, $5, $6, $7, COALESCE($8::timestamp, CURRENT_TIMESTAMP)) RETURNING id, created_at`,
      [customer_id, custName, amount, -amount, payment_reference ? `${payment_type || 'Cash'} (${payment_reference})` : (payment_type || 'Cash'), finalModule, req.user.id, paymentCreatedAtParam]
    );

    await client.query('COMMIT');

    const savedPaymentDate = insertRes.rows[0]?.created_at ? new Date(insertRes.rows[0].created_at) : new Date();
    const waPayDateStr = savedPaymentDate.toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });
    const waPayTimeStr = savedPaymentDate.toLocaleTimeString('en-US', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: true });

    await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone2 VARCHAR(100)`);
    await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone3 VARCHAR(100)`);
    const custPhoneRes = await pool.query('SELECT phone, phone2, phone3 FROM customers WHERE id = $1', [customer_id]);
    const custRow = custPhoneRes.rows[0] || {};
    const custPhone = [...new Set([custRow.phone, custRow.phone2, custRow.phone3].map(p => (p || '').trim()).filter(Boolean))].join(', ');
    const paymentMessage = `💰 *PAYMENT RECEIPT*\n` +
      `-----------------------------------------\n` +
      `🧾 *Customer:* ${custName}\n` +
      `📞 *Phone:* ${custPhone || 'N/A'}\n` +
      `💵 *Amount Received:* Rs. ${parseFloat(amount).toLocaleString()}\n` +
      `🆔 *Reference:* ${payment_reference || 'N/A'}\n` +
      `💳 *Payment Type:* ${payment_type || 'Cash'}\n` +
      `🗓️ *Date:* ${waPayDateStr} ${waPayTimeStr}\n` +
      `-----------------------------------------\n\n` +
      `THANK YOU FOR YOUR TRUST ❤️`;

    const adminPhone = (process.env.ADMIN_PHONE || '923008485288').trim();
    const adminMessage = `🚨 *ADMIN COPY: PAYMENT RECEIPT*\n\n${paymentMessage}`;
    (async () => {
      if (custPhone) await sendWhatsAppMessage(custPhone, paymentMessage);
      if (adminPhone) await sendWhatsAppMessage(adminPhone, adminMessage);
    })().catch(err => console.error('Payment WhatsApp failed:', err));

    res.json({ success: true, recordId: insertRes.rows[0].id });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Payment Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Undo Payment
exports.undoPayment = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { payment_id } = req.body;
    if (!payment_id) throw new Error('payment_id is required');

    const saleRes = await client.query('SELECT * FROM sales WHERE id = $1', [payment_id]);
    if (saleRes.rows.length === 0) throw new Error('Payment record not found');
    const sale = saleRes.rows[0];
    const { customer_id, paid_amount, payment_type, payment_reference } = sale;
    const parsedPaidAmount = parseFloat(paid_amount);
    if (isNaN(parsedPaidAmount)) {
      throw new Error('Invalid paid amount in record');
    }

    await client.query('UPDATE customers SET balance = balance + $1 WHERE id = $2', [parsedPaidAmount, customer_id]);
    await client.query('DELETE FROM sales WHERE id = $1', [payment_id]);

    await client.query('COMMIT');

    await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone2 VARCHAR(100)`);
    await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone3 VARCHAR(100)`);
    const custRes = await pool.query('SELECT phone, phone2, phone3 FROM customers WHERE id = $1', [customer_id]);
    const undoCustRow = custRes.rows[0] || {};
    const custPhone = [...new Set([undoCustRow.phone, undoCustRow.phone2, undoCustRow.phone3].map(p => (p || '').trim()).filter(Boolean))].join(', ');
    const message = `⚠️ *PAYMENT REVERSED*\n` +
      `-----------------------------\n` +
      `🧾 Customer ID: ${customer_id}\n` +
      `💰 Amount: Rs. ${parseFloat(paid_amount).toLocaleString()}\n` +
      `📄 Reference: ${payment_reference || 'N/A'}\n` +
      `🕒 Date: ${new Date().toLocaleDateString('en-GB')} ${new Date().toLocaleTimeString()}\n` +
      `-----------------------------\n\n` +
      `THANK YOU FOR YOUR TRUST ❤️`;

    if (custPhone) await sendWhatsAppMessage(custPhone, message);
    const adminPhone = (process.env.ADMIN_PHONE || '923008485288').trim();
    const adminMsg = `🚨 *ADMIN COPY: PAYMENT REVERSED*\n\n${message}`;
    await sendWhatsAppMessage(adminPhone, adminMsg);

    res.json({ success: true, message: 'Payment undone and notifications sent' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Undo Payment Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Post Manual Ledger Adjustment (Debit or Credit)
exports.postAdjustment = async (req, res) => {
  if (!isAdmin(req)) {
    return res.status(403).json({ error: 'Unauthorized: Admin role required for ledger adjustments' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, amount, notes, type, module_type } = req.body;
    const amt = parseFloat(amount) || 0;
    const finalModule = isAdmin(req) ? (module_type || 'Wholesale') : (req.user.module_type || 'Retail 1');

    let netAmount = 0;
    let paidAmount = 0;
    let balanceImpact = 0;

    if (type === 'Debit') {
      netAmount = amt;
      paidAmount = 0;
      balanceImpact = amt;
    } else {
      netAmount = 0;
      paidAmount = amt;
      balanceImpact = -amt;
    }

    const desc = `[${type} Adjustment] ${notes || ''}`;

    const cust = await client.query('SELECT name FROM customers WHERE id=$1', [customer_id]);
    const custName = cust.rows[0]?.name || 'Unknown';

    // 1. Insert Adjustment into Sales Table
    const adjCreatedAtParam = resolveEntryTimestamp(req.body.adjustment_date || req.body.date || req.body.created_at);
    const adjustRes = await client.query(
      `INSERT INTO sales 
      (customer_id, customer_name, total_amount, net_amount, paid_amount, balance_amount, payment_type, sale_type, user_id, vehicle_number, created_at) 
      VALUES ($1, $2, 0, $3, $4, $5, $6, $7, $8, NULL, COALESCE($9::timestamp, CURRENT_TIMESTAMP)) RETURNING *`,
      [customer_id, custName, netAmount, paidAmount, balanceImpact, desc, finalModule, req.user.id, adjCreatedAtParam]
    );

    // 2. Update Customer Running Balance
    await client.query(
      `UPDATE customers SET balance = balance + $1 WHERE id = $2`,
      [balanceImpact, customer_id]
    );

    await client.query('COMMIT');
    res.json(adjustRes.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Customer Adjustment Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Update a sale (Bill Edit) - Admin only
exports.updateSale = async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Access denied' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const {
      customer_name, customer_phone, customer_address, total_amount, discount,
      delivery_charges, net_amount, paid_amount, balance_amount,
      payment_type, items, vehicle_id, vehicle_type, steel_labour
    } = req.body;

    let vehicleIds = [];
    if (req.body.vehicle_ids) {
      vehicleIds = Array.isArray(req.body.vehicle_ids) ? req.body.vehicle_ids.map(Number) : [Number(req.body.vehicle_ids)];
    } else if (vehicle_id && vehicle_id !== '') {
      vehicleIds = [Number(vehicle_id)];
    }
    vehicleIds = vehicleIds.filter(id => !isNaN(id) && id > 0);

    let vehicleNumbers = [];
    if (vehicleIds.length > 0) {
      const placeholders = vehicleIds.map((_, i) => `$${i + 1}`).join(', ');
      const vRes = await client.query(`SELECT vehicle_number FROM vehicles WHERE id IN (${placeholders})`, vehicleIds);
      vehicleNumbers = vRes.rows.map(r => r.vehicle_number);
    }

    const vNumber1 = (vehicle_type === 'Supplier' && req.body.vehicle_number) ? req.body.vehicle_number : (vehicleNumbers.join(', ') || null);
    const vId = vehicleIds[0] || null;
    const vId2 = vehicleIds[1] || null;
    const vNumber2 = vehicleNumbers[1] || null;
    const vehicleIdsJSON = vehicleIds.length > 0 ? JSON.stringify(vehicleIds) : null;
    await ensureSalesVehicleFaresColumn(client);
    const resolvedNewVehicleFares = (vehicle_type && vehicleIds.length > 0)
      ? resolveVehicleFareMap(vehicleIds, delivery_charges, req.body.vehicle_fares)
      : null;
    const vehicleFaresJSON = resolvedNewVehicleFares ? JSON.stringify(resolvedNewVehicleFares) : null;
    const newAssignedFareSum = resolvedNewVehicleFares
      ? Object.values(resolvedNewVehicleFares).reduce((s, v) => s + (parseFloat(v) || 0), 0)
      : 0;
    const newDeliveryAdjustment = (vehicle_type && vehicleIds.length > 0)
      ? Math.max(0, Math.round(((parseFloat(delivery_charges) || 0) - newAssignedFareSum) * 100) / 100)
      : 0;

    // Revert old stock
    const oldItems = await client.query('SELECT product_id, qty FROM sale_items WHERE sale_id = $1', [req.params.id]);
    for (const item of oldItems.rows) {
      await client.query('UPDATE products SET stock_quantity = stock_quantity + $1 WHERE id = $2', [item.qty, item.product_id]);
    }

    // Revert old customer balance and vehicle earnings
    const oldSaleRes = await client.query('SELECT customer_id, balance_amount, vehicle_id, vehicle_id2, vehicle_ids, vehicle_fares, delivery_charges, vehicle_type FROM sales WHERE id = $1', [req.params.id]);
    const oldSale = oldSaleRes.rows[0];
    const oldBalanceAmt = parseFloat(oldSale?.balance_amount);
    if (oldSale && oldSale.customer_id && !isNaN(oldBalanceAmt) && oldBalanceAmt !== 0) {
      await client.query('UPDATE customers SET balance = balance - $1 WHERE id = $2', [oldBalanceAmt, oldSale.customer_id]);
    }

    if (oldSale && oldSale.vehicle_type && oldSale.vehicle_type !== '') {
      let oldVehicleIds = [];
      if (oldSale.vehicle_ids) {
        try {
          oldVehicleIds = typeof oldSale.vehicle_ids === 'string' ? JSON.parse(oldSale.vehicle_ids) : oldSale.vehicle_ids;
        } catch (e) { }
      } else if (oldSale.vehicle_id) {
        oldVehicleIds = [oldSale.vehicle_id];
      }
      oldVehicleIds = oldVehicleIds.filter(id => !isNaN(id) && id > 0);

      if (oldVehicleIds.length > 0) {
        const oldFareMap = resolveVehicleFareMap(oldVehicleIds, oldSale.delivery_charges, oldSale.vehicle_fares);
        for (const id of oldVehicleIds) {
          const oldFareForVehicle = parseFloat(oldFareMap[String(id)]) || 0;
          if (oldFareForVehicle !== 0) {
            await client.query(
              `UPDATE vehicles SET total_earnings = total_earnings - $1 WHERE id = $2`,
              [oldFareForVehicle, id]
            );
          }
        }
      }
    }

    // Delete old items
    await client.query('DELETE FROM sale_items WHERE sale_id = $1', [req.params.id]);

    // Resolve new customer_id based on updated customer_name
    const finalModule = isAdmin(req) ? (req.body.sale_type || req.body.module_type || 'Wholesale') : (req.user.module_type || 'Retail 1');
    let newCustomerId = oldSale?.customer_id || null;

    const genericWalkInNames = ['walk-in customer', 'walking customer', 'walk-in', 'walking'];
    const cleanCustomerName = (customer_name || '').trim().toLowerCase();
    const isWalkInName = !customer_name || cleanCustomerName === '' || genericWalkInNames.includes(cleanCustomerName);

    if (isWalkInName && parseFloat(balance_amount || 0) > 0.01) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: "Walking/Walk-in customers cannot have a pending balance (credit). Full payment is required or register the customer."
      });
    }

    if (customer_name && !genericWalkInNames.includes(cleanCustomerName)) {
      let cQuery = 'SELECT id FROM customers WHERE name=$1 AND module_type=$2';
      let cParams = [customer_name.trim(), finalModule];
      if (customer_phone) { cQuery += ' AND phone=$3'; cParams.push(customer_phone); }

      const cRes = await client.query(cQuery, cParams);
      if (cRes.rows.length > 0) {
        newCustomerId = cRes.rows[0].id;
        if (customer_address) {
          await client.query('UPDATE customers SET address=$1 WHERE id=$2', [customer_address, newCustomerId]);
        }
      }
      // Do not auto-create a new customer when updating a sale; keep newCustomerId as null if not found.
    } else if (!customer_name || customer_name.trim().toLowerCase() === 'walk-in customer') {
      newCustomerId = null;
    }

    // Update sales table — including customer_id, per-vehicle fares, delivery adjustment, and optional updated date
    const updatedCreatedAtParam = resolveEntryTimestamp(req.body.sale_date || req.body.date || req.body.created_at);
    await client.query(
      `UPDATE sales SET 
        customer_id=$1, customer_name=$2, customer_phone=$3, customer_address=$4, total_amount=$5, 
        discount=$6, delivery_charges=$7, delivery_adjustment=$8, net_amount=$9, paid_amount=$10, 
        balance_amount=$11, payment_type=$12, vehicle_id=$13, vehicle_id2=$14,
        vehicle_number=$15, vehicle_number2=$16, vehicle_ids=$17, vehicle_fares=$18, items=$19,
        vehicle_type=$20, steel_labour=$21, created_at=COALESCE($22::timestamp, created_at)
      WHERE id=$23`,
      [newCustomerId, customer_name, customer_phone, customer_address, total_amount, discount, delivery_charges, newDeliveryAdjustment, net_amount, paid_amount, balance_amount, payment_type, vId, vId2, vNumber1, vNumber2, vehicleIdsJSON, vehicleFaresJSON, JSON.stringify(items), vehicle_type || null, parseFloat(steel_labour || 0), updatedCreatedAtParam, req.params.id]
    );

    // Insert new items and update stock
    for (const item of items) {
      const prodId = item.product_id || item.id;
      const prodName = item.product_name || item.name;
      const rate = parseFloat(item.rate || item.price) || 0;
      const parsedQty = parseFloat(item.qty) || 0;
      const subtotal = parsedQty * rate;

      await client.query(
        'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1, $2, $3, $4, $5, $6)',
        [req.params.id, prodId, prodName, parsedQty, rate, subtotal]
      );
      await client.query('UPDATE products SET stock_quantity = stock_quantity - $1 WHERE id = $2', [parsedQty, prodId]);
    }

    // Update balance: Add new balance to the NEW customer (could be different from old)
    const newBalanceAmt = parseFloat(balance_amount);
    if (newCustomerId && !isNaN(newBalanceAmt) && newBalanceAmt !== 0) {
      await client.query('UPDATE customers SET balance = balance + $1 WHERE id = $2', [newBalanceAmt, newCustomerId]);
    }

    // Update new vehicle earnings (custom per-vehicle fare split)
    if (vehicle_type && vehicleIds.length > 0 && resolvedNewVehicleFares) {
      for (const id of vehicleIds) {
        const fareForVehicle = parseFloat(resolvedNewVehicleFares[String(id)]) || 0;
        if (fareForVehicle !== 0) {
          await client.query(
            `UPDATE vehicles SET total_earnings = total_earnings + $1 WHERE id = $2`,
            [fareForVehicle, id]
          );
        }
      }
    }

    let customerBalance = 0;
    if (newCustomerId) {
      const custRes = await client.query('SELECT balance FROM customers WHERE id = $1', [newCustomerId]);
      if (custRes.rows.length > 0) {
        customerBalance = parseFloat(custRes.rows[0].balance || 0);
      }
    }

    await client.query('COMMIT');
    res.json({ success: true, customer_balance: customerBalance });

    // Send updated WhatsApp bill in the background when a sale is edited in Sale History
    if (customer_phone && isWhatsAppGatewayConfigured()) {
      sendWhatsAppBill({
        id: req.params.id,
        customer_name,
        customer_phone,
        items,
        total_amount,
        discount,
        delivery_charges,
        net_amount,
        paid_amount,
        balance_amount,
        customer_balance: customerBalance,
        payment_type,
        vehicle_number: [vNumber1, vNumber2].filter(Boolean).join(' / '),
        sale_type: finalModule,
        cashier_name: req.user?.name || req.user?.email || 'Staff',
        cashier_name: req.user?.name || req.user?.email || 'Staff'
      }).catch(err => console.warn('Background WhatsApp bill update failed:', err.message));
    }
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Delete a sale (reverts stock, customer balance, and vehicle earnings for any date)
exports.deleteSale = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const oldItems = await client.query('SELECT product_id, qty FROM sale_items WHERE sale_id = $1', [req.params.id]);
    for (const item of oldItems.rows) {
      await client.query('UPDATE products SET stock_quantity = stock_quantity + $1 WHERE id = $2', [item.qty, item.product_id]);
    }

    await ensureSalesVehicleFaresColumn(client);
    const oldSaleRes = await client.query('SELECT customer_id, balance_amount, vehicle_id, vehicle_id2, vehicle_ids, vehicle_fares, delivery_charges, vehicle_type FROM sales WHERE id = $1', [req.params.id]);
    const oldSale = oldSaleRes.rows[0];
    if (oldSale) {
      const oldBalanceAmt = parseFloat(oldSale.balance_amount);
      if (oldSale.customer_id && !isNaN(oldBalanceAmt) && oldBalanceAmt !== 0) {
        await client.query('UPDATE customers SET balance = balance - $1 WHERE id = $2', [oldBalanceAmt, oldSale.customer_id]);
      }

      if (oldSale.vehicle_type && oldSale.vehicle_type !== '') {
        let oldVehicleIds = [];
        if (oldSale.vehicle_ids) {
          try {
            oldVehicleIds = typeof oldSale.vehicle_ids === 'string' ? JSON.parse(oldSale.vehicle_ids) : oldSale.vehicle_ids;
          } catch (e) { }
        } else if (oldSale.vehicle_id) {
          oldVehicleIds = [oldSale.vehicle_id];
        }
        oldVehicleIds = oldVehicleIds.filter(id => !isNaN(id) && id > 0);

        if (oldVehicleIds.length > 0) {
          const oldFareMap = resolveVehicleFareMap(oldVehicleIds, oldSale.delivery_charges, oldSale.vehicle_fares);
          for (const id of oldVehicleIds) {
            const oldFareForVehicle = parseFloat(oldFareMap[String(id)]) || 0;
            if (oldFareForVehicle !== 0) {
              await client.query(
                `UPDATE vehicles SET total_earnings = total_earnings - $1 WHERE id = $2`,
                [oldFareForVehicle, id]
              );
            }
          }
        }
      }
    }

    await client.query('DELETE FROM sale_items WHERE sale_id = $1', [req.params.id]);
    await client.query('DELETE FROM sales WHERE id = $1', [req.params.id]);

    await client.query('COMMIT');
    res.json({ message: 'Sale deleted' });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Update or add a specific item in a sale (from Ledger)
exports.updateSaleItem = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { sale_id, item_id, new_qty, new_rate, new_product_name, vehicle_number, delivery_charges, created_at } = req.body;
    const n_qty = parseFloat(new_qty) || 0;
    const n_rate = parseFloat(new_rate) || 0;
    const new_subtotal = n_qty * n_rate;

    if (!item_id) {
      await client.query(
        'INSERT INTO sale_items (sale_id, product_name, qty, rate, subtotal) VALUES ($1, $2, $3, $4, $5)',
        [sale_id, new_product_name || 'Item', n_qty, n_rate, new_subtotal]
      );
      await client.query(
        `UPDATE sales SET 
          total_amount = total_amount + $1, 
          net_amount = net_amount + $1, 
          balance_amount = balance_amount + $1,
          vehicle_number = COALESCE($3, vehicle_number),
          delivery_charges = COALESCE($4, delivery_charges),
          created_at = COALESCE($5::timestamp, created_at)
         WHERE id = $2`,
        [
          new_subtotal,
          sale_id,
          vehicle_number !== undefined ? vehicle_number : null,
          delivery_charges !== undefined && delivery_charges !== '' ? parseFloat(delivery_charges) : null,
          created_at || null
        ]
      );
      const sale = await client.query('SELECT customer_id FROM sales WHERE id = $1', [sale_id]);
      const customer_id = sale.rows[0]?.customer_id;
      if (customer_id && !isNaN(new_subtotal) && new_subtotal !== 0) {
        await client.query('UPDATE customers SET balance = balance + $1 WHERE id = $2', [new_subtotal, customer_id]);
      }
      await client.query('COMMIT');
      return res.json({ success: true });
    }

    const oldItem = await client.query('SELECT * FROM sale_items WHERE id = $1', [item_id]);
    if (oldItem.rows.length === 0) throw new Error('Item not found');
    const { qty: old_qty, subtotal: old_subtotal, product_id } = oldItem.rows[0];
    const subtotal_diff = new_subtotal - (parseFloat(old_subtotal) || 0);
    const qty_diff = n_qty - (parseFloat(old_qty) || 0);

    await client.query(
      'UPDATE sale_items SET qty = $1, rate = $2, subtotal = $3, product_name = COALESCE($5, product_name) WHERE id = $4',
      [n_qty, n_rate, new_subtotal, item_id, new_product_name || null]
    );

    const saleBefore = await client.query('SELECT customer_id, delivery_charges FROM sales WHERE id = $1', [sale_id]);
    const customer_id = saleBefore.rows[0]?.customer_id;
    let total_balance_diff = subtotal_diff;
    if (delivery_charges !== undefined && delivery_charges !== '') {
      const oldDel = parseFloat(saleBefore.rows[0]?.delivery_charges || 0);
      const newDel = parseFloat(delivery_charges) || 0;
      const delDiff = newDel - oldDel;
      if (!isNaN(delDiff) && delDiff !== 0) {
        total_balance_diff += delDiff;
      }
    }

    await client.query(
      `UPDATE sales SET 
        total_amount = total_amount + $1, 
        net_amount = net_amount + $2, 
        balance_amount = balance_amount + $2,
        vehicle_number = COALESCE($4, vehicle_number),
        delivery_charges = COALESCE($5, delivery_charges),
        created_at = COALESCE($6::timestamp, created_at)
       WHERE id = $3`,
      [
        subtotal_diff,
        total_balance_diff,
        sale_id,
        vehicle_number !== undefined ? vehicle_number : null,
        delivery_charges !== undefined && delivery_charges !== '' ? parseFloat(delivery_charges) : null,
        created_at || null
      ]
    );

    if (customer_id && !isNaN(total_balance_diff) && total_balance_diff !== 0) {
      await client.query(
        'UPDATE customers SET balance = balance + $1 WHERE id = $2',
        [total_balance_diff, customer_id]
      );
    }

    if (product_id) {
      await client.query(
        'UPDATE products SET stock_quantity = stock_quantity - $1 WHERE id = $2',
        [qty_diff, product_id]
      );
    }

    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Process a Sale Return (Full or Partial)
exports.processReturn = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const refundAmount = parseFloat(req.body.refund_amount) || 0;
    const { sale_id, items_to_return, refund_method, vehicle_id, vehicle_type, delivery_charges } = req.body;

    const sId = parseInt(sale_id);
    if (isNaN(sId)) throw new Error('Invalid Bill Number');

    const saleRes = await client.query('SELECT * FROM sales WHERE id = $1', [sId]);
    if (saleRes.rows.length === 0) throw new Error('Sale not found');
    const sale = saleRes.rows[0];

    if (!isAdmin(req)) {
      const userModule = req.user.module_type || 'Retail 1';
      const saleType = sale.sale_type;
      const isWholesaleMatch = (userModule === 'Wholesale' && (saleType === 'Wholesale' || saleType === null));
      const isOtherMatch = (saleType === userModule);
      if (!isWholesaleMatch && !isOtherMatch) {
        throw new Error('Unauthorized to return this sale');
      }
    }

    if (sale.status === 'Returned') throw new Error('This bill has already been fully returned');

    let items;
    if (items_to_return && Array.isArray(items_to_return) && items_to_return.length > 0) {
      items = items_to_return;
    } else {
      const itemsRes = await client.query('SELECT * FROM sale_items WHERE sale_id = $1', [sId]);
      items = itemsRes.rows;
    }

    let totalReturnedValue = 0;
    for (const item of items) {
      const prodId = item.product_id;
      const qty = parseFloat(item.return_qty || item.qty || 0);
      const rate = parseFloat(item.rate || 0);
      if (prodId && qty > 0) {
        await client.query('UPDATE products SET stock_quantity = stock_quantity + $1 WHERE id = $2', [qty, prodId]);
        totalReturnedValue += (qty * rate);
      }
    }

    let vehicleIds = [];
    if (req.body.vehicle_ids) {
      vehicleIds = Array.isArray(req.body.vehicle_ids) ? req.body.vehicle_ids.map(Number) : [Number(req.body.vehicle_ids)];
    } else if (vehicle_id && vehicle_id !== '') {
      vehicleIds = [Number(vehicle_id)];
    }
    vehicleIds = vehicleIds.filter(id => !isNaN(id) && id > 0);

    let vehicleNumbers = [];
    if (vehicleIds.length > 0) {
      const placeholders = vehicleIds.map((_, i) => `$${i + 1}`).join(', ');
      const vRes = await client.query(`SELECT vehicle_number FROM vehicles WHERE id IN (${placeholders})`, vehicleIds);
      vehicleNumbers = vRes.rows.map(r => r.vehicle_number);
    }

    const vNumber1 = (req.body.vehicle_type === 'Supplier' && req.body.vehicle_number) ? req.body.vehicle_number : (vehicleNumbers.join(', ') || null);
    const vId = vehicleIds[0] || null;
    const vId2 = vehicleIds[1] || null;
    const vNumber2 = vehicleNumbers[1] || null;
    const vehicleIdsJSON = vehicleIds.length > 0 ? JSON.stringify(vehicleIds) : null;

    const returnCreatedAtParam = resolveEntryTimestamp(req.body.return_date || req.body.date || req.body.created_at);
    const returnDateOnlyParam = resolveEntryDateOnly(req.body.return_date || req.body.date || req.body.created_at);
    const returnBillResult = await client.query(
      `INSERT INTO sales (
        sale_type, customer_id, customer_name, customer_phone, 
        net_amount, paid_amount, balance_amount, status, 
        payment_type, user_id, items, vehicle_id, vehicle_id2, vehicle_number, vehicle_number2, vehicle_ids, delivery_charges, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, COALESCE($18::timestamp, CURRENT_TIMESTAMP)) RETURNING id`,
      [
        sale.sale_type, sale.customer_id, sale.customer_name, sale.customer_phone,
        -totalReturnedValue, -refundAmount, -(totalReturnedValue - refundAmount),
        'Returned', refund_method || 'Cash', req.user.id,
        JSON.stringify(items.map(i => ({ ...i, quantity: i.return_qty || i.qty, name: i.product_name || i.name }))),
        vId, vId2, vNumber1, vNumber2, vehicleIdsJSON, delivery_charges || 0, returnCreatedAtParam
      ]
    );
    const newReturnId = returnBillResult.rows[0].id;

    if (vehicleIds.length > 0 && (parseFloat(delivery_charges) || 0) > 0) {
      const fareAmount = parseFloat(delivery_charges) || 0;
      const farePerVehicle = fareAmount / vehicleIds.length;
      for (const id of vehicleIds) {
        await client.query(`UPDATE vehicles SET total_earnings = total_earnings + $1 WHERE id = $2`, [farePerVehicle, id]);
      }
    }

    for (const item of items) {
      const returnQty = -parseFloat(item.return_qty || item.qty || 0);
      const subtotal = returnQty * parseFloat(item.rate || 0);
      await client.query(
        `INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) 
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [newReturnId, item.product_id, item.product_name || item.name, returnQty, parseFloat(item.rate || 0), subtotal]
      );
    }

    if (!items_to_return || items_to_return.length === 0) {
      await client.query('UPDATE sales SET status = $1 WHERE id = $2', ['Returned', sId]);
    } else {
      await client.query("UPDATE sales SET status = 'Partially Returned' WHERE id = $1", [sId]);
    }

    if (sale.customer_id) {
      const reduction = totalReturnedValue - refundAmount;
      if (reduction !== 0 && !isNaN(reduction)) {
        await client.query('UPDATE customers SET balance = balance - $1 WHERE id = $2', [reduction, sale.customer_id]);
      }
    }

    if (refundAmount > 0) {
      await client.query(
        `INSERT INTO expenses (description, expense_type, amount, payment_type, user_id, module_type, expense_date, created_at) 
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::date, CURRENT_DATE), COALESCE($8::timestamp, CURRENT_TIMESTAMP))`,
        [
          `Sale Return Refund (Return Bill #${newReturnId}, Orig #${sId})`,
          'Sale Return Refund',
          refundAmount,
          refund_method || 'Cash',
          req.user.id,
          sale.sale_type,
          returnDateOnlyParam,
          returnCreatedAtParam
        ]
      );
    }

    await client.query('COMMIT');
    res.json({ success: true, message: 'Stock returned and balance adjusted' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Return Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Send Custom WhatsApp Message
exports.sendCustomMessage = async (req, res) => {
  try {
    const { to, body } = req.body;
    if (!to || !body) {
      return res.status(400).json({ error: 'Recipient phone (to) and message body (body) are required' });
    }
    await sendWhatsAppMessage(to, body);
    res.json({ success: true, message: 'Message sent successfully via WhatsApp gateway' });
  } catch (err) {
    console.error('Send Custom WhatsApp Error:', err);
    res.status(500).json({ error: err.message });
  }
};

// Send Custom WhatsApp Document (PDF)
exports.sendCustomDocument = async (req, res) => {
  try {
    const { to, document: docBase64, filename } = req.body;
    if (!to || !docBase64) {
      return res.status(400).json({ error: 'Recipient phone (to) and document (base64) are required' });
    }

    const cleanPhones = extractWhatsAppPhones(to);
    if (cleanPhones.length === 0) {
      return res.status(400).json({ error: 'Invalid recipient phone number format' });
    }

    let rawBase64 = docBase64;
    if (rawBase64.startsWith('data:')) {
      rawBase64 = rawBase64.split(',')[1];
    }
    if (!rawBase64) {
      return res.status(400).json({ error: 'Invalid base64 document data' });
    }

    const uniqueName = `ledger_${crypto.randomBytes(8).toString('hex')}.pdf`;
    const tempDir = path.join(__dirname, '..', '..', 'public', 'temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const tempFilePath = path.join(tempDir, uniqueName);
    fs.writeFileSync(tempFilePath, Buffer.from(rawBase64, 'base64'));

    setTimeout(() => {
      try { fs.unlinkSync(tempFilePath); } catch (e) { }
    }, 10 * 60 * 1000);

    const backendUrl = (process.env.BACKEND_URL || 'https://e-s-gsag.onrender.com').replace(/\/$/, '');
    const fileUrl = `${backendUrl}/temp/${uniqueName}`;

    return res.json({ success: true, fileUrl });
  } catch (err) {
    console.error('Send Custom WhatsApp Document Error:', err.message);
    res.status(500).json({ error: `Failed to generate WhatsApp PDF: ${err.message}` });
  }
};

// Send Customer Ledger (PDF + Summary) Immediately to Customer's WhatsApp Number(s)
exports.sendCustomerLedger = async (req, res) => {
  try {
    const { customerId, to, document: docBase64, filename, caption, summaryText, ledgerPayload } = req.body;

    let phoneParts = [];
    let dbCustomer = null;
    if (customerId) {
      try {
        await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone2 VARCHAR(100)`);
        await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone3 VARCHAR(100)`);
        const custRes = await pool.query('SELECT id, name, phone, phone2, phone3, cnic, address, balance FROM customers WHERE id = $1', [customerId]);
        if (custRes.rows.length > 0) {
          dbCustomer = custRes.rows[0];
          [dbCustomer.phone, dbCustomer.phone2, dbCustomer.phone3].forEach((p) => {
            if (p && String(p).trim()) phoneParts.push(String(p).trim());
          });
        }
      } catch (lookupErr) {
        console.warn('Customer phone lookup skipped in sendCustomerLedger:', lookupErr.message);
      }
    }
    if (to && String(to).trim()) {
      phoneParts.push(String(to).trim());
    }

    const cleanPhones = extractWhatsAppPhones(phoneParts.join(', '));
    if (cleanPhones.length === 0) {
      return res.status(400).json({ error: 'Customer ka koi valid WhatsApp phone number save nahi hai.' });
    }

    const safeFilename = (filename && String(filename).trim()) || 'Customer_Ledger.pdf';
    let pdfBuffer = null;
    let pdfEngine = 'base64';

    // Generate crisp server-side A4 PDF via PDFKit (never blank, multi-page, iOS/Android compatible)
    if (ledgerPayload && typeof ledgerPayload === 'object') {
      const mergedCustomer = {
        ...(ledgerPayload.customer || {}),
        ...(dbCustomer || {}),
        name: (ledgerPayload.customer && ledgerPayload.customer.name) || (dbCustomer && dbCustomer.name) || 'Customer'
      };
      const pdfResult = await generateCustomerLedgerPdfBuffer({
        customer: mergedCustomer,
        rows: Array.isArray(ledgerPayload.rows) ? ledgerPayload.rows : [],
        periodOpeningBal: ledgerPayload.periodOpeningBal,
        liveBalance: ledgerPayload.liveBalance,
        fromDateDisplay: ledgerPayload.fromDateDisplay,
        toDateDisplay: ledgerPayload.toDateDisplay,
        sentAtDisplay: ledgerPayload.sentAtDisplay,
        periodLabel: ledgerPayload.periodLabel
      });
      pdfBuffer = pdfResult.buffer;
      pdfEngine = pdfResult.engine;
    } else if (docBase64) {
      let rawBase64 = String(docBase64);
      if (rawBase64.startsWith('data:')) {
        rawBase64 = rawBase64.split(',')[1];
      }
      if (rawBase64) {
        pdfBuffer = Buffer.from(rawBase64, 'base64');
      }
    }

    let fileUrl = '';
    let generatedBase64 = docBase64 || '';
    if (pdfBuffer && pdfBuffer.length > 0) {
      const uniqueName = `ledger_${crypto.randomBytes(8).toString('hex')}.pdf`;
      const tempDir = path.join(__dirname, '..', '..', 'public', 'temp');
      if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
      const tempFilePath = path.join(tempDir, uniqueName);
      fs.writeFileSync(tempFilePath, pdfBuffer);
      setTimeout(() => {
        try { fs.unlinkSync(tempFilePath); } catch (e) { }
      }, 15 * 60 * 1000);
      const reqHost = req.get('host') || '';
      const inferredUrl = reqHost && !reqHost.includes('localhost') && !reqHost.startsWith('127.')
        ? `https://${reqHost}`
        : null;
      const backendUrl = (inferredUrl || process.env.BACKEND_URL || 'https://e-s-gsag.onrender.com').replace(/\/$/, '');
      fileUrl = `${backendUrl}/temp/${uniqueName}`;
      generatedBase64 = `data:application/pdf;base64,${pdfBuffer.toString('base64')}`;
    }

    const targetPhonesStr = cleanPhones.join(', ');
    const finalCaption = (caption || summaryText || `Haji Cement Traders — ${safeFilename}`).trim();
    const hasWaSender = Boolean((process.env.WASENDER_API_KEY || '').trim() || (process.env.WHATSAPP_API_URL || '').includes('wasenderapi'));
    const hasUltraMsg = Boolean((process.env.WHATSAPP_API_URL || '').trim() && (process.env.WHATSAPP_TOKEN || '').trim() && !hasWaSender);
    const hasTwilio = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);

    if (isWhatsAppGatewayConfigured()) {
      if (hasWaSender && fileUrl) {
        await sendWhatsAppDocument(targetPhonesStr, fileUrl, safeFilename, finalCaption);
      } else if (hasUltraMsg && generatedBase64) {
        await sendWhatsAppDocument(targetPhonesStr, generatedBase64, safeFilename);
        if (finalCaption) {
          await sendWhatsAppMessage(targetPhonesStr, finalCaption);
        }
      } else if (hasTwilio || !fileUrl) {
        const msgWithLink = fileUrl ? `${finalCaption}\n\n📄 *Ledger PDF:*\n${fileUrl}` : finalCaption;
        await sendWhatsAppMessage(targetPhonesStr, msgWithLink);
      } else {
        await sendWhatsAppMessage(targetPhonesStr, fileUrl ? `${finalCaption}\n\n📄 *Ledger PDF:*\n${fileUrl}` : finalCaption);
      }

      return res.json({
        success: true,
        deliveredDirectly: true,
        sentTo: cleanPhones,
        fileUrl,
        pdfEngine,
        pdfSizeBytes: pdfBuffer ? pdfBuffer.length : 0,
        message: `Ledger WhatsApp par send ho gaya (${cleanPhones.join(', ')})`
      });
    }

    return res.json({
      success: true,
      deliveredDirectly: false,
      sentTo: cleanPhones,
      fileUrl,
      pdfEngine,
      pdfSizeBytes: pdfBuffer ? pdfBuffer.length : 0,
      message: 'WhatsApp gateway configured nahi hai — direct WhatsApp link ready hai.'
    });
  } catch (err) {
    console.error('Send Customer Ledger WhatsApp Error:', err.message);
    res.status(500).json({ error: `Ledger WhatsApp par send nahi ho saka: ${err.message}` });
  }
};

// Customer-to-Customer Product Transfer (Party-to-Party Stock Transfer)
// Credits From-Customer at `from_rate` and Debits To-Customer at `to_rate` without altering warehouse stock.
exports.transferBetweenCustomers = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const {
      from_customer_id,
      to_customer_id,
      items,
      transfer_date,
      date,
      vehicle_number,
      notes,
      module_type,
      send_whatsapp
    } = req.body;

    const fromId = parseInt(from_customer_id, 10);
    const toId = parseInt(to_customer_id, 10);
    if (isNaN(fromId) || isNaN(toId)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Dono customers (From aur To) select karna zaroori hai.' });
    }
    if (fromId === toId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'From Customer aur To Customer ek hi nahi ho sakte.' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Kam az kam ek product add karein.' });
    }

    await client.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone2 VARCHAR(100)`);
    await client.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone3 VARCHAR(100)`);

    const custRes = await client.query(
      'SELECT id, name, phone, phone2, phone3, address, balance, module_type FROM customers WHERE id IN ($1, $2)',
      [fromId, toId]
    );
    const fromCust = custRes.rows.find((c) => Number(c.id) === fromId);
    const toCust = custRes.rows.find((c) => Number(c.id) === toId);

    if (!fromCust || !toCust) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer record nahi mila.' });
    }

    // Customers are shared across all users; allow transfer between any customers.

    const parsedItems = [];
    let fromTotal = 0;
    let toTotal = 0;

    for (const raw of items) {
      const qty = parseFloat(raw.qty);
      const fromRate = parseFloat(raw.from_rate);
      const toRate = parseFloat(raw.to_rate);
      const prodName = String(raw.product_name || raw.name || '').trim();
      const prodId = raw.product_id ? parseInt(raw.product_id, 10) : null;

      if (!prodName || isNaN(qty) || qty <= 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Har item ka product name aur valid quantity (> 0) zaroori hai.' });
      }
      if (isNaN(fromRate) || fromRate < 0 || isNaN(toRate) || toRate < 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Dono rates (From Rate aur To Rate) valid number hone chahiye.' });
      }

      const fromSub = Math.round(qty * fromRate * 100) / 100;
      const toSub = Math.round(qty * toRate * 100) / 100;
      fromTotal += fromSub;
      toTotal += toSub;

      parsedItems.push({
        product_id: !isNaN(prodId) && prodId > 0 ? prodId : null,
        product_name: prodName,
        qty,
        from_rate: fromRate,
        to_rate: toRate,
        from_subtotal: fromSub,
        to_subtotal: toSub
      });
    }

    fromTotal = Math.round(fromTotal * 100) / 100;
    toTotal = Math.round(toTotal * 100) / 100;

    const cleanNote = String(notes || '').trim();
    const noteSuffix = cleanNote ? ` — ${cleanNote}` : '';
    const cleanVehicle = String(vehicle_number || '').trim() || null;
    const transferTs = resolveEntryTimestamp(transfer_date || date);

    const fromModule = fromCust.module_type || (isAdmin(req) ? (module_type || 'Wholesale') : (req.user.module_type || 'Retail 1'));
    const toModule = toCust.module_type || (isAdmin(req) ? (module_type || 'Wholesale') : (req.user.module_type || 'Retail 1'));

    const fromItemsJson = parsedItems.map((it) => ({
      product_id: it.product_id,
      name: `${it.product_name} [Transfer to: ${toCust.name}${noteSuffix}]`,
      qty: it.qty,
      rate: it.from_rate,
      price: it.from_rate,
      subtotal: -it.from_subtotal
    }));

    const toItemsJson = parsedItems.map((it) => ({
      product_id: it.product_id,
      name: `${it.product_name} [Transfer from: ${fromCust.name}${noteSuffix}]`,
      qty: it.qty,
      rate: it.to_rate,
      price: it.to_rate,
      subtotal: it.to_subtotal
    }));

    // 1. Insert Credit (Transfer Out) entry in From-Customer's Ledger
    const fromSaleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, sale_type, user_id, vehicle_number, items, status, created_at
      ) VALUES ($1, $2, $3, $4, $5, 0, 0, $6, 0, $7, $8, $9, $10, $11, $12, 'Transfer Out', COALESCE($13::timestamp, CURRENT_TIMESTAMP))
      RETURNING id, created_at`,
      [
        fromCust.id, fromCust.name, fromCust.phone || '', fromCust.address || '',
        -fromTotal, -fromTotal, -fromTotal,
        `Transfer to ${toCust.name}`, fromModule, req.user.id, cleanVehicle,
        JSON.stringify(fromItemsJson), transferTs
      ]
    );
    const fromSaleId = fromSaleRes.rows[0].id;
    const savedCreatedAt = fromSaleRes.rows[0].created_at;

    for (const it of parsedItems) {
      await client.query(
        `INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          fromSaleId,
          it.product_id,
          `${it.product_name} [Transfer to: ${toCust.name}${noteSuffix}]`,
          it.qty,
          it.from_rate,
          -it.from_subtotal
        ]
      );
    }

    // 2. Insert Debit (Transfer In) entry in To-Customer's Ledger
    const toSaleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, sale_type, user_id, vehicle_number, items, status, created_at
      ) VALUES ($1, $2, $3, $4, $5, 0, 0, $6, 0, $7, $8, $9, $10, $11, $12, 'Transfer In', COALESCE($13::timestamp, CURRENT_TIMESTAMP))
      RETURNING id, created_at`,
      [
        toCust.id, toCust.name, toCust.phone || '', toCust.address || '',
        toTotal, toTotal, toTotal,
        `Transfer from ${fromCust.name}`, toModule, req.user.id, cleanVehicle,
        JSON.stringify(toItemsJson), transferTs
      ]
    );
    const toSaleId = toSaleRes.rows[0].id;

    for (const it of parsedItems) {
      await client.query(
        `INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          toSaleId,
          it.product_id,
          `${it.product_name} [Transfer from: ${fromCust.name}${noteSuffix}]`,
          it.qty,
          it.to_rate,
          it.to_subtotal
        ]
      );
    }

    // 3. Update Both Customer Balances (Warehouse stock intentionally untouched)
    const updatedFrom = await client.query(
      'UPDATE customers SET balance = balance - $1 WHERE id = $2 RETURNING balance',
      [fromTotal, fromCust.id]
    );
    const updatedTo = await client.query(
      'UPDATE customers SET balance = balance + $1 WHERE id = $2 RETURNING balance',
      [toTotal, toCust.id]
    );

    const newFromBalance = parseFloat(updatedFrom.rows[0]?.balance || 0);
    const newToBalance = parseFloat(updatedTo.rows[0]?.balance || 0);

    await client.query('COMMIT');

    // Optional WhatsApp alerts (async, non-blocking)
    if (send_whatsapp !== false) {
      const dtObj = savedCreatedAt ? new Date(savedCreatedAt) : new Date();
      const dateStr = dtObj.toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });

      const fromPhones = [...new Set([fromCust.phone, fromCust.phone2, fromCust.phone3].map(p => (p || '').trim()).filter(Boolean))].join(', ');
      const toPhones = [...new Set([toCust.phone, toCust.phone2, toCust.phone3].map(p => (p || '').trim()).filter(Boolean))].join(', ');
      const adminPhone = (process.env.ADMIN_PHONE || '923008485288').trim();

      const fromItemsText = parsedItems.map((it, i) => `${i + 1}. *${it.product_name}* — Qty: ${it.qty} @ Rs. ${it.from_rate.toLocaleString()} = Rs. ${it.from_subtotal.toLocaleString()}`).join('\n');
      const toItemsText = parsedItems.map((it, i) => `${i + 1}. *${it.product_name}* — Qty: ${it.qty} @ Rs. ${it.to_rate.toLocaleString()} = Rs. ${it.to_subtotal.toLocaleString()}`).join('\n');

      const fromMsg = `🌟 *HAJI CEMENT TRADERS* 🌟\n-----------------------------------------\n🔄 *STOCK TRANSFER (CREDIT)*\n\n*Ref:* TRF-${fromSaleId}\n*Date:* ${dateStr}\n*Customer:* ${fromCust.name}\n*Transferred To:* ${toCust.name}\n${cleanVehicle ? `*Vehicle:* ${cleanVehicle}\n` : ''}${cleanNote ? `*Note:* ${cleanNote}\n` : ''}\n*Items Returned / Transferred:*\n${fromItemsText}\n-----------------------------------------\n✅ *Credited Amount:* Rs. ${fromTotal.toLocaleString()}\n💰 *Updated Balance:* Rs. ${Math.abs(newFromBalance).toLocaleString()} ${newFromBalance > 0 ? '(Receivable)' : newFromBalance < 0 ? '(Advance)' : '(Clear)'}\n\nTHANK YOU FOR YOUR TRUST ❤️`;

      const toMsg = `🌟 *HAJI CEMENT TRADERS* 🌟\n-----------------------------------------\n🔄 *STOCK TRANSFER RECEIVED (DEBIT)*\n\n*Ref:* TRF-${toSaleId}\n*Date:* ${dateStr}\n*Customer:* ${toCust.name}\n*Received From:* ${fromCust.name}\n${cleanVehicle ? `*Vehicle:* ${cleanVehicle}\n` : ''}${cleanNote ? `*Note:* ${cleanNote}\n` : ''}\n*Items Received:*\n${toItemsText}\n-----------------------------------------\n🔥 *Billed Amount:* Rs. ${toTotal.toLocaleString()}\n💰 *Updated Balance:* Rs. ${Math.abs(newToBalance).toLocaleString()} ${newToBalance > 0 ? '(Receivable)' : newToBalance < 0 ? '(Advance)' : '(Clear)'}\n\nTHANK YOU FOR YOUR TRUST ❤️`;

      const adminMsg = `🚨 *ADMIN COPY: CUSTOMER STOCK TRANSFER*\n\n🌟 *HAJI CEMENT TRADERS* 🌟\n*Date:* ${dateStr}\n*From:* ${fromCust.name} (Credit: Rs. ${fromTotal.toLocaleString()} | Ref: TRF-${fromSaleId})\n*To:* ${toCust.name} (Debit: Rs. ${toTotal.toLocaleString()} | Ref: TRF-${toSaleId})\n*Rate Difference:* Rs. ${(toTotal - fromTotal).toLocaleString()}\n${cleanVehicle ? `*Vehicle:* ${cleanVehicle}\n` : ''}${cleanNote ? `*Note:* ${cleanNote}\n` : ''}\n*Items:*\n${parsedItems.map((it, i) => `${i + 1}. ${it.product_name} (Qty: ${it.qty}) — From @ Rs.${it.from_rate} | To @ Rs.${it.to_rate}`).join('\n')}`;

      (async () => {
        if (fromPhones) await sendWhatsAppMessage(fromPhones, fromMsg);
        if (toPhones) await sendWhatsAppMessage(toPhones, toMsg);
        if (adminPhone) await sendWhatsAppMessage(adminPhone, adminMsg);
      })().catch((waErr) => console.error('Customer transfer WhatsApp failed:', waErr.message));
    }

    res.json({
      success: true,
      fromSaleId,
      toSaleId,
      fromTotal,
      toTotal,
      difference: Math.round((toTotal - fromTotal) * 100) / 100,
      newFromBalance,
      newToBalance
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Customer-to-Customer Transfer Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// Receive Stock from Customer (adds to product stock + credits customer ledger)
exports.receiveStockFromCustomer = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { customer_id, product_id, qty, rate, receive_date, notes } = req.body;
    const pQty = parseFloat(qty);
    const pRate = parseFloat(rate);
    if (!customer_id || !product_id || isNaN(pQty) || pQty <= 0 || isNaN(pRate) || pRate < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Valid customer, product, quantity, and rate are required.' });
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1', [customer_id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const cust = custRes.rows[0];

    const prodRes = await client.query('SELECT * FROM products WHERE id = $1', [product_id]);
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    const prod = prodRes.rows[0];

    const total = Math.round(pQty * pRate * 100) / 100;
    const ts = resolveEntryTimestamp(receive_date);
    const itemsJson = [{
      product_id: prod.id,
      name: `${prod.brand ? prod.brand + ' ' : ''}${prod.name}${notes ? ` (${notes})` : ''}`,
      qty: pQty,
      rate: pRate,
      price: pRate,
      subtotal: -total
    }];

    const saleRes = await client.query(
      `INSERT INTO sales (
        customer_id, customer_name, customer_phone, customer_address,
        total_amount, discount, delivery_charges, net_amount, paid_amount, balance_amount,
        payment_type, items, sale_type, status, user_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,0,0,$6,0,$7,$8,$9,$10,'Returned',$11,COALESCE($12::timestamp, CURRENT_TIMESTAMP))
      RETURNING id`,
      [
        cust.id, cust.name, cust.phone || '', cust.address || '',
        -total, -total, -total,
        'Stock Received', JSON.stringify(itemsJson),
        cust.module_type || 'Wholesale', req.user.id, ts
      ]
    );
    const saleId = saleRes.rows[0].id;

    await client.query(
      'INSERT INTO sale_items (sale_id, product_id, product_name, qty, rate, subtotal) VALUES ($1,$2,$3,$4,$5,$6)',
      [saleId, prod.id, prod.name, -pQty, pRate, -total]
    );

    await client.query('UPDATE products SET stock_quantity = COALESCE(stock_quantity, 0) + $1 WHERE id = $2', [pQty, prod.id]);
    await client.query('UPDATE customers SET balance = COALESCE(balance, 0) - $1 WHERE id = $2', [total, cust.id]);

    await client.query('COMMIT');
    res.json({ success: true, saleId, total });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};
