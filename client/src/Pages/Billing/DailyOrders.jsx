// DYNAMIC API PATCH
const API_BASE_URL = process.env.REACT_APP_API_URL ? `${process.env.REACT_APP_API_URL}/api` : 'https://erp-backend-3rf8.onrender.com/api';

import React, { useState, useEffect, useContext, useMemo } from "react";
import {
  ClipboardList, Plus, Search, CheckCircle2, Clock, Truck, User, Phone,
  MapPin, Printer, X, Pencil, Trash2, Users as UsersIcon, Package, RotateCcw, Check
} from "lucide-react";
import { DataTable } from 'primereact/datatable';
import { Column } from 'primereact/column';
import { Dropdown } from 'primereact/dropdown';
import { AuthContext } from "../../context/AuthContext";
import DateInput from "../../components/DateInput";
import { formatDate, formatDateTime } from "../../utils/dateUtils";
import "../../Styles/ModulePages.scss";

const ORDERS_API = `${API_BASE_URL}/daily-orders`;
const CUSTOMERS_API = `${API_BASE_URL}/customers`;
const PRODUCTS_API = `${API_BASE_URL}/products`;
const TRANSPORT_API = `${API_BASE_URL}/transport`;

const getTodayIso = () => new Date().toLocaleDateString('en-CA');

