import React, { useState, useEffect, useMemo } from 'react';
import { ArrowRightLeft, Plus, Trash2, X, Package, Truck, FileText, CheckCircle2 } from 'lucide-react';
import DateInput from './DateInput';

const API_BASE_URL = process.env.REACT_APP_API_URL
  ? `${process.env.REACT_APP_API_URL}/api`
  : 'https://erp-backend-3rf8.onrender.com/api';

const makeEmptyItem = () => ({
  product_id: '',
  product_name: '',
  qty: '',
  from_rate: '',
  to_rate: ''
});

const formatProductLabel = (brand, name) => {
  const b = (brand || '').trim();
  const n = (name || '').trim();
  if (!b || b === 'undefined') return n;
  if (!n) return b;
  if (n.toLowerCase().includes(b.toLowerCase())) return n;
  if (b.toLowerCase().includes(n.toLowerCase())) return b;
  return `${b} ${n}`;
};

export default function CustomerTransferModal({
  visible,
  onClose,
  customers = [],
  initialFromCustomer = null,
  activeModule = 'Wholesale',
  onSuccess
}) {
  const [fromCustomerId, setFromCustomerId] = useState('');
  const [toCustomerId, setToCustomerId] = useState('');
  const [transferDate, setTransferDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [sendWhatsApp, setSendWhatsApp] = useState(true);
  const [items, setItems] = useState([makeEmptyItem()]);
  const [products, setProducts] = useState([]);
  const [recentSoldProducts, setRecentSoldProducts] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  // Reset form when modal opens
  useEffect(() => {
    if (!visible) return;
    setFromCustomerId(initialFromCustomer?.id ? String(initialFromCustomer.id) : '');
    setToCustomerId('');
    setTransferDate(new Date().toLocaleDateString('en-CA'));
    setVehicleNumber('');
    setNotes('');
    setSendWhatsApp(true);
    setItems([makeEmptyItem()]);
    setRecentSoldProducts([]);

    const fetchProducts = async () => {
      try {
        const token = localStorage.getItem('token') || sessionStorage.getItem('token');
        const query = activeModule && activeModule !== 'All' ? `?type=${encodeURIComponent(activeModule)}` : '';
        const res = await fetch(`${API_BASE_URL}/products${query}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        setProducts(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error('Transfer modal product fetch failed:', err);
        setProducts([]);
      }
    };
    fetchProducts();
  }, [visible, initialFromCustomer?.id, activeModule]);

  // Load previously sold products for the selected From-Customer so user can quick-pick with last rate
  useEffect(() => {
    if (!visible || !fromCustomerId) {
      setRecentSoldProducts([]);
      return;
    }
    let cancelled = false;
    const loadFromHistory = async () => {
      try {
        const token = localStorage.getItem('token') || sessionStorage.getItem('token');
        const res = await fetch(`${API_BASE_URL}/sales/ledger/${fromCustomerId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (cancelled || !Array.isArray(data)) return;

        const map = new Map();
        for (const row of data) {
          if (parseFloat(row.net_amount || 0) <= 0) continue;
          let rowItems = [];
          try {
            rowItems = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []);
          } catch (_) {
            rowItems = [];
          }
          for (const it of rowItems) {
            const cleanName = String(it.name || it.product_name || '').split('[Transfer')[0].trim();
            if (!cleanName) continue;
            const label = formatProductLabel(it.brand, cleanName);
            const key = `${it.product_id || ''}|${label.toLowerCase()}`;
            const rate = parseFloat(it.rate || it.price || 0);
            const qty = Math.abs(parseFloat(it.qty || 0));
            if (!map.has(key)) {
              map.set(key, {
                product_id: it.product_id || '',
                product_name: label,
                last_rate: isNaN(rate) ? '' : rate,
                total_qty: qty
              });
            } else {
              const existing = map.get(key);
              existing.total_qty += qty;
            }
          }
        }
        setRecentSoldProducts(Array.from(map.values()).slice(0, 10));
      } catch (err) {
        console.error('From-customer history load failed:', err);
      }
    };
    loadFromHistory();
    return () => { cancelled = true; };
  }, [visible, fromCustomerId]);

  const fromCustomer = useMemo(
    () => customers.find((c) => String(c.id) === String(fromCustomerId)) || null,
    [customers, fromCustomerId]
  );

  const toCustomer = useMemo(
    () => customers.find((c) => String(c.id) === String(toCustomerId)) || null,
    [customers, toCustomerId]
  );

  const { fromTotal, toTotal } = useMemo(() => {
    return items.reduce(
      (acc, it) => {
        const q = parseFloat(it.qty) || 0;
        const fr = parseFloat(it.from_rate) || 0;
        const tr = parseFloat(it.to_rate) || 0;
        acc.fromTotal += q * fr;
        acc.toTotal += q * tr;
        return acc;
      },
      { fromTotal: 0, toTotal: 0 }
    );
  }, [items]);

  const rateDiff = toTotal - fromTotal;

  const updateItem = (idx, patch) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const handleProductSelect = (idx, prodIdVal) => {
    const matched = products.find((p) => String(p.id) === String(prodIdVal));
    if (!matched) {
      updateItem(idx, { product_id: '', product_name: '' });
      return;
    }
    const label = formatProductLabel(matched.brand, matched.name);
    const defaultPrice = parseFloat(matched.price || matched.cost_price || 0) || '';
    updateItem(idx, {
      product_id: String(matched.id),
      product_name: label,
      from_rate: items[idx].from_rate !== '' ? items[idx].from_rate : defaultPrice,
      to_rate: items[idx].to_rate !== '' ? items[idx].to_rate : defaultPrice
    });
  };

  const handleQuickAddSoldProduct = (soldProd) => {
    setItems((prev) => {
      const emptyIdx = prev.findIndex((r) => !r.product_name && !r.qty);
      const newRow = {
        product_id: soldProd.product_id ? String(soldProd.product_id) : '',
        product_name: soldProd.product_name,
        qty: '',
        from_rate: soldProd.last_rate !== '' ? String(soldProd.last_rate) : '',
        to_rate: soldProd.last_rate !== '' ? String(soldProd.last_rate) : ''
      };
      if (emptyIdx >= 0) {
        return prev.map((r, i) => (i === emptyIdx ? newRow : r));
      }
      return [...prev, newRow];
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!fromCustomerId || !toCustomerId) {
      return alert('Dono customers (From aur To) select karein.');
    }
    if (String(fromCustomerId) === String(toCustomerId)) {
      return alert('From Customer aur To Customer alag alag hone chahiye.');
    }

    const validItems = items.filter((it) => it.product_name.trim() && parseFloat(it.qty) > 0);
    if (validItems.length === 0) {
      return alert('Kam az kam ek product aur valid quantity (> 0) enter karein.');
    }
    for (const it of validItems) {
      if (it.from_rate === '' || isNaN(parseFloat(it.from_rate)) || parseFloat(it.from_rate) < 0) {
        return alert(`"${it.product_name}" ka From Rate (jis se liya) enter karein.`);
      }
      if (it.to_rate === '' || isNaN(parseFloat(it.to_rate)) || parseFloat(it.to_rate) < 0) {
        return alert(`"${it.product_name}" ka To Rate (jis ko diya) enter karein.`);
      }
    }

    setSubmitting(true);
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const res = await fetch(`${API_BASE_URL}/sales/customer-transfer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          from_customer_id: Number(fromCustomerId),
          to_customer_id: Number(toCustomerId),
          transfer_date: transferDate,
          vehicle_number: vehicleNumber.trim(),
          notes: notes.trim(),
          module_type: activeModule && activeModule !== 'All' ? activeModule : undefined,
          send_whatsapp: sendWhatsApp,
          items: validItems.map((it) => ({
            product_id: it.product_id ? Number(it.product_id) : null,
            product_name: it.product_name.trim(),
            qty: parseFloat(it.qty),
            from_rate: parseFloat(it.from_rate),
            to_rate: parseFloat(it.to_rate)
          }))
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.error || 'Transfer save nahi ho saka.');
        return;
      }

      alert(
        `Transfer Complete!\n\n` +
        `From: ${fromCustomer?.name} (Credit: Rs. ${Math.round(data.fromTotal).toLocaleString()} | Ref: TRF-${data.fromSaleId})\n` +
        `To: ${toCustomer?.name} (Debit: Rs. ${Math.round(data.toTotal).toLocaleString()} | Ref: TRF-${data.toSaleId})`
      );
      if (onSuccess) onSuccess(data);
      onClose();
    } catch (err) {
      console.error('Transfer submit error:', err);
      alert('Network error. Dobara koshish karein.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!visible) return null;

  const fromOldBal = parseFloat(fromCustomer?.balance || 0);
  const fromNewBal = fromOldBal - fromTotal;
  const toOldBal = parseFloat(toCustomer?.balance || 0);
  const toNewBal = toOldBal + toTotal;

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1300 }}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '880px', width: '96%', maxHeight: '92vh', overflowY: 'auto', borderRadius: '18px' }}
      >
        <div className="modal-header" style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)', color: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ArrowRightLeft size={22} color="#ffffff" />
            <div>
              <h3 style={{ margin: 0, color: '#ffffff', fontSize: '1.1rem' }}>Customer-to-Customer Product Transfer</h3>
              <div style={{ fontSize: '0.76rem', color: 'rgba(255,255,255,0.88)', marginTop: '2px' }}>
                Ek customer ke ledger se maal nikal kar doosre customer ke ledger mein alag-alag price par dalen (Godown stock change nahi hoga)
              </div>
            </div>
          </div>
          <button className="modal-close" onClick={onClose} style={{ color: '#ffffff' }}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="custom-form" style={{ padding: '20px' }}>
          {/* Row 1: From Customer & To Customer */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px', marginBottom: '14px' }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label style={{ fontWeight: 700, color: '#15803d', fontSize: '0.84rem', marginBottom: '5px', display: 'block' }}>
                From Customer (Jis se Maal Lena hai — Credit / Minus) *
              </label>
              <select
                required
                value={fromCustomerId}
                onChange={(e) => {
                  setFromCustomerId(e.target.value);
                  if (String(e.target.value) === String(toCustomerId)) setToCustomerId('');
                }}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1.5px solid #86efac', background: '#f0fdf4', fontWeight: 600 }}
              >
                <option value="">-- Select Source Customer --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''} — Bal: Rs. {Math.round(Math.abs(parseFloat(c.balance || 0))).toLocaleString()} {parseFloat(c.balance || 0) > 0 ? 'Dr' : parseFloat(c.balance || 0) < 0 ? 'Cr' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label style={{ fontWeight: 700, color: '#b91c1c', fontSize: '0.84rem', marginBottom: '5px', display: 'block' }}>
                To Customer (Jis ko Maal Dena hai — Debit / Plus) *
              </label>
              <select
                required
                value={toCustomerId}
                onChange={(e) => setToCustomerId(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1.5px solid #fca5a5', background: '#fef2f2', fontWeight: 600 }}
              >
                <option value="">-- Select Receiving Customer --</option>
                {customers
                  .filter((c) => String(c.id) !== String(fromCustomerId))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''} — Bal: Rs. {Math.round(Math.abs(parseFloat(c.balance || 0))).toLocaleString()} {parseFloat(c.balance || 0) > 0 ? 'Dr' : parseFloat(c.balance || 0) < 0 ? 'Cr' : ''}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* Quick-Pick Previously Bought Products from Source Customer */}
          {recentSoldProducts.length > 0 && (
            <div style={{ marginBottom: '14px', padding: '10px 12px', borderRadius: '10px', background: '#f5f3ff', border: '1px dashed #c4b5fd' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#5b21b6', marginBottom: '6px' }}>
                ⚡ {fromCustomer?.name} ko pehle sale kiye gaye products (click kar ke quick-add karein):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {recentSoldProducts.map((sp, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleQuickAddSoldProduct(sp)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '999px',
                      border: '1px solid #a78bfa',
                      background: '#ffffff',
                      color: '#4c1d95',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Package size={12} /> {sp.product_name}
                    {sp.last_rate !== '' && <span style={{ color: '#6d28d9' }}>@ Rs. {Number(sp.last_rate).toLocaleString()}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Row 2: Transfer Date, Vehicle No, Note */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '16px' }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '4px' }}>Transfer Date *</label>
              <DateInput
                required
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
              />
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '4px' }}>Vehicle No (Optional)</label>
              <div className="input-wrapper">
                <Truck size={16} />
                <input
                  type="text"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="e.g. LET-1234"
                />
              </div>
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '4px' }}>Description / Site Note (Optional)</label>
              <div className="input-wrapper">
                <FileText size={16} />
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Site A to Site B"
                />
              </div>
            </div>
          </div>

          {/* Products & Separate Rates Table */}
          <div style={{ border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden', marginBottom: '16px' }}>
            <div style={{ background: '#f8fafc', padding: '10px 14px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.86rem', color: '#1e293b' }}>Products & Separate From / To Prices</strong>
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, makeEmptyItem()])}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 11px',
                  borderRadius: '7px',
                  border: '1px solid #c7d2fe',
                  background: '#eef2ff',
                  color: '#4338ca',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  cursor: 'pointer'
                }}
              >
                <Plus size={14} /> Add Product
              </button>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', color: '#475569' }}>
                    <th style={{ padding: '8px 10px', textAlign: 'left', minWidth: '210px' }}>Product *</th>
                    <th style={{ padding: '8px 6px', textAlign: 'center', width: '82px' }}>Qty *</th>
                    <th style={{ padding: '8px 6px', textAlign: 'right', width: '125px', color: '#15803d' }}>From Rate (Liya) *</th>
                    <th style={{ padding: '8px 6px', textAlign: 'right', width: '125px', color: '#b91c1c' }}>To Rate (Diya) *</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right', width: '105px', color: '#15803d' }}>From Total (Cr)</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right', width: '105px', color: '#b91c1c' }}>To Total (Dr)</th>
                    <th style={{ padding: '8px 6px', width: '38px' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row, idx) => {
                    const q = parseFloat(row.qty) || 0;
                    const fr = parseFloat(row.from_rate) || 0;
                    const tr = parseFloat(row.to_rate) || 0;
                    return (
                      <tr key={idx} style={{ borderTop: '1px solid #e2e8f0' }}>
                        <td style={{ padding: '8px 10px' }}>
                          <select
                            value={row.product_id}
                            onChange={(e) => handleProductSelect(idx, e.target.value)}
                            style={{ width: '100%', padding: '7px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', marginBottom: '4px', fontSize: '0.82rem' }}
                          >
                            <option value="">-- Select Product (or type below) --</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {formatProductLabel(p.brand, p.name)} (Rs. {parseFloat(p.price || 0).toLocaleString()})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            required
                            value={row.product_name}
                            onChange={(e) => updateItem(idx, { product_name: e.target.value })}
                            placeholder="Product name"
                            style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}
                          />
                        </td>
                        <td style={{ padding: '8px 6px', verticalAlign: 'top' }}>
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            required
                            value={row.qty}
                            onChange={(e) => updateItem(idx, { qty: e.target.value })}
                            placeholder="0"
                            style={{ width: '100%', padding: '8px 6px', borderRadius: '6px', border: '1px solid #cbd5e1', textAlign: 'center', fontWeight: 700 }}
                          />
                        </td>
                        <td style={{ padding: '8px 6px', verticalAlign: 'top' }}>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            required
                            value={row.from_rate}
                            onChange={(e) => updateItem(idx, { from_rate: e.target.value })}
                            placeholder="Rate (Rs)"
                            style={{ width: '100%', padding: '8px 6px', borderRadius: '6px', border: '1.5px solid #86efac', background: '#f0fdf4', textAlign: 'right', fontWeight: 700, color: '#166534' }}
                          />
                        </td>
                        <td style={{ padding: '8px 6px', verticalAlign: 'top' }}>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            required
                            value={row.to_rate}
                            onChange={(e) => updateItem(idx, { to_rate: e.target.value })}
                            placeholder="Rate (Rs)"
                            style={{ width: '100%', padding: '8px 6px', borderRadius: '6px', border: '1.5px solid #fca5a5', background: '#fef2f2', textAlign: 'right', fontWeight: 700, color: '#991b1b' }}
                          />
                        </td>
                        <td style={{ padding: '14px 8px', verticalAlign: 'top', textAlign: 'right', fontWeight: 800, color: '#15803d' }}>
                          Rs. {Math.round(q * fr).toLocaleString()}
                        </td>
                        <td style={{ padding: '14px 8px', verticalAlign: 'top', textAlign: 'right', fontWeight: 800, color: '#dc2626' }}>
                          Rs. {Math.round(q * tr).toLocaleString()}
                        </td>
                        <td style={{ padding: '10px 6px', verticalAlign: 'top', textAlign: 'center' }}>
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                              style={{ background: '#fee2e2', border: 'none', color: '#dc2626', borderRadius: '6px', padding: '5px', cursor: 'pointer' }}
                              title="Remove item"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Impact Summary */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '16px' }}>
            <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '10px', padding: '12px' }}>
              <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#166534', textTransform: 'uppercase' }}>
                From: {fromCustomer?.name || 'Source Customer'} (Credit)
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#15803d', marginTop: '3px' }}>
                - Rs. {Math.round(fromTotal).toLocaleString()}
              </div>
              {fromCustomer && (
                <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '4px' }}>
                  Balance: Rs. {Math.round(Math.abs(fromOldBal)).toLocaleString()} {fromOldBal > 0 ? 'Dr' : fromOldBal < 0 ? 'Cr' : ''} → <strong>Rs. {Math.round(Math.abs(fromNewBal)).toLocaleString()} {fromNewBal > 0 ? 'Dr' : fromNewBal < 0 ? 'Cr' : ''}</strong>
                </div>
              )}
            </div>

            <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '10px', padding: '12px' }}>
              <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#991b1b', textTransform: 'uppercase' }}>
                To: {toCustomer?.name || 'Receiving Customer'} (Debit)
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#dc2626', marginTop: '3px' }}>
                + Rs. {Math.round(toTotal).toLocaleString()}
              </div>
              {toCustomer && (
                <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '4px' }}>
                  Balance: Rs. {Math.round(Math.abs(toOldBal)).toLocaleString()} {toOldBal > 0 ? 'Dr' : toOldBal < 0 ? 'Cr' : ''} → <strong>Rs. {Math.round(Math.abs(toNewBal)).toLocaleString()} {toNewBal > 0 ? 'Dr' : toNewBal < 0 ? 'Cr' : ''}</strong>
                </div>
              )}
            </div>

            <div style={{ background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: '10px', padding: '12px' }}>
              <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#3730a3', textTransform: 'uppercase' }}>
                Price Difference (Margin)
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: rateDiff >= 0 ? '#4338ca' : '#b45309', marginTop: '3px' }}>
                {rateDiff >= 0 ? '+' : '-'} Rs. {Math.round(Math.abs(rateDiff)).toLocaleString()}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '4px' }}>
                Godown stock bilkul change nahi hoga
              </div>
            </div>
          </div>

          {/* WhatsApp Toggle & Actions */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', paddingTop: '10px', borderTop: '1px solid #e2e8f0' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
              <input
                type="checkbox"
                checked={sendWhatsApp}
                onChange={(e) => setSendWhatsApp(e.target.checked)}
                style={{ width: '16px', height: '16px', accentColor: '#16a34a' }}
              />
              Dono customers aur Admin ko WhatsApp notification bhejein
            </label>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={submitting}
                style={{ background: '#4f46e5', borderColor: '#4f46e5', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <CheckCircle2 size={16} /> {submitting ? 'Transferring...' : 'Confirm Transfer'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
