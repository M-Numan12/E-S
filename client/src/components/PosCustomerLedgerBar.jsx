// DYNAMIC API PATCH
const API_BASE_URL = process.env.REACT_APP_API_URL ? `${process.env.REACT_APP_API_URL}/api` : 'https://erp-backend-3rf8.onrender.com/api';

import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText, X, Printer, Search, Phone, CreditCard, MapPin, ChevronRight, ClipboardList, Banknote
} from 'lucide-react';
import DateInput from './DateInput';
import SendLedgerWhatsAppButton from './SendLedgerWhatsAppButton';
import { formatDate } from '../utils/dateUtils';

const formatItemName = (brand, name) => {
  const b = (brand || '').trim();
  const n = (name || '').trim();
  if (!b || b === 'undefined') return n;
  if (!n) return b;
  const bL = b.toLowerCase();
  const nL = n.toLowerCase();
  if (nL.includes(bL)) return n;
  if (bL.includes(nL)) return b;
  return `${b} ${n}`;
};

export default function PosCustomerLedgerBar({ customer: propCustomer, onOpenFullLedger }) {
  const [activeCustomer, setActiveCustomer] = useState(propCustomer || null);
  const customer = activeCustomer;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [ledgerData, setLedgerData] = useState([]);
  const [loading, setLoading] = useState(false);
  const todayStr = new Date().toLocaleDateString('en-CA');
  const [filter, setFilter] = useState('today');
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [searchTerm, setSearchTerm] = useState('');
  const [showPayModal, setShowPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [banks, setBanks] = useState([]);
  const [selectedBank, setSelectedBank] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paySaving, setPaySaving] = useState(false);

  useEffect(() => {
    if (propCustomer?.id) {
      setActiveCustomer(propCustomer);
    }
  }, [propCustomer]);

  // Reset to Today when customer switches
  useEffect(() => {
    if (!customer?.id) {
      setDrawerOpen(false);
      setLedgerData([]);
      return;
    }
    const t = new Date().toLocaleDateString('en-CA');
    setFilter('today');
    setFromDate(t);
    setToDate(t);
    setSearchTerm('');
  }, [customer?.id]);

  const fetchLedger = async (custId) => {
    if (!custId) return;
    setLoading(true);
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const res = await fetch(`${API_BASE_URL}/sales/ledger/${custId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      setLedgerData(res.ok && Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('POS Side Ledger fetch error:', err);
      setLedgerData([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (drawerOpen && customer?.id) {
      fetchLedger(customer.id);
      const handleSync = () => {
        if (!document.hidden && customer?.id) fetchLedger(customer.id);
      };
      window.addEventListener('erp:db-sync', handleSync);
      return () => window.removeEventListener('erp:db-sync', handleSync);
    }
  }, [drawerOpen, customer?.id]);

  const liveBalance = useMemo(() => {
    const b = parseFloat(customer?.balance);
    return isNaN(b) ? 0 : b;
  }, [customer?.balance]);

  const applyFilter = (key) => {
    setFilter(key);
    const today = new Date();
    const t = today.toLocaleDateString('en-CA');
    if (key === 'all') {
      setFromDate('');
      setToDate('');
    } else if (key === 'today') {
      setFromDate(t);
      setToDate(t);
    } else if (key === 'week') {
      const w = new Date();
      w.setDate(today.getDate() - 7);
      setFromDate(w.toLocaleDateString('en-CA'));
      setToDate(t);
    } else if (key === 'month') {
      setFromDate(new Date(today.getFullYear(), today.getMonth(), 1).toLocaleDateString('en-CA'));
      setToDate(t);
    }
  };

  const sortedRows = useMemo(() => {
    const asc = [...ledgerData].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const historySum = asc.reduce(
      (s, r) => s + ((parseFloat(r.net_amount) || 0) - (parseFloat(r.paid_amount) || 0)),
      0
    );
    let running = liveBalance - historySum;
    const enriched = asc.map((row) => {
      const debit = parseFloat(row.net_amount) || 0;
      const credit = parseFloat(row.paid_amount) || 0;
      running += debit - credit;
      let items = Array.isArray(row.items) ? row.items : [];
      if (typeof row.items === 'string') {
        try { items = JSON.parse(row.items) || []; } catch (_) { items = []; }
      }
      return { ...row, items, running_balance: running };
    });

    if (filter === 'all') return enriched;

    return enriched.filter((row) => {
      if (!row.created_at) return false;
      const rowStr = new Date(row.created_at).toLocaleDateString('en-CA');
      if (filter === 'custom' && fromDate && toDate) {
        return rowStr >= fromDate && rowStr <= toDate;
      }
      if (fromDate && toDate) {
        return rowStr >= fromDate && rowStr <= toDate;
      }
      return true;
    });
  }, [ledgerData, liveBalance, filter, fromDate, toDate]);

  const visibleRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return sortedRows;
    return sortedRows.filter((row) => {
      const d = row.created_at ? formatDate(row.created_at).toLowerCase() : '';
      const idStr = `sale#:${row.id} pym-${row.id} ret-${row.id}`.toLowerCase();
      const pay = (row.payment_type || '').toLowerCase();
      const veh = `${row.vehicle_number || ''} ${row.vehicle_number2 || ''}`.toLowerCase();
      const itemMatch = (row.items || []).some((it) =>
        formatItemName(it.brand, it.name || it.product_name).toLowerCase().includes(q)
      );
      return (
        d.includes(q) ||
        idStr.includes(q) ||
        pay.includes(q) ||
        veh.includes(q) ||
        String(row.net_amount || '').includes(q) ||
        String(row.paid_amount || '').includes(q) ||
        itemMatch
      );
    });
  }, [sortedRows, searchTerm]);

  if (!customer || !customer.id) return null;

  const firstRow = sortedRows[0];
  const periodOpening = firstRow
    ? (parseFloat(firstRow.running_balance || 0) - ((parseFloat(firstRow.net_amount) || 0) - (parseFloat(firstRow.paid_amount) || 0)))
    : liveBalance;

  const totalDr = visibleRows.reduce((s, r) => s + (parseFloat(r.net_amount) > 0 ? parseFloat(r.net_amount) : 0), 0);
  const totalCr = visibleRows.reduce((s, r) => {
    const net = parseFloat(r.net_amount) || 0;
    const paid = parseFloat(r.paid_amount) || 0;
    return s + (net < 0 ? Math.abs(net) : (paid > 0 ? paid : 0));
  }, 0);

  const phonesDisplay = [customer.phone, customer.phone2, customer.phone3].filter(Boolean).join(' / ');

  return (
    <>
      {/* Top-Left Customer Ledger Quick Bar inside POS */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setDrawerOpen((prev) => !prev)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setDrawerOpen((prev) => !prev); }}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
          padding: '10px 14px',
          marginBottom: '12px',
          borderRadius: '12px',
          background: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 55%, #0284c7 100%)',
          color: '#ffffff',
          cursor: 'pointer',
          boxShadow: '0 6px 18px rgba(37, 99, 235, 0.25)',
          border: '1px solid rgba(255,255,255,0.2)',
          transition: 'transform 0.15s ease, box-shadow 0.15s ease'
        }}
        title="Click to open customer ledger on side"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '10px',
            background: 'rgba(255,255,255,0.18)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            <FileText size={19} color="#ffffff" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 800, fontSize: '0.95rem', letterSpacing: '0.01em' }}>
                {customer.name}
              </span>
              <span style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '999px',
                background: liveBalance > 0 ? '#fef2f2' : liveBalance < 0 ? '#dcfce7' : 'rgba(255,255,255,0.2)',
                color: liveBalance > 0 ? '#b91c1c' : liveBalance < 0 ? '#15803d' : '#ffffff'
              }}>
                Balance: Rs. {Math.abs(liveBalance).toLocaleString()} {liveBalance > 0 ? '(Due)' : liveBalance < 0 ? '(Advance)' : '(Clear)'}
              </span>
            </div>
            <div style={{ fontSize: '0.76rem', color: 'rgba(255,255,255,0.88)', marginTop: '2px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              {phonesDisplay && <span>📞 {phonesDisplay}</span>}
              {customer.cnic && <span>🪪 {customer.cnic}</span>}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPayAmount('');
              setPayMethod('Cash');
              setSelectedBank('');
              setPayNotes('');
              setShowPayModal(true);
              if (banks.length === 0) {
                const token = localStorage.getItem('token') || sessionStorage.getItem('token');
                fetch(`${API_BASE_URL}/banks`, { headers: { Authorization: `Bearer ${token}` } })
                  .then(r => r.ok ? r.json() : [])
                  .then(data => {
                    const list = (Array.isArray(data) ? data : []).filter(b => {
                      const n = (b.bank_name || '').toLowerCase().trim();
                      return n !== 'cash' && n !== 'cash account';
                    });
                    setBanks(list);
                  })
                  .catch(() => {});
              }
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              background: '#16a34a',
              color: '#ffffff',
              padding: '6px 12px',
              borderRadius: '8px',
              fontWeight: 800,
              fontSize: '0.8rem',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            <Banknote size={14} />
            <span>Receive Payment</span>
          </button>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            background: '#ffffff',
            color: '#1d4ed8',
            padding: '6px 12px',
            borderRadius: '8px',
            fontWeight: 800,
            fontSize: '0.8rem',
            flexShrink: 0
          }}>
            <FileText size={14} />
            <span>{drawerOpen ? 'Hide Ledger' : 'Open Ledger'}</span>
            <ChevronRight size={14} />
          </div>
          <button
            type="button"
            title="Close Ledger Bar"
            onClick={(e) => {
              e.stopPropagation();
              setDrawerOpen(false);
              setActiveCustomer(null);
            }}
            style={{
              background: 'rgba(255,255,255,0.2)',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              padding: '6px 8px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Slide-Over Side Ledger Drawer */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.35)',
            zIndex: 1200,
            display: 'flex',
            justifyContent: 'flex-start'
          }}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(640px, 96vw)',
              height: '100vh',
              background: '#ffffff',
              boxShadow: '12px 0 36px rgba(15, 23, 42, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            }}
          >
            {/* Drawer Header */}
            <div style={{
              padding: '14px 18px',
              background: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px'
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#93c5fd', fontWeight: 700 }}>
                  Haji Cement Traders · General Ledger
                </div>
                <div style={{ fontSize: '1.08rem', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {customer.name}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                <SendLedgerWhatsAppButton
                  customer={customer}
                  rows={visibleRows}
                  periodOpeningBal={periodOpening}
                  liveBalance={liveBalance}
                  fromDateDisplay={fromDate ? formatDate(fromDate) : (visibleRows[0]?.created_at ? formatDate(visibleRows[0].created_at) : formatDate(new Date()))}
                  toDateDisplay={toDate ? formatDate(toDate) : (visibleRows[visibleRows.length - 1]?.created_at ? formatDate(visibleRows[visibleRows.length - 1].created_at) : formatDate(new Date()))}
                  filterKey={filter}
                  compact
                />
                {onOpenFullLedger && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onOpenFullLedger(customer);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '6px 11px',
                      borderRadius: '8px',
                      border: '1px solid rgba(255,255,255,0.28)',
                      background: 'rgba(255,255,255,0.14)',
                      color: '#ffffff',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Printer size={14} /> Full / Print
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close side ledger"
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'rgba(255,255,255,0.16)',
                    color: '#ffffff',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    padding: 0
                  }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Customer Details Strip */}
            <div style={{
              padding: '10px 18px',
              background: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '8px 16px',
              fontSize: '0.79rem',
              color: '#334155'
            }}>
              {phonesDisplay && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                  <Phone size={12} color="#2563eb" /> {phonesDisplay}
                </span>
              )}
              {customer.cnic && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                  <CreditCard size={12} color="#2563eb" /> {customer.cnic}
                </span>
              )}
              {customer.address && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <MapPin size={12} color="#64748b" /> {customer.address}
                </span>
              )}
            </div>

            {/* Mini KPI Strip */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '8px',
              padding: '10px 18px',
              background: '#ffffff',
              borderBottom: '1px solid #e2e8f0'
            }}>
              <div style={{ background: '#f8fafc', padding: '7px 9px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.65rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Opening</div>
                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0f172a' }}>Rs. {Math.abs(periodOpening).toLocaleString()}</div>
              </div>
              <div style={{ background: '#fef2f2', padding: '7px 9px', borderRadius: '8px', border: '1px solid #fecaca' }}>
                <div style={{ fontSize: '0.65rem', fontWeight: 700, color: '#991b1b', textTransform: 'uppercase' }}>Debit (+)</div>
                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#dc2626' }}>Rs. {totalDr.toLocaleString()}</div>
              </div>
              <div style={{ background: '#f0fdf4', padding: '7px 9px', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                <div style={{ fontSize: '0.65rem', fontWeight: 700, color: '#166534', textTransform: 'uppercase' }}>Credit (-)</div>
                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#16a34a' }}>Rs. {totalCr.toLocaleString()}</div>
              </div>
              <div style={{ background: liveBalance > 0 ? '#fff1f2' : '#ecfdf5', padding: '7px 9px', borderRadius: '8px', border: `1px solid ${liveBalance > 0 ? '#fda4af' : '#6ee7b7'}` }}>
                <div style={{ fontSize: '0.65rem', fontWeight: 700, color: liveBalance > 0 ? '#be123c' : '#047857', textTransform: 'uppercase' }}>Live Bal.</div>
                <div style={{ fontSize: '0.86rem', fontWeight: 900, color: liveBalance > 0 ? '#dc2626' : '#16a34a' }}>
                  Rs. {Math.abs(liveBalance).toLocaleString()} {liveBalance > 0 ? 'Dr' : liveBalance < 0 ? 'Cr' : ''}
                </div>
              </div>
            </div>

            {/* Period Filter + Search */}
            <div style={{ padding: '10px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { key: 'today', label: 'Today' },
                  { key: 'week', label: '7 Days' },
                  { key: 'month', label: 'Month' },
                  { key: 'all', label: 'All Time' },
                  { key: 'custom', label: 'Custom' }
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => applyFilter(f.key)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: filter === f.key ? '#2563eb' : '#ffffff',
                      color: filter === f.key ? '#ffffff' : '#475569'
                    }}
                  >
                    {f.label}
                  </button>
                ))}
                {filter === 'custom' && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginLeft: '4px' }}>
                    <DateInput value={fromDate} onChange={(e) => setFromDate(e.target.value)} style={{ padding: '3px 7px', minWidth: '115px', fontSize: '0.78rem' }} />
                    <span>→</span>
                    <DateInput value={toDate} onChange={(e) => setToDate(e.target.value)} style={{ padding: '3px 7px', minWidth: '115px', fontSize: '0.78rem' }} />
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '5px 10px' }}>
                <Search size={15} color="#64748b" />
                <input
                  type="text"
                  placeholder="Search product, bill#, amount, date..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{ border: 'none', outline: 'none', width: '100%', fontSize: '0.82rem', padding: 0 }}
                />
                {searchTerm && (
                  <button type="button" onClick={() => setSearchTerm('')} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#94a3b8' }}>
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Ledger Table */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '12px 18px' }}>
              {loading ? (
                <div style={{ textAlign: 'center', padding: '36px 0', color: '#64748b', fontWeight: 600 }}>
                  Loading ledger...
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                  <thead>
                    <tr style={{ background: '#e0e7ff', color: '#1e3a8a', position: 'sticky', top: 0 }}>
                      <th style={{ border: '1px solid #cbd5e1', padding: '6px 4px', textAlign: 'center', width: '34px' }}>#</th>
                      <th style={{ border: '1px solid #cbd5e1', padding: '6px 5px', textAlign: 'center', width: '78px' }}>Date</th>
                      <th style={{ border: '1px solid #cbd5e1', padding: '6px 6px', textAlign: 'left' }}>Description</th>
                      <th style={{ border: '1px solid #cbd5e1', padding: '6px 5px', textAlign: 'right', width: '72px' }}>Debit</th>
                      <th style={{ border: '1px solid #cbd5e1', padding: '6px 5px', textAlign: 'right', width: '72px' }}>Credit</th>
                      <th style={{ border: '1px solid #cbd5e1', padding: '6px 5px', textAlign: 'right', width: '82px' }}>Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!searchTerm.trim() && (
                      <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                        <td style={{ border: '1px solid #e2e8f0', padding: '6px 4px', textAlign: 'center' }}>1</td>
                        <td style={{ border: '1px solid #e2e8f0', padding: '6px 5px', textAlign: 'center' }}>
                          {fromDate ? formatDate(fromDate) : (visibleRows[0]?.created_at ? formatDate(visibleRows[0].created_at) : formatDate(new Date()))}
                        </td>
                        <td style={{ border: '1px solid #e2e8f0', padding: '6px 6px' }}>Opening Balance:</td>
                        <td style={{ border: '1px solid #e2e8f0', padding: '6px 5px', textAlign: 'right' }}>—</td>
                        <td style={{ border: '1px solid #e2e8f0', padding: '6px 5px', textAlign: 'right' }}>—</td>
                        <td style={{ border: '1px solid #e2e8f0', padding: '6px 5px', textAlign: 'right', color: periodOpening > 0 ? '#dc2626' : '#16a34a' }}>
                          {Math.abs(periodOpening).toLocaleString()} {periodOpening > 0 ? 'Dr' : periodOpening < 0 ? 'Cr' : ''}
                        </td>
                      </tr>
                    )}

                    {visibleRows.length === 0 ? (
                      <tr>
                        <td colSpan="6" style={{ textAlign: 'center', padding: '24px', color: '#64748b', border: '1px solid #e2e8f0' }}>
                          No transactions in this period. Click <strong>All Time</strong> to view full history.
                        </td>
                      </tr>
                    ) : (
                      visibleRows.map((row, idx) => {
                        const items = Array.isArray(row.items) ? row.items : [];
                        const isTransfer = row.status === 'Transfer Out' || row.status === 'Transfer In';
                        const isReturn = !isTransfer && parseFloat(row.net_amount) < 0;
                        const isPay = !isTransfer && parseFloat(row.net_amount) === 0 && parseFloat(row.paid_amount) > 0 && items.length === 0;
                        const debitVal = parseFloat(row.net_amount) > 0 ? parseFloat(row.net_amount) : 0;
                        const creditVal = parseFloat(row.net_amount) < 0 ? Math.abs(parseFloat(row.net_amount)) : (parseFloat(row.paid_amount) > 0 ? parseFloat(row.paid_amount) : 0);
                        const refTag = isTransfer ? `TRF-${row.id}` : isReturn ? `RET-${row.id}` : isPay ? `PYM-${row.id}` : `Sale#:${row.id}`;
                        const runBal = parseFloat(row.running_balance || 0);

                        return (
                          <tr key={row.id} style={idx % 2 === 1 ? { background: '#f8fafc' } : {}}>
                            <td style={{ border: '1px solid #e2e8f0', padding: '6px 4px', textAlign: 'center', color: '#64748b' }}>
                              {idx + 2}
                            </td>
                            <td style={{ border: '1px solid #e2e8f0', padding: '6px 5px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: 600 }}>{formatDate(row.created_at)}</div>
                            </td>
                            <td style={{ border: '1px solid #e2e8f0', padding: '6px 6px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', marginBottom: items.length ? '3px' : 0 }}>
                                <span style={{
                                  fontSize: '0.68rem',
                                  fontWeight: 800,
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  background: isTransfer ? '#ede9fe' : isPay ? '#dcfce7' : isReturn ? '#fef3c7' : '#eff6ff',
                                  color: isTransfer ? '#6d28d9' : isPay ? '#15803d' : isReturn ? '#b45309' : '#1d4ed8'
                                }}>
                                  {refTag}
                                </span>
                                {row.vehicle_number && (
                                  <span style={{ fontSize: '0.7rem', color: '#64748b' }}>🚛 {row.vehicle_number}</span>
                                )}
                              </div>
                              {items.length > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  {items.map((it, i) => (
                                    <div key={i} style={{ fontSize: '0.76rem', color: '#1e293b' }}>
                                      <strong>{formatItemName(it.brand, it.name)}</strong> · {it.qty} × Rs.{parseFloat(it.rate || 0).toLocaleString()}
                                    </div>
                                  ))}
                                </div>
                              ) : isReturn ? (
                                <span style={{ color: '#d97706', fontWeight: 700 }}>Stock Return</span>
                              ) : row.payment_type && row.payment_type.includes('Adjustment') ? (
                                <span style={{ color: '#0284c7', fontWeight: 700 }}>
                                  <ClipboardList size={12} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '3px' }} />
                                  {row.payment_type}
                                </span>
                              ) : (
                                <span style={{ color: '#059669', fontWeight: 700 }}>
                                  CASH RECEIVE {row.payment_type && row.payment_type !== 'Cash' ? `(${row.payment_type})` : ''}
                                </span>
                              )}
                            </td>
                            <td style={{ border: '1px solid #e2e8f0', padding: '6px 5px', textAlign: 'right', fontWeight: 700, color: '#dc2626' }}>
                              {debitVal > 0 ? debitVal.toLocaleString() : '—'}
                            </td>
                            <td style={{ border: '1px solid #e2e8f0', padding: '6px 5px', textAlign: 'right', fontWeight: 700, color: '#16a34a' }}>
                              {creditVal > 0 ? creditVal.toLocaleString() : '—'}
                            </td>
                            <td style={{ border: '1px solid #e2e8f0', padding: '6px 5px', textAlign: 'right', fontWeight: 800, color: runBal > 0 ? '#dc2626' : '#16a34a' }}>
                              {Math.abs(runBal).toLocaleString()} {runBal > 0 ? 'Dr' : runBal < 0 ? 'Cr' : ''}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </aside>
        </div>
      )}
      {showPayModal && customer && (
        <div
          onClick={() => setShowPayModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            zIndex: 100000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              width: '94%',
              maxWidth: '420px',
              padding: '20px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#1e293b' }}>Receive Payment: {customer.name}</h3>
              <button type="button" onClick={() => setShowPayModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!payAmount || Number(payAmount) <= 0) return;
                setPaySaving(true);
                try {
                  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
                  const res = await fetch(`${API_BASE_URL}/sales/payment`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`
                    },
                    body: JSON.stringify({
                      customer_id: customer.id,
                      amount: parseFloat(payAmount),
                      payment_type: payMethod === 'Bank' && selectedBank ? `Bank - ${selectedBank}` : payMethod,
                      notes: payNotes || `Payment received (${payMethod})`
                    })
                  });
                  if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    throw new Error(errData.error || errData.msg || 'Payment failed');
                  }
                  const updatedBalance = liveBalance - parseFloat(payAmount);
                  setActiveCustomer({ ...customer, balance: updatedBalance });
                  fetchLedger(customer.id);
                  setShowPayModal(false);
                } catch (err) {
                  alert(err.message || 'Failed to receive payment');
                } finally {
                  setPaySaving(false);
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Amount (Rs.)</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="Enter amount"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Payment Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white' }}
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank</option>
                  <option value="Check">Check</option>
                </select>
              </div>
              {payMethod === 'Bank' && (
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Select Bank *</label>
                  <select
                    required
                    value={selectedBank}
                    onChange={(e) => setSelectedBank(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white' }}
                  >
                    <option value="">Choose Bank...</option>
                    {banks.map(b => {
                      const digits = b.account_number ? b.account_number.slice(-4) : '';
                      const label = `${b.bank_name} ${digits ? `(****${digits})` : ''}`.trim();
                      return <option key={b.id} value={label}>{label}</option>;
                    })}
                  </select>
                </div>
              )}
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Notes</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Optional notes"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button type="button" className="btn-secondary" onClick={() => setShowPayModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={paySaving}>
                  {paySaving ? 'Saving...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