const toYmd = (dVal) => {
  if (!dVal) return '';
  if (typeof dVal === 'string') {
    const trimmed = dVal.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  const d = new Date(dVal);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA');
};

const emptyOrderForm = () => ({
  customer_mode: 'existing', // 'existing' | 'custom'
  customer_id: '',
  customer_name: '',
  customer_phone: '',
  customer_address: '',
  order_date: getTodayIso(),
  product_details: '',
  quantity: '',
  vehicle_number: '',
  notes: '',
  status: 'Pending'
});

export default function DailyOrders() {
  const { user } = useContext(AuthContext);
  const isAdmin = user?.role === 'admin';

  const [activeCounter, setActiveCounter] = useState(() => {
    if (user?.role === 'admin') return 'All';
    if (user?.module_type === 'Retail 1') return 'Retail 1';
    return 'Wholesale';
  });

  useEffect(() => {
    if (user?.role === 'admin') {
      setActiveCounter((prev) => prev || 'All');
    } else if (user?.module_type && user.module_type !== 'Wholesale & Retail 1') {
      setActiveCounter(user.module_type);
    }
  }, [user?.role, user?.module_type]);

  useEffect(() => {
    const token = localStorage.getItem('token') || sessionStorage.getItem('token');
    const url = activeCounter && activeCounter !== 'All'
      ? `${CUSTOMERS_API}?type=${encodeURIComponent(activeCounter)}`
      : CUSTOMERS_API;
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : [])
      .then(data => {
        if (Array.isArray(data)) {
          const filtered = activeCounter && activeCounter !== 'All'
            ? data.filter(c => (c.module_type || 'Wholesale') === activeCounter)
            : data;
          setCustomers(filtered);
        }
      })
      .catch(() => {});
  }, [activeCounter]);

  const [viewTab, setViewTab] = useState('orders'); // 'orders' | 'customers'
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Filters
  const [dateFilter, setDateFilter] = useState('today'); // 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom'
  const [customFrom, setCustomFrom] = useState(getTodayIso);
  const [customTo, setCustomTo] = useState(getTodayIso);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'Pending' | 'Delivered'
  const [search, setSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState(emptyOrderForm);
  const [formError, setFormError] = useState('');
  const [quickPickProductId, setQuickPickProductId] = useState('');
  const [quickPickQty, setQuickPickQty] = useState('');

  const fetchAllData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const headers = { Authorization: `Bearer ${token}` };
      const counterQuery = isAdmin
        ? (activeCounter && activeCounter !== 'All' ? `?type=${encodeURIComponent(activeCounter)}` : '')
        : `?type=${encodeURIComponent(user?.module_type || 'Retail 1')}`;

      const [ordRes, custRes, prodRes, vehRes] = await Promise.all([
        fetch(`${ORDERS_API}${counterQuery}`, { headers }),
        fetch(`${CUSTOMERS_API}${counterQuery}`, { headers }),
        fetch(`${PRODUCTS_API}${counterQuery}`, { headers }),
        fetch(`${TRANSPORT_API}${counterQuery}`, { headers })
      ]);

      const [ordData, custData, prodData, vehData] = await Promise.all([
        ordRes.ok ? ordRes.json() : [],
        custRes.ok ? custRes.json() : [],
        prodRes.ok ? prodRes.json() : [],
        vehRes.ok ? vehRes.json() : []
      ]);

      setOrders(Array.isArray(ordData) ? ordData : []);
      setCustomers(
        (Array.isArray(custData) ? custData : []).filter((c) => {
          if (isAdmin && activeCounter === 'All') {
            const mod = (c.module_type || 'Wholesale').trim();
            return mod !== 'Retail 2' && mod !== 'Retail 3';
          }
          return true;
        })
      );
      setProducts(Array.isArray(prodData) ? prodData : []);
      setVehicles((Array.isArray(vehData) ? vehData : []).filter((v) => !v.is_deleted));
    } catch (err) {
      console.error('Daily Orders fetch error:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllData(false);
    const handleSync = () => {
      if (!document.hidden) fetchAllData(true);
    };
    window.addEventListener('erp:db-sync', handleSync);
    document.addEventListener('visibilitychange', handleSync);
    return () => {
      window.removeEventListener('erp:db-sync', handleSync);
      document.removeEventListener('visibilitychange', handleSync);
    };
  }, [activeCounter, isAdmin, user?.module_type]);

  // Date-filtered orders (before status & search filters)
  const dateFilteredOrders = useMemo(() => {
    const todayStr = getTodayIso();
    const today = new Date();

    const getOrderYmd = (o) => toYmd(o?.order_date);

    if (dateFilter === 'all') return orders;

    return orders.filter((o) => {
      const ymd = getOrderYmd(o);
      if (!ymd) return false;
      if (dateFilter === 'today') return ymd === todayStr;
      if (dateFilter === 'yesterday') {
        const y = new Date(today);
        y.setDate(today.getDate() - 1);
        return ymd === y.toLocaleDateString('en-CA');
      }
      if (dateFilter === 'week') {
        const w = new Date(today);
        w.setDate(today.getDate() - 7);
        return ymd >= w.toLocaleDateString('en-CA') && ymd <= todayStr;
      }
      if (dateFilter === 'month') {
        const mStart = new Date(today.getFullYear(), today.getMonth(), 1).toLocaleDateString('en-CA');
        return ymd >= mStart && ymd <= todayStr;
      }
      if (dateFilter === 'custom' && customFrom && customTo) {
        return ymd >= customFrom && ymd <= customTo;
      }
      return true;
    });
  }, [orders, dateFilter, customFrom, customTo]);

  const pendingCount = useMemo(
    () => dateFilteredOrders.filter((o) => o.status !== 'Delivered').length,
    [dateFilteredOrders]
  );

  const deliveredCount = useMemo(
    () => dateFilteredOrders.filter((o) => o.status === 'Delivered').length,
    [dateFilteredOrders]
  );

  const visibleOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dateFilteredOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (o.customer_name || '').toLowerCase().includes(q) ||
        (o.display_phone || o.customer_phone || '').toLowerCase().includes(q) ||
        (o.display_address || o.customer_address || '').toLowerCase().includes(q) ||
        (o.product_details || '').toLowerCase().includes(q) ||
        (o.vehicle_number || '').toLowerCase().includes(q) ||
        (o.notes || '').toLowerCase().includes(q) ||
        String(o.id || '').includes(q)
      );
    });
  }, [dateFilteredOrders, statusFilter, search]);

  // Map today's orders by customer_id so All Customers view shows today's Pending/Delivered status live
  const todayStr = getTodayIso();
  const todayCustomerOrderMap = useMemo(() => {
    const map = new Map();
    for (const o of orders) {
      const ymd = toYmd(o.order_date);
      if (ymd !== todayStr || !o.customer_id) continue;
      if (!map.has(o.customer_id)) {
        map.set(o.customer_id, []);
      }
      map.get(o.customer_id).push(o);
    }
    return map;
  }, [orders, todayStr]);

  const enrichedCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers
      .map((c) => {
        const list = todayCustomerOrderMap.get(c.id) || [];
        const hasPending = list.some((o) => o.status !== 'Delivered');
        const hasDelivered = list.length > 0 && !hasPending;
        return {
          ...c,
          todayOrders: list,
          todayStatus: hasPending ? 'Pending' : hasDelivered ? 'Delivered' : 'None'
        };
      })
      .filter((c) => {
        if (!q) return true;
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.phone2 || '').toLowerCase().includes(q) ||
          (c.address || '').toLowerCase().includes(q) ||
          (c.cnic || '').toLowerCase().includes(q)
        );
      });
  }, [customers, todayCustomerOrderMap, customerSearch]);

  const openAddModal = (presetCustomer = null) => {
    setEditId(null);
    setFormError('');
    setQuickPickProductId('');
    setQuickPickQty('');
    if (presetCustomer && presetCustomer.id) {
      setForm({
        ...emptyOrderForm(),
        customer_mode: 'existing',
        customer_id: presetCustomer.id,
        customer_name: presetCustomer.name || '',
        customer_phone: presetCustomer.phone || '',
        customer_address: presetCustomer.address || ''
      });
    } else {
      setForm(emptyOrderForm());
    }
    setShowModal(true);
  };

  const openEditModal = (order) => {
    setEditId(order.id);
    setFormError('');
    setQuickPickProductId('');
    setQuickPickQty('');
    setForm({
      customer_mode: order.customer_id ? 'existing' : 'custom',
      customer_id: order.customer_id || '',
      customer_name: order.customer_name || '',
      customer_phone: order.display_phone || order.customer_phone || '',
      customer_address: order.display_address || order.customer_address || '',
      order_date: toYmd(order.order_date) || getTodayIso(),
      product_details: order.product_details || '',
      quantity: order.quantity && parseFloat(order.quantity) > 0 ? String(order.quantity) : '',
      vehicle_number: order.vehicle_number || '',
      notes: order.notes || '',
      status: order.status === 'Delivered' ? 'Delivered' : 'Pending'
    });
    setShowModal(true);
  };

  const handleSelectExistingCustomer = (custId) => {
    const found = customers.find((c) => Number(c.id) === Number(custId));
    if (found) {
      setForm((prev) => ({
        ...prev,
        customer_id: found.id,
        customer_name: found.name || '',
        customer_phone: found.phone || '',
        customer_address: found.address || ''
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        customer_id: '',
        customer_name: '',
        customer_phone: '',
        customer_address: ''
      }));
    }
  };

  const handleAppendQuickProduct = () => {
    if (!quickPickProductId) return;
    const prod = products.find((p) => String(p.id) === String(quickPickProductId));
    if (!prod) return;
    const prodLabel = [prod.brand, prod.name].filter(Boolean).join(' ').trim();
    const qtyVal = parseFloat(quickPickQty);
    const snippet = !isNaN(qtyVal) && qtyVal > 0
      ? `${qtyVal} ${prod.unit || ''} ${prodLabel}`.replace(/\s+/g, ' ').trim()
      : prodLabel;

    setForm((prev) => {
      const nextDetails = prev.product_details.trim()
        ? `${prev.product_details.trim()}, ${snippet}`
        : snippet;
      const curQty = parseFloat(prev.quantity) || 0;
      const nextQty = !isNaN(qtyVal) && qtyVal > 0 ? String(curQty + qtyVal) : prev.quantity;
      return { ...prev, product_details: nextDetails, quantity: nextQty };
    });
    setQuickPickProductId('');
    setQuickPickQty('');
  };

  const handleSaveOrder = async (e) => {
    e.preventDefault();
    setFormError('');

    // Auto-include unclicked Quick Add Product selection so nothing is lost on Save
    let finalProductDetails = form.product_details.trim();
    let finalQuantity = form.quantity;
    if (quickPickProductId) {
      const prod = products.find((p) => String(p.id) === String(quickPickProductId));
      if (prod) {
        const prodLabel = [prod.brand, prod.name].filter(Boolean).join(' ').trim();
        const qtyVal = parseFloat(quickPickQty);
        const snippet = !isNaN(qtyVal) && qtyVal > 0
          ? `${qtyVal} ${prod.unit || ''} ${prodLabel}`.replace(/\s+/g, ' ').trim()
          : prodLabel;
        finalProductDetails = finalProductDetails ? `${finalProductDetails}, ${snippet}` : snippet;
        if (!isNaN(qtyVal) && qtyVal > 0) {
          finalQuantity = String((parseFloat(finalQuantity) || 0) + qtyVal);
        }
      }
    }

    if (!form.customer_name.trim()) {
      setFormError('Please select a customer from the list (ya New/Walk-in Name par click kar ke naam likhein).');
      return;
    }
    if (!finalProductDetails) {
      setFormError('Please enter Order / Mal Details (ya upar se product select karein).');
      return;
    }

    setSaving(true);
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const url = editId ? `${ORDERS_API}/${editId}` : ORDERS_API;
      const method = editId ? 'PUT' : 'POST';
      const targetOrderDate = form.order_date || getTodayIso();

      const payload = {
        customer_id: form.customer_mode === 'existing' && form.customer_id ? Number(form.customer_id) : null,
        customer_name: form.customer_name.trim(),
        customer_phone: form.customer_phone.trim(),
        customer_address: form.customer_address.trim(),
        order_date: targetOrderDate,
        product_details: finalProductDetails,
        quantity: parseFloat(finalQuantity) || 0,
        vehicle_number: form.vehicle_number.trim(),
        notes: form.notes.trim(),
        status: form.status,
        module_type: isAdmin
          ? (activeCounter && activeCounter !== 'All' ? activeCounter : 'Wholesale')
          : (user?.module_type || 'Retail 1')
      };

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || data.msg || 'Order save nahi ho saka.');
        return;
      }

      setShowModal(false);
      setQuickPickProductId('');
      setQuickPickQty('');
      setViewTab('orders');
      setStatusFilter('all');

      // If user picked a non-today date while Today filter is active, switch filter so the saved order stays visible
      if (dateFilter === 'today' && targetOrderDate !== getTodayIso()) {
        setDateFilter('custom');
        setCustomFrom(targetOrderDate);
        setCustomTo(targetOrderDate);
      }

      await fetchAllData(true);
    } catch (err) {
      console.error('Save order failed:', err);
      setFormError('Network error — server se connection nahi ho saka. Dobara koshish karein.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (order, targetStatus = null) => {
    const nextStatus = targetStatus || (order.status === 'Delivered' ? 'Pending' : 'Delivered');
    // Optimistic update for instant row color shift
    setOrders((prev) =>
      prev.map((row) => (row.id === order.id ? { ...row, status: nextStatus } : row))
    );
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const res = await fetch(`${ORDERS_API}/${order.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: nextStatus })
      });
      if (!res.ok) {
        await fetchAllData(true);
        return;
      }
      await fetchAllData(true);
    } catch (err) {
      console.error('Status update failed:', err);
      await fetchAllData(true);
    }
  };

  const handleDeleteOrder = async (order) => {
    if (!window.confirm(`Delete order for ${order.customer_name}?`)) return;
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const res = await fetch(`${ORDERS_API}/${order.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        await fetchAllData(true);
      } else {
        const data = await res.json();
        alert(data.error || 'Delete failed.');
      }
    } catch (err) {
      console.error('Delete order error:', err);
    }
  };

  const customerDropdownOptions = useMemo(
    () =>
      customers.map((c) => ({
        label: `${c.name}${c.phone ? ` (${c.phone})` : ''}`,
        value: c.id,
        name: c.name,
        phone: c.phone,
        address: c.address
      })),
    [customers]
  );

  return (
    <div className="module-page">
      <div className="no-print">
        {/* Header */}
        <div className="module-header">
          <div className="module-title">
            <div className="module-icon" style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)', color: '#ffffff' }}>
              <ClipboardList size={26} />
            </div>
            <div>
              <h1>Daily Order Tracker</h1>
              <p>Aaj ke tamam customer orders — Delivered (Green) aur Pending (Amber) alag color mein</p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => window.print()}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 15px' }}
            >
              <Printer size={17} /> Print List
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => openAddModal(null)}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Plus size={18} /> Add Daily Order
            </button>
          </div>
        </div>

        {/* Summary KPI Cards (Clickable Status Filters) */}
        <div className="stats-grid-pos">
          <div
            className="pos-stat-card"
            onClick={() => { setViewTab('orders'); setStatusFilter('all'); }}
            style={{
              cursor: 'pointer',
              border: statusFilter === 'all' && viewTab === 'orders' ? '2px solid #3b82f6' : '1px solid #e2e8f0'
            }}
          >
            <div className="icon blue"><ClipboardList size={24} /></div>
            <div className="info">
              <span className="label">Total Orders</span>
              <span className="value">{dateFilteredOrders.length}</span>
            </div>
          </div>

          <div
            className="pos-stat-card"
            onClick={() => { setViewTab('orders'); setStatusFilter(statusFilter === 'Pending' ? 'all' : 'Pending'); }}
            style={{
              cursor: 'pointer',
              background: '#fffbeb',
              border: statusFilter === 'Pending' ? '2px solid #ea580c' : '1px solid #fcd34d'
            }}
          >
            <div className="icon orange" style={{ background: '#fed7aa', color: '#c2410c' }}><Clock size={24} /></div>
            <div className="info">
              <span className="label" style={{ color: '#9a3412' }}>Pending Orders</span>
              <span className="value" style={{ color: '#c2410c' }}>{pendingCount}</span>
            </div>
          </div>

          <div
            className="pos-stat-card"
            onClick={() => { setViewTab('orders'); setStatusFilter(statusFilter === 'Delivered' ? 'all' : 'Delivered'); }}
            style={{
              cursor: 'pointer',
              background: '#ecfdf5',
              border: statusFilter === 'Delivered' ? '2px solid #16a34a' : '1px solid #86efac'
            }}
          >
            <div className="icon green" style={{ background: '#bbf7d0', color: '#15803d' }}><CheckCircle2 size={24} /></div>
            <div className="info">
              <span className="label" style={{ color: '#166534' }}>Delivered Orders</span>
              <span className="value" style={{ color: '#15803d' }}>{deliveredCount}</span>
            </div>
          </div>

          <div
            className="pos-stat-card"
            onClick={() => setViewTab(viewTab === 'customers' ? 'orders' : 'customers')}
            style={{
              cursor: 'pointer',
              border: viewTab === 'customers' ? '2px solid #4f46e5' : '1px solid #e2e8f0'
            }}
          >
            <div className="icon" style={{ background: '#eef2ff', color: '#4338ca' }}><UsersIcon size={24} /></div>
            <div className="info">
              <span className="label">All Saved Customers</span>
              <span className="value">{customers.length}</span>
            </div>
          </div>
        </div>

        {/* Sub-Tabs + Color Legend */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setViewTab('orders')}
              style={{
                padding: '9px 18px',
                borderRadius: '10px',
                border: viewTab === 'orders' ? '1px solid #1e293b' : '1px solid #cbd5e1',
                background: viewTab === 'orders' ? '#1e293b' : '#ffffff',
                color: viewTab === 'orders' ? '#ffffff' : '#475569',
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px'
              }}
            >
              <ClipboardList size={16} /> Orders Sheet ({visibleOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setViewTab('customers')}
              style={{
                padding: '9px 18px',
                borderRadius: '10px',
                border: viewTab === 'customers' ? '1px solid #4f46e5' : '1px solid #cbd5e1',
                background: viewTab === 'customers' ? '#4f46e5' : '#ffffff',
                color: viewTab === 'customers' ? '#ffffff' : '#475569',
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px'
              }}
            >
              <UsersIcon size={16} /> All Customers Quick Order ({customers.length})
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '0.82rem', fontWeight: 700 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#fffbeb', color: '#b45309', padding: '5px 11px', borderRadius: '999px', border: '1px solid #fbbf24' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#ea580c', display: 'inline-block' }} />
              Pending Row
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#ecfdf5', color: '#15803d', padding: '5px 11px', borderRadius: '999px', border: '1px solid #34d399' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#16a34a', display: 'inline-block' }} />
              Delivered Row
            </span>
          </div>
        </div>

        {/* TAB 1: DAILY ORDERS SHEET */}
        {viewTab === 'orders' && (
          <>
            <div className="pos-table-actions" style={{ marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div className="search-bar" style={{ flex: 1, minWidth: '230px' }}>
                <Search size={18} />
                <input
                  type="text"
                  placeholder="Search customer, product, vehicle, or phone..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { key: 'today', label: 'Today' },
                  { key: 'yesterday', label: 'Yesterday' },
                  { key: 'week', label: '7 Days' },
                  { key: 'month', label: 'Month' },
                  { key: 'all', label: 'All Time' },
                  { key: 'custom', label: 'Custom' }
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setDateFilter(f.key)}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      background: dateFilter === f.key ? '#2563eb' : '#ffffff',
                      color: dateFilter === f.key ? '#ffffff' : '#475569',
                      fontWeight: 600,
                      fontSize: '0.82rem',
                      cursor: 'pointer'
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {dateFilter === 'custom' && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <DateInput value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                  <span>→</span>
                  <DateInput value={customTo} onChange={(e) => setCustomTo(e.target.value)} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                </div>
              )}

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, fontSize: '0.84rem' }}
              >
                <option value="all">All Status</option>
                <option value="Pending">⏳ Pending Only</option>
                <option value="Delivered">✅ Delivered Only</option>
              </select>
            </div>

            <div className="module-table-container" style={{ padding: '18px', background: 'white', borderRadius: '16px', boxShadow: '0 4px 12px rgba(15,23,42,0.05)' }}>
              <DataTable
                value={visibleOrders}
                dataKey="id"
                loading={loading}
                paginator
                rows={25}
                rowsPerPageOptions={[15, 25, 50, 100]}
                responsiveLayout="scroll"
                className="p-datatable-sm"
                emptyMessage="Is date mein abhi koi order nahi hai. Upar '+ Add Daily Order' ya 'All Customers Quick Order' se add karein."
                rowClassName={(row) => (row.status === 'Delivered' ? 'do-row-delivered' : 'do-row-pending')}
              >
                <Column
                  header="Sr#"
                  body={(_, opts) => <span style={{ fontWeight: 700, color: '#64748b' }}>{opts.rowIndex + 1}</span>}
                  style={{ width: '52px', textAlign: 'center' }}
                />
                <Column
                  field="order_date"
                  header="Order Date"
                  sortable
                  body={(row) => (
                    <div style={{ fontWeight: 700, color: '#1e293b', whiteSpace: 'nowrap' }}>
                      {formatDate(row.order_date)}
                    </div>
                  )}
                  style={{ width: '105px' }}
                />
                <Column
                  field="customer_name"
                  header="Customer"
                  sortable
                  body={(row) => (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, fontSize: '0.96rem', color: '#0f172a' }}>{row.customer_name}</span>
                        {isAdmin && activeCounter === 'All' && (
                          <span style={{
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: '999px',
                            background: (row.module_type || '').toLowerCase().includes('retail') ? '#fef3c7' : '#dbeafe',
                            color: (row.module_type || '').toLowerCase().includes('retail') ? '#92400e' : '#1e40af'
                          }}>
                            {row.module_type || 'Wholesale'}
                          </span>
                        )}
                      </div>
                      {(row.display_phone || row.customer_phone) && (
                        <span style={{ fontSize: '0.78rem', color: '#475569', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Phone size={11} /> {row.display_phone || row.customer_phone}
                        </span>
                      )}
                      {(row.display_address || row.customer_address) && (
                        <span style={{ fontSize: '0.75rem', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <MapPin size={11} /> {row.display_address || row.customer_address}
                        </span>
                      )}
                    </div>
                  )}
                />
                <Column
                  field="product_details"
                  header="Order / Mal Details"
                  body={(row) => (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <span style={{ fontWeight: 700, color: '#1e293b', fontSize: '0.88rem' }}>
                        {row.product_details || '—'}
                      </span>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                        {parseFloat(row.quantity || 0) > 0 && (
                          <span style={{ fontSize: '0.74rem', fontWeight: 700, background: '#e0f2fe', color: '#0369a1', padding: '2px 8px', borderRadius: '6px' }}>
                            Qty: {parseFloat(row.quantity).toLocaleString()}
                          </span>
                        )}
                        {row.notes && (
                          <span style={{ fontSize: '0.76rem', color: '#475569' }}>📝 {row.notes}</span>
                        )}
                      </div>
                    </div>
                  )}
                />
                <Column
                  field="vehicle_number"
                  header="Vehicle"
                  body={(row) =>
                    row.vehicle_number ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: '#334155', fontSize: '0.84rem' }}>
                        <Truck size={14} color="#64748b" /> {row.vehicle_number}
                      </span>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>—</span>
                    )
                  }
                  style={{ width: '130px' }}
                />
                <Column
                  field="status"
                  header="Status"
                  sortable
                  body={(row) => {
                    const isDel = row.status === 'Delivered';
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 10px',
                            borderRadius: '999px',
                            fontWeight: 800,
                            fontSize: '0.78rem',
                            background: isDel ? '#16a34a' : '#ea580c',
                            color: '#ffffff'
                          }}
                        >
                          {isDel ? <CheckCircle2 size={13} /> : <Clock size={13} />}
                          {isDel ? 'Delivered' : 'Pending'}
                        </span>
                        {isDel && row.delivered_at && (
                          <small style={{ fontSize: '0.68rem', color: '#15803d', fontWeight: 600 }}>
                            {formatDateTime(row.delivered_at)}
                          </small>
                        )}
                      </div>
                    );
                  }}
                  style={{ width: '145px' }}
                />
                <Column
                  header="Action"
                  body={(row) => {
                    const isDel = row.status === 'Delivered';
                    return (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap' }}>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(row)}
                          title={isDel ? 'Wapas Pending karein' : 'Mark as Delivered'}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 11px',
                            borderRadius: '8px',
                            border: 'none',
                            background: isDel ? '#f59e0b' : '#16a34a',
                            color: '#ffffff',
                            fontWeight: 700,
                            fontSize: '0.78rem',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {isDel ? <RotateCcw size={13} /> : <Check size={14} strokeWidth={3} />}
                          {isDel ? 'Pending' : 'Deliver'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          title="Edit Order"
                          style={{
                            padding: '6px 8px',
                            borderRadius: '8px',
                            border: '1px solid #cbd5e1',
                            background: '#ffffff',
                            color: '#334155',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center'
                          }}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOrder(row)}
                          title="Delete Order"
                          style={{
                            padding: '6px 8px',
                            borderRadius: '8px',
                            border: '1px solid #fecaca',
                            background: '#fef2f2',
                            color: '#dc2626',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center'
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  }}
                  style={{ width: '195px' }}
                />
              </DataTable>
            </div>
          </>
        )}

        {/* TAB 2: ALL CUSTOMERS AUTO-LIST (QUICK ORDER) */}
        {viewTab === 'customers' && (
          <>
            <div className="pos-table-actions" style={{ marginBottom: '16px' }}>
              <div className="search-bar" style={{ flex: 1, minWidth: '240px' }}>
                <Search size={18} />
                <input
                  type="text"
                  placeholder="Search all saved customers by name, phone, or address..."
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() => openAddModal(null)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={17} /> Add Custom / New Customer Order
              </button>
            </div>

            <div className="module-table-container" style={{ padding: '18px', background: 'white', borderRadius: '16px', boxShadow: '0 4px 12px rgba(15,23,42,0.05)' }}>
              <DataTable
                value={enrichedCustomers}
                dataKey="id"
                loading={loading}
                paginator
                rows={25}
                rowsPerPageOptions={[15, 25, 50, 100]}
                responsiveLayout="scroll"
                className="p-datatable-sm"
                emptyMessage="No saved customers found."
                rowClassName={(c) =>
                  c.todayStatus === 'Delivered'
                    ? 'do-row-delivered'
                    : c.todayStatus === 'Pending'
                      ? 'do-row-pending'
                      : ''
                }
              >
                <Column
                  header="Sr#"
                  body={(_, opts) => <span style={{ fontWeight: 700, color: '#64748b' }}>{opts.rowIndex + 1}</span>}
                  style={{ width: '52px', textAlign: 'center' }}
                />
                <Column
                  field="name"
                  header="Customer Name"
                  sortable
                  body={(c) => (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.95rem' }}>{c.name}</span>
                        {isAdmin && activeCounter === 'All' && (
                          <span style={{
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: '999px',
                            background: (c.module_type || '').toLowerCase().includes('retail') ? '#fef3c7' : '#dbeafe',
                            color: (c.module_type || '').toLowerCase().includes('retail') ? '#92400e' : '#1e40af'
                          }}>
                            {c.module_type || 'Wholesale'}
                          </span>
                        )}
                      </div>
                      {c.address && (
                        <span style={{ fontSize: '0.76rem', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <MapPin size={11} /> {c.address}
                        </span>
                      )}
                    </div>
                  )}
                />
                <Column
                  field="phone"
                  header="Phone"
                  body={(c) => (
                    <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#334155', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <Phone size={12} color="#64748b" /> {[c.phone, c.phone2, c.phone3].filter(Boolean).join(' / ') || '—'}
                    </span>
                  )}
                />
                <Column
                  header="Today's Order Status"
                  body={(c) => {
                    if (c.todayOrders.length === 0) {
                      return <span style={{ color: '#94a3b8', fontSize: '0.82rem', fontWeight: 600 }}>Aaj koi order nahi</span>;
                    }
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        {c.todayOrders.map((ord) => {
                          const isDel = ord.status === 'Delivered';
                          return (
                            <div key={ord.id} style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  fontSize: '0.72rem',
                                  fontWeight: 800,
                                  background: isDel ? '#16a34a' : '#ea580c',
                                  color: '#ffffff'
                                }}
                              >
                                {isDel ? '✓ Delivered' : '⏳ Pending'}
                              </span>
                              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1e293b' }}>
                                {ord.product_details || 'Order'}{parseFloat(ord.quantity || 0) > 0 ? ` (${parseFloat(ord.quantity)})` : ''}
                              </span>
                              {!isDel && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleStatus(ord, 'Delivered')}
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    border: 'none',
                                    background: '#16a34a',
                                    color: '#ffffff',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                  }}
                                >
                                  ✓ Deliver
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  }}
                />
                <Column
                  header="Quick Add"
                  body={(c) => (
                    <button
                      type="button"
                      onClick={() => openAddModal(c)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '7px 12px',
                        borderRadius: '8px',
                        border: 'none',
                        background: '#2563eb',
                        color: '#ffffff',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      <Plus size={14} /> Add Order
                    </button>
                  )}
                  style={{ width: '135px', textAlign: 'center' }}
                />
              </DataTable>
            </div>
          </>
        )}
      </div>

      {/* Print-Only Daily Order Sheet */}
      <div className="print-only" style={{ padding: '16px', color: '#000', fontFamily: 'Arial, sans-serif' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '12px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>HAJI CEMENT TRADERS</h2>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#333', marginTop: '2px' }}>
              DAILY ORDER SHEET ({isAdmin ? activeCounter : (user?.module_type || 'Wholesale')})
            </div>
            <div style={{ fontSize: '11px', color: '#333', marginTop: '4px' }}>
              Lahore - Sheikhupura - Faisalabad Rd, Kot Abdul Malik, 39250
            </div>
          </div>
          <div style={{ textAlign: 'right', fontSize: '11.5px', lineHeight: '1.5' }}>
            <div>Tariq Mehmood: 0300-8485288 | Adeel: 0304-4556294</div>
            <div><strong>Printed:</strong> {formatDateTime(new Date())}</div>
            <div><strong>Total:</strong> {visibleOrders.length} | <strong>Pending:</strong> {pendingCount} | <strong>Delivered:</strong> {deliveredCount}</div>
          </div>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
          <thead>
            <tr style={{ background: '#e5e7eb' }}>
              <th style={{ border: '1px solid #000', padding: '5px 4px', textAlign: 'center', width: '34px' }}>Sr#</th>
              <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'center', width: '78px' }}>Date</th>
              <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'left' }}>Customer</th>
              <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'left' }}>Order / Mal Details</th>
              <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'center', width: '75px' }}>Vehicle</th>
              <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'center', width: '75px' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {visibleOrders.map((o, idx) => {
              const isDel = o.status === 'Delivered';
              return (
                <tr key={o.id} style={{ background: isDel ? '#dcfce7' : '#fef3c7', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>
                  <td style={{ border: '1px solid #000', padding: '5px 4px', textAlign: 'center' }}>{idx + 1}</td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'center' }}>{formatDate(o.order_date)}</td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px' }}>
                    <strong>{o.customer_name}</strong>
                    {(o.display_phone || o.customer_phone) ? ` (${o.display_phone || o.customer_phone})` : ''}
                    {(o.display_address || o.customer_address) ? ` — ${o.display_address || o.customer_address}` : ''}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px' }}>
                    {o.product_details || '—'}{parseFloat(o.quantity || 0) > 0 ? ` (Qty: ${parseFloat(o.quantity)})` : ''}
                    {o.notes ? ` — ${o.notes}` : ''}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'center' }}>{o.vehicle_number || '—'}</td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'center', fontWeight: 700 }}>
                    {isDel ? 'Delivered' : 'Pending'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Daily Order Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)} style={{ zIndex: 1300 }}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '640px', width: '96%', maxHeight: '92vh', overflowY: 'auto', borderRadius: '18px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <ClipboardList size={22} color="#d97706" />
                <h3 style={{ margin: 0 }}>{editId ? 'Edit Daily Order' : 'Add Daily Order'}</h3>
              </div>
              <button className="modal-close" onClick={() => setShowModal(false)}><X size={20} /></button>
            </div>

            <form onSubmit={handleSaveOrder} noValidate className="custom-form" style={{ padding: '20px' }}>
              {formError && (
                <div style={{
                  background: '#fef2f2',
                  border: '1px solid #fca5a5',
                  color: '#b91c1c',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  marginBottom: '14px'
                }}>
                  ⚠️ {formError}
                </div>
              )}
              {/* Customer Mode Toggle */}
              <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, customer_mode: 'existing' }))}
                  style={{
                    flex: 1,
                    padding: '9px',
                    borderRadius: '8px',
                    border: form.customer_mode === 'existing' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    background: form.customer_mode === 'existing' ? '#eff6ff' : '#ffffff',
                    color: form.customer_mode === 'existing' ? '#1d4ed8' : '#475569',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Saved Customer ({customers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, customer_mode: 'custom', customer_id: '' }))}
                  style={{
                    flex: 1,
                    padding: '9px',
                    borderRadius: '8px',
                    border: form.customer_mode === 'custom' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    background: form.customer_mode === 'custom' ? '#eff6ff' : '#ffffff',
                    color: form.customer_mode === 'custom' ? '#1d4ed8' : '#475569',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  New / Walk-in Name
                </button>
              </div>

              {form.customer_mode === 'existing' ? (
                <div className="form-group" style={{ marginBottom: '14px' }}>
                  <label>Select Customer *</label>
                  <Dropdown
                    value={form.customer_id}
                    options={customerDropdownOptions}
                    onChange={(e) => handleSelectExistingCustomer(e.value)}
                    placeholder="Search & select customer..."
                    filter
                    filterPlaceholder="Search by name or phone..."
                    showClear
                    appendTo="self"
                    style={{ width: '100%' }}
                  />
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label>Customer Name *</label>
                    <div className="input-wrapper">
                      <User size={16} />
                      <input
                        type="text"
                        required
                        value={form.customer_name}
                        onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                        placeholder="Enter customer name"
                      />
                    </div>
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label>Phone (Optional)</label>
                    <div className="input-wrapper">
                      <Phone size={16} />
                      <input
                        type="text"
                        value={form.customer_phone}
                        onChange={(e) => setForm({ ...form, customer_phone: e.target.value })}
                        placeholder="0300-1234567"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Order Date *</label>
                  <DateInput
                    required
                    value={form.order_date}
                    onChange={(e) => setForm({ ...form, order_date: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label>Delivery Address / Site (Optional)</label>
                  <div className="input-wrapper">
                    <MapPin size={16} />
                    <input
                      type="text"
                      value={form.customer_address}
                      onChange={(e) => setForm({ ...form, customer_address: e.target.value })}
                      placeholder="Site / location"
                    />
                  </div>
                </div>
              </div>

              {/* Quick Product Picker to build Order Details */}
              <div style={{ background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '10px', padding: '10px 12px', marginBottom: '14px' }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Package size={14} /> Quick Add Product (Optional — ya neeche seedha likhein)
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <select
                    value={quickPickProductId}
                    onChange={(e) => setQuickPickProductId(e.target.value)}
                    style={{ flex: 2, minWidth: '170px', padding: '7px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                  >
                    <option value="">-- Choose Product --</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {[p.brand, p.name].filter(Boolean).join(' ')} ({p.unit || 'Unit'})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="any"
                    value={quickPickQty}
                    onChange={(e) => setQuickPickQty(e.target.value)}
                    placeholder="Qty"
                    style={{ width: '85px', padding: '7px 8px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                  />
                  <button
                    type="button"
                    onClick={handleAppendQuickProduct}
                    style={{ padding: '7px 12px', borderRadius: '7px', border: 'none', background: '#2563eb', color: '#ffffff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
                  >
                    + Add
                  </button>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Order / Mal Details *</label>
                <textarea
                  rows="2"
                  required
                  value={form.product_details}
                  onChange={(e) => setForm({ ...form, product_details: e.target.value })}
                  placeholder="e.g. 100 Maple Leaf Cement + 5000 Bricks"
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontFamily: 'inherit' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Total Quantity (Optional)</label>
                  <input
                    type="number"
                    step="any"
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                    placeholder="e.g. 100"
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Vehicle / Driver (Optional)</label>
                  <input
                    type="text"
                    list="daily-order-vehicles"
                    value={form.vehicle_number}
                    onChange={(e) => setForm({ ...form, vehicle_number: e.target.value })}
                    placeholder="e.g. LET-1234"
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                  />
                  <datalist id="daily-order-vehicles">
                    {vehicles.map((v) => (
                      <option key={v.id} value={`${v.vehicle_number} (${v.driver_name})`} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '18px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Order Status *</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, status: 'Pending' })}
                      style={{
                        flex: 1,
                        padding: '9px',
                        borderRadius: '8px',
                        border: form.status === 'Pending' ? '2px solid #ea580c' : '1px solid #cbd5e1',
                        background: form.status === 'Pending' ? '#fffbeb' : '#ffffff',
                        color: form.status === 'Pending' ? '#c2410c' : '#64748b',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      ⏳ Pending
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, status: 'Delivered' })}
                      style={{
                        flex: 1,
                        padding: '9px',
                        borderRadius: '8px',
                        border: form.status === 'Delivered' ? '2px solid #16a34a' : '1px solid #cbd5e1',
                        background: form.status === 'Delivered' ? '#ecfdf5' : '#ffffff',
                        color: form.status === 'Delivered' ? '#15803d' : '#64748b',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      ✓ Delivered
                    </button>
                  </div>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label>Notes (Optional)</label>
                  <input
                    type="text"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="Any delivery instruction..."
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                  />
                </div>
              </div>

              <div className="form-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editId ? 'Update Order' : 'Save Daily Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
