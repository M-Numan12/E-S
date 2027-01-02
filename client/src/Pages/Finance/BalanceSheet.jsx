// DYNAMIC API PATCH
const API_BASE_URL = process.env.REACT_APP_API_URL ? `${process.env.REACT_APP_API_URL}/api` : 'https://erp-backend-3rf8.onrender.com/api';

import React, { useState, useEffect, useContext, useMemo, useRef } from "react";
import {
  FileSpreadsheet, Search, Phone, CreditCard, MapPin, Users as UsersIcon,
  Printer, X, FileText, Maximize2, Minimize2, Banknote, TrendingUp,
  AlertTriangle, ClipboardList, ChevronRight, Check, Minus, ArrowRightLeft
} from "lucide-react";
import { DataTable } from 'primereact/datatable';
import { Column } from 'primereact/column';
import { ColumnGroup } from 'primereact/columngroup';
import { Row } from 'primereact/row';
import { AuthContext } from "../../context/AuthContext";
import DateInput from "../../components/DateInput";
import SendLedgerWhatsAppButton from "../../components/SendLedgerWhatsAppButton";
import CustomerTransferModal from "../../components/CustomerTransferModal";
import { formatDate, formatDateTime } from "../../utils/dateUtils";
import { checkCustomerOverdue } from "../People/Customers";
import "../../Styles/ModulePages.scss";

const CUSTOMERS_API = `${API_BASE_URL}/customers`;

const formatItemName = (brand, name) => {
  const b = (brand || '').trim();
  const n = (name || '').trim();
  if (!b || b === 'undefined') return n;
  if (!n) return b;
  const bLower = b.toLowerCase();
  const nLower = n.toLowerCase();
  if (nLower.includes(bLower)) return n;
  if (bLower.includes(nLower)) return b;
  return `${b} ${n}`;
};

export default function BalanceSheet() {
  const { user } = useContext(AuthContext);
  const isAdmin = user?.role === 'admin';

  const [activeCounter, setActiveCounter] = useState(() => {
    if (user?.role === 'admin') return 'All';
    if (user?.module_type === 'Retail 1') return 'Retail 1';
    return 'Wholesale';
  });

  const [customers, setCustomers] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState("");
  const [balanceFilter, setBalanceFilter] = useState("all");
  const [selectedCustomerIds, setSelectedCustomerIds] = useState([]);

  // Ledger modal state
  const [showLedgerModal, setShowLedgerModal] = useState(false);
  const [isLedgerMaximized, setIsLedgerMaximized] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [ledgerData, setLedgerData] = useState([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerFilter, setLedgerFilter] = useState("today");
  const [ledgerFrom, setLedgerFrom] = useState("");
  const [ledgerTo, setLedgerTo] = useState("");
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferFromCustomer, setTransferFromCustomer] = useState(null);

  const ledgerCacheRef = useRef({});

  const fetchCustomers = async () => {
    setLoadingList(true);
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const query = isAdmin
        ? (activeCounter && activeCounter !== 'All' ? `?type=${encodeURIComponent(activeCounter)}` : '')
        : `?type=${encodeURIComponent(user?.module_type || 'Retail 1')}`;

      const res = await fetch(`${CUSTOMERS_API}${query}`, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      const list = Array.isArray(data) ? data : [];
      setCustomers(list);
      return list;
    } catch (err) {
      console.error("Balance Sheet fetch error:", err);
      setCustomers([]);
      return [];
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
    const handleSync = () => {
      if (!document.hidden) fetchCustomers();
    };
    window.addEventListener('erp:db-sync', handleSync);
    document.addEventListener('visibilitychange', handleSync);
    return () => {
      window.removeEventListener('erp:db-sync', handleSync);
      document.removeEventListener('visibilitychange', handleSync);
    };
  }, [activeCounter, isAdmin, user?.module_type]);

  // Filtered customer list
  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(c => {
      // Hide hidden counters when admin views All
      if (isAdmin && activeCounter === 'All') {
        const mod = (c.module_type || 'Wholesale').trim();
        if (mod === 'Retail 2' || mod === 'Retail 3') return false;
      }

      const bal = parseFloat(c.balance || 0);
      if (balanceFilter === 'receivable' && bal <= 0) return false;
      if (balanceFilter === 'advance' && bal >= 0) return false;
      if (balanceFilter === 'zero' && Math.abs(bal) > 0.01) return false;
      if (balanceFilter === 'nonzero' && Math.abs(bal) <= 0.01) return false;

      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.phone2 || '').toLowerCase().includes(q) ||
        (c.phone3 || '').toLowerCase().includes(q) ||
        (c.cnic || '').toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q) ||
        String(c.id || '').includes(q)
      );
    });
  }, [customers, search, balanceFilter, isAdmin, activeCounter]);

  const totalReceivable = useMemo(
    () => filteredCustomers.reduce((sum, c) => sum + (parseFloat(c.balance) > 0 ? parseFloat(c.balance) : 0), 0),
    [filteredCustomers]
  );

  const totalAdvance = useMemo(
    () => filteredCustomers.reduce((sum, c) => sum + (parseFloat(c.balance) < 0 ? Math.abs(parseFloat(c.balance)) : 0), 0),
    [filteredCustomers]
  );

  const netBalance = totalReceivable - totalAdvance;

  // Clear selection when admin switches counter
  useEffect(() => {
    setSelectedCustomerIds([]);
  }, [activeCounter]);

  const selectedIdSet = useMemo(() => new Set(selectedCustomerIds), [selectedCustomerIds]);

  const selectedCustomers = useMemo(() => {
    if (selectedCustomerIds.length === 0) return [];
    return customers.filter(c => {
      if (isAdmin && activeCounter === 'All') {
        const mod = (c.module_type || 'Wholesale').trim();
        if (mod === 'Retail 2' || mod === 'Retail 3') return false;
      }
      return selectedIdSet.has(c.id);
    });
  }, [customers, selectedCustomerIds.length, selectedIdSet, isAdmin, activeCounter]);

  const allFilteredSelected = filteredCustomers.length > 0 && filteredCustomers.every(c => selectedIdSet.has(c.id));
  const someFilteredSelected = filteredCustomers.some(c => selectedIdSet.has(c.id)) && !allFilteredSelected;

  // Include _selected on each row object so PrimeReact DataTable always re-renders row checkboxes immediately
  const tableRows = useMemo(() => {
    const rows = filteredCustomers.map(c => ({ ...c, _selected: selectedIdSet.has(c.id) }));
    if (balanceFilter === 'high_to_low') {
      return [...rows].sort((a, b) => (parseFloat(b.balance) || 0) - (parseFloat(a.balance) || 0));
    }
    if (balanceFilter === 'low_to_high') {
      return [...rows].sort((a, b) => (parseFloat(a.balance) || 0) - (parseFloat(b.balance) || 0));
    }
    return rows;
  }, [filteredCustomers, selectedIdSet, balanceFilter]);

  const toggleCustomerSelection = (id) => {
    setSelectedCustomerIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredCustomers.map(c => c.id);
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredIds);
      setSelectedCustomerIds(prev => prev.filter(id => !filteredSet.has(id)));
    } else {
      setSelectedCustomerIds(prev => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const isPrintingSelected = selectedCustomers.length > 0;
  const customersToPrint = isPrintingSelected ? selectedCustomers : filteredCustomers;

  const printTotalReceivable = useMemo(
    () => customersToPrint.reduce((sum, c) => sum + (parseFloat(c.balance) > 0 ? parseFloat(c.balance) : 0), 0),
    [customersToPrint]
  );

  const printTotalAdvance = useMemo(
    () => customersToPrint.reduce((sum, c) => sum + (parseFloat(c.balance) < 0 ? Math.abs(parseFloat(c.balance)) : 0), 0),
    [customersToPrint]
  );

  const printNetBalance = printTotalReceivable - printTotalAdvance;

  // Open customer's General Ledger
  const openLedger = async (customer, filter = "today") => {
    const todayDate = new Date().toLocaleDateString('en-CA');
    setSelectedCustomer(customer);
    setLedgerFilter(filter);
    setLedgerSearch("");
    setLedgerFrom(filter === 'today' ? todayDate : "");
    setLedgerTo(filter === 'today' ? todayDate : "");
    setShowLedgerModal(true);
    setLedgerData([]);
    setLedgerLoading(true);

    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const res = await fetch(`${API_BASE_URL}/sales/ledger/${customer.id}`, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data)) {
        setLedgerData(data);
      } else {
        setLedgerData([]);
      }
    } catch (err) {
      console.error("Failed to fetch ledger:", err);
      setLedgerData([]);
    } finally {
      setLedgerLoading(false);
    }
  };

  const applyLedgerFilter = (filterKey) => {
    setLedgerFilter(filterKey);
    const today = new Date();
    if (filterKey === 'all') {
      setLedgerFrom("");
      setLedgerTo("");
    } else if (filterKey === 'today') {
      const t = today.toLocaleDateString('en-CA');
      setLedgerFrom(t);
      setLedgerTo(t);
    } else if (filterKey === 'yesterday') {
      const y = new Date();
      y.setDate(today.getDate() - 1);
      const yt = y.toLocaleDateString('en-CA');
      setLedgerFrom(yt);
      setLedgerTo(yt);
    } else if (filterKey === 'week') {
      const w = new Date();
      w.setDate(today.getDate() - 7);
      setLedgerFrom(w.toLocaleDateString('en-CA'));
      setLedgerTo(today.toLocaleDateString('en-CA'));
    } else if (filterKey === 'month') {
      setLedgerFrom(new Date(today.getFullYear(), today.getMonth(), 1).toLocaleDateString('en-CA'));
      setLedgerTo(today.toLocaleDateString('en-CA'));
    }
  };

  const liveBalance = useMemo(() => {
    const bal = parseFloat(selectedCustomer?.balance);
    return isNaN(bal) ? 0 : bal;
  }, [selectedCustomer?.balance]);

  const sortedLedgerData = useMemo(() => {
    const sortedAsc = [...ledgerData].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const historySum = sortedAsc.reduce(
      (sum, r) => sum + ((parseFloat(r.net_amount) || 0) - (parseFloat(r.paid_amount) || 0)),
      0
    );
    const absoluteBaseOpeningBal = liveBalance - historySum;

    let running = absoluteBaseOpeningBal;
    const enriched = sortedAsc.map(row => {
      const debit = parseFloat(row.net_amount) || 0;
      const credit = parseFloat(row.paid_amount) || 0;
      running += (debit - credit);
      let parsedItems = Array.isArray(row.items) ? row.items : [];
      if (typeof row.items === 'string') {
        try { parsedItems = JSON.parse(row.items) || []; } catch (e) { parsedItems = []; }
      }
      return { ...row, items: parsedItems, running_balance: running };
    });

    if (ledgerFilter === 'all') return enriched;

    return enriched.filter(row => {
      if (!row.created_at) return false;
      const rowDateStr = new Date(row.created_at).toLocaleDateString('en-CA');
      const today = new Date();
      const todayStr = today.toLocaleDateString('en-CA');

      if (ledgerFilter === 'custom' && ledgerFrom && ledgerTo) {
        return rowDateStr >= ledgerFrom && rowDateStr <= ledgerTo;
      }
      if (ledgerFilter === 'today') return rowDateStr === todayStr;
      if (ledgerFilter === 'yesterday') {
        const y = new Date();
        y.setDate(today.getDate() - 1);
        return rowDateStr === y.toLocaleDateString('en-CA');
      }
      if (ledgerFilter === 'week') {
        const w = new Date();
        w.setDate(today.getDate() - 7);
        return rowDateStr >= w.toLocaleDateString('en-CA') && rowDateStr <= todayStr;
      }
      if (ledgerFilter === 'month') {
        const ms = new Date(today.getFullYear(), today.getMonth(), 1);
        return rowDateStr >= ms.toLocaleDateString('en-CA') && rowDateStr <= todayStr;
      }
      return true;
    });
  }, [ledgerData, liveBalance, ledgerFilter, ledgerFrom, ledgerTo]);

  const filteredLedgerData = useMemo(() => {
    if (!ledgerSearch.trim()) return sortedLedgerData;
    const term = ledgerSearch.trim().toLowerCase();
    const numericTerm = term.replace(/,/g, '');

    const matchesAmt = (val) => {
      if (val === null || val === undefined || val === '') return false;
      const num = parseFloat(val);
      if (isNaN(num)) return false;
      const absNum = Math.abs(num);
      return String(absNum).includes(numericTerm) || absNum.toLocaleString().toLowerCase().includes(term);
    };

    return sortedLedgerData.filter(row => {
      const dateStr = row.created_at ? formatDate(row.created_at).toLowerCase() : '';
      const billIdStr = `sale#:${row.id} #sal-${row.id}`.toLowerCase();
      const payIdStr = `pym-${row.id} #pay-${row.id}`.toLowerCase();
      const vehicleStr = `${row.vehicle_number || ''} ${row.vehicle_number2 || ''}`.toLowerCase();
      const paymentTypeStr = (row.payment_type || '').toLowerCase();
      const notesStr = `${row.notes || ''} ${row.description || ''}`.toLowerCase();

      if (
        dateStr.includes(term) ||
        billIdStr.includes(term) ||
        payIdStr.includes(term) ||
        vehicleStr.includes(term) ||
        paymentTypeStr.includes(term) ||
        notesStr.includes(term) ||
        matchesAmt(row.net_amount) ||
        matchesAmt(row.paid_amount) ||
        matchesAmt(row.running_balance)
      ) {
        return true;
      }

      const items = Array.isArray(row.items) ? row.items : [];
      return items.some(item =>
        formatItemName(item.brand, item.name || item.product_name).toLowerCase().includes(term) ||
        String(item.qty || '').includes(numericTerm) ||
        matchesAmt(item.rate)
      );
    });
  }, [sortedLedgerData, ledgerSearch]);

  const fmtShortDate = (dInput) => {
    if (!dInput) return '—';
    const out = formatDate(dInput);
    return out === '-' ? '—' : out;
  };

  return (
    <div className="module-page">
      {/* Main Balance Sheet View (hidden when printing) */}
      <div className="no-print">
        <div className="module-header">
          <div className="module-title">
            <div className="module-icon" style={{ background: 'linear-gradient(135deg, #059669 0%, #047857 100%)', color: '#ffffff' }}>
              <FileSpreadsheet size={26} />
            </div>
            <div>
              <h1>Customer Balance Sheet</h1>
              <p>Click any customer row to immediately open their complete General Ledger</p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {isAdmin && (
              <div className="counter-switcher">
                <button className={activeCounter === 'All' ? 'active' : ''} onClick={() => setActiveCounter('All')}>All Counters</button>
                <button className={activeCounter === 'Wholesale' ? 'active' : ''} onClick={() => setActiveCounter('Wholesale')}>Wholesale</button>
                <button className={activeCounter === 'Retail 1' ? 'active' : ''} onClick={() => setActiveCounter('Retail 1')}>Retail 1</button>
              </div>
            )}
            {isPrintingSelected && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setSelectedCustomerIds([])}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 14px', borderColor: '#fca5a5', color: '#b91c1c', background: '#fef2f2' }}
              >
                <X size={16} /> Clear ({selectedCustomers.length})
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => { setTransferFromCustomer(null); setShowTransferModal(true); }}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 15px', background: '#eef2ff', color: '#4338ca', borderColor: '#c7d2fe', fontWeight: 700 }}
            >
              <ArrowRightLeft size={17} /> Transfer Stock
            </button>
            <button
              className="btn-secondary"
              onClick={() => window.print()}
              style={isPrintingSelected
                ? { display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 16px', background: '#059669', color: '#ffffff', borderColor: '#047857', fontWeight: 700 }
                : { display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 16px' }
              }
            >
              <Printer size={17} /> {isPrintingSelected ? `Print Selected (${selectedCustomers.length})` : 'Print Balance Sheet'}
            </button>
          </div>
        </div>

        <div className="counter-switcher">
          {['All', 'Wholesale', 'Retail 1'].map(tab => (
            <button
              key={tab}
              type="button"
              className={activeCounter === tab ? 'active' : ''}
              onClick={() => setActiveCounter(tab)}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Summary KPI Cards */}
        <div className="stats-grid-pos">
          <div className="pos-stat-card">
            <div className="icon blue"><UsersIcon size={24} /></div>
            <div className="info">
              <span className="label">Total Customers</span>
              <span className="value">{filteredCustomers.length}</span>
            </div>
          </div>
          <div className="pos-stat-card">
            <div className="icon red"><AlertTriangle size={24} /></div>
            <div className="info">
              <span className="label">Total Receivable (Due)</span>
              <span className="value">Rs. {Math.round(totalReceivable).toLocaleString()}</span>
            </div>
          </div>
          <div className="pos-stat-card">
            <div className="icon green"><Banknote size={24} /></div>
            <div className="info">
              <span className="label">Total Advance (Credit)</span>
              <span className="value">Rs. {Math.round(totalAdvance).toLocaleString()}</span>
            </div>
          </div>
          <div className="pos-stat-card">
            <div className="icon orange"><TrendingUp size={24} /></div>
            <div className="info">
              <span className="label">Net Outstanding</span>
              <span className="value">
                Rs. {Math.round(Math.abs(netBalance)).toLocaleString()} {netBalance > 0 ? 'Dr' : netBalance < 0 ? 'Cr' : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="pos-table-actions">
          <div className="search-bar" style={{ flex: 1, minWidth: '240px' }}>
            <Search size={18} />
            <input
              type="text"
              placeholder="Search by customer name, CNIC, phone, or address..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="filter-group" style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              value={balanceFilter}
              onChange={(e) => setBalanceFilter(e.target.value)}
              style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 600, fontSize: '0.88rem', color: '#1e293b' }}
            >
              <option value="all">All Balances</option>
              <option value="nonzero">Non-Zero Only (Due / Advance)</option>
              <option value="receivable">Receivable / Due Only</option>
              <option value="advance">Advance / Credit Only</option>
              <option value="zero">Clear / Zero Only</option>
              <option value="high_to_low">High to Low</option>
              <option value="low_to_high">Low to High</option>
            </select>
          </div>
        </div>

        {/* Selected Customers Banner */}
        {isPrintingSelected && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              marginBottom: '12px',
              padding: '10px 16px',
              borderRadius: '12px',
              background: '#ecfdf5',
              border: '1px solid #6ee7b7',
              color: '#065f46'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.88rem' }}>
              <strong style={{ fontSize: '0.94rem' }}>
                ✓ {selectedCustomers.length} {selectedCustomers.length === 1 ? 'Customer' : 'Customers'} Selected
              </strong>
              <span>•</span>
              <span>Receivable: <strong>Rs. {Math.round(printTotalReceivable).toLocaleString()}</strong></span>
              <span>•</span>
              <span>Advance: <strong>Rs. {Math.round(printTotalAdvance).toLocaleString()}</strong></span>
              <span>•</span>
              <span>
                Net: <strong>Rs. {Math.round(Math.abs(printNetBalance)).toLocaleString()} {printNetBalance > 0 ? 'Dr' : printNetBalance < 0 ? 'Cr' : ''}</strong>
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#059669',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  cursor: 'pointer'
                }}
              >
                <Printer size={15} /> Print Selected ({selectedCustomers.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedCustomerIds([])}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid #a7f3d0',
                  background: '#ffffff',
                  color: '#047857',
                  fontWeight: 600,
                  fontSize: '0.82rem',
                  cursor: 'pointer'
                }}
              >
                <X size={14} /> Clear
              </button>
            </div>
          </div>
        )}

        {/* Clickable Balance Sheet Table */}
        <div className="module-table-container" style={{ padding: '18px', background: 'white', borderRadius: '16px', boxShadow: '0 4px 12px rgba(15,23,42,0.05)' }}>
          <DataTable
            value={tableRows}
            dataKey="id"
            loading={loadingList}
            paginator
            rows={25}
            rowsPerPageOptions={[15, 25, 50, 100]}
            stripedRows
            rowHover
            responsiveLayout="scroll"
            className="p-datatable-sm"
            emptyMessage="No customers found matching your filter."
            onRowClick={(e) => {
              if (e.originalEvent?.target?.closest?.('.bs-select-cell')) return;
              openLedger(e.data);
            }}
            rowClassName={(rec) => rec._selected ? 'cursor-pointer bs-selected-row' : 'cursor-pointer'}
            pt={{
              bodyRow: { style: { cursor: 'pointer' } }
            }}
          >
            <Column
              field="_selected"
              headerClassName="bs-select-cell"
              bodyClassName="bs-select-cell"
              header={
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSelectAllFiltered();
                  }}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: '2px' }}
                  title={allFilteredSelected ? 'Deselect all visible customers' : 'Select all visible customers'}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={allFilteredSelected ? 'true' : someFilteredSelected ? 'mixed' : 'false'}
                    aria-label="Select all customers"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelectAllFiltered();
                    }}
                    style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '5px',
                      border: (allFilteredSelected || someFilteredSelected) ? '2px solid #059669' : '2px solid #94a3b8',
                      background: (allFilteredSelected || someFilteredSelected) ? '#059669' : '#ffffff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      padding: 0,
                      transition: 'all 0.12s ease'
                    }}
                  >
                    {allFilteredSelected && <Check size={13} strokeWidth={3} color="#ffffff" />}
                    {someFilteredSelected && <Minus size={13} strokeWidth={3} color="#ffffff" />}
                  </button>
                </div>
              }
              body={(rec) => {
                const isSelected = Boolean(rec._selected);
                return (
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCustomerSelection(rec.id);
                    }}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px', cursor: 'pointer' }}
                    title={isSelected ? `Unselect ${rec.name}` : `Select ${rec.name}`}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isSelected}
                      aria-label={`Select ${rec.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCustomerSelection(rec.id);
                      }}
                      style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '5px',
                        border: isSelected ? '2px solid #059669' : '2px solid #94a3b8',
                        background: isSelected ? '#059669' : '#ffffff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        padding: 0,
                        transition: 'all 0.12s ease'
                      }}
                    >
                      {isSelected && <Check size={13} strokeWidth={3} color="#ffffff" />}
                    </button>
                  </div>
                );
              }}
              style={{ width: '50px', textAlign: 'center' }}
            />
            <Column
              header="Sr#"
              body={(_, options) => (
                <span style={{ fontWeight: 700, color: '#64748b' }}>{options.rowIndex + 1}</span>
              )}
              style={{ width: '58px', textAlign: 'center' }}
            />
            <Column
              field="name"
              header="Customer Name"
              sortable
              body={(rec) => {
                const overdueInfo = checkCustomerOverdue(rec);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.96rem', color: '#0f172a' }}>{rec.name}</span>
                      {overdueInfo.isOverdue && (
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          color: '#b91c1c',
                          background: '#fee2e2',
                          border: '1px solid #fca5a5',
                          padding: '1px 7px',
                          borderRadius: '999px'
                        }}>
                          {overdueInfo.days >= 10 ? `${overdueInfo.days} Din Overdue` : '10+ Din Overdue'}
                        </span>
                      )}
                    </div>
                    {rec.address && (
                      <span style={{ fontSize: '0.76rem', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <MapPin size={11} /> {rec.address}
                      </span>
                    )}
                  </div>
                );
              }}
            />
            <Column
              field="phone"
              header="Phone Number"
              sortable
              body={(rec) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', fontWeight: 600, color: '#334155' }}>
                    <Phone size={13} color="#64748b" /> {rec.phone || '—'}
                  </span>
                  {rec.phone2 && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: '#475569' }}>
                      <Phone size={11} color="#94a3b8" /> {rec.phone2}
                    </span>
                  )}
                  {rec.phone3 && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: '#475569' }}>
                      <Phone size={11} color="#94a3b8" /> {rec.phone3}
                    </span>
                  )}
                </div>
              )}
            />
            <Column
              field="cnic"
              header="CNIC Number"
              sortable
              body={(rec) => (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.88rem',
                  fontWeight: rec.cnic ? 600 : 400,
                  color: rec.cnic ? '#1e293b' : '#94a3b8'
                }}>
                  <CreditCard size={13} color="#64748b" /> {rec.cnic || '—'}
                </span>
              )}
            />
            {isAdmin && activeCounter === 'All' && (
              <Column
                field="module_type"
                header="Counter"
                sortable
                body={(rec) => {
                  const isRetail = (rec.module_type || '').toLowerCase().includes('retail');
                  return (
                    <span style={{
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      padding: '3px 9px',
                      borderRadius: '999px',
                      background: isRetail ? '#fef3c7' : '#dbeafe',
                      color: isRetail ? '#92400e' : '#1e40af',
                      border: `1px solid ${isRetail ? '#fcd34d' : '#93c5fd'}`
                    }}>
                      {rec.module_type || 'Wholesale'}
                    </span>
                  );
                }}
                style={{ width: '115px' }}
              />
            )}
            <Column
              field="balance"
              header="Balance"
              sortable
              body={(rec) => {
                const bal = parseFloat(rec.balance || 0);
                const isDue = bal > 0;
                const isAdv = bal < 0;
                return (
                  <div style={{ textAlign: 'right' }}>
                    <span style={{
                      fontWeight: 800,
                      fontSize: '0.98rem',
                      color: isDue ? '#dc2626' : isAdv ? '#16a34a' : '#64748b'
                    }}>
                      Rs. {Math.abs(bal).toLocaleString()}
                    </span>
                    <div style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      color: isDue ? '#b91c1c' : isAdv ? '#15803d' : '#94a3b8'
                    }}>
                      {isDue ? 'Receivable (Dr)' : isAdv ? 'Advance (Cr)' : 'Clear'}
                    </div>
                  </div>
                );
              }}
              style={{ textAlign: 'right', width: '165px' }}
            />
            <Column
              header="Ledger"
              body={(rec) => (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openLedger(rec);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid #bfdbfe',
                    background: '#eff6ff',
                    color: '#1d4ed8',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer'
                  }}
                >
                  <FileText size={13} /> Ledger <ChevronRight size={13} />
                </button>
              )}
              style={{ textAlign: 'center', width: '115px' }}
            />
          </DataTable>
        </div>
      </div>

      {/* Print-Only Customer Balance Sheet (only rendered when Ledger Modal is NOT open) */}
      {!showLedgerModal && (
        <div className="print-only" style={{ padding: '18px', color: '#000', fontFamily: 'Arial, sans-serif' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '14px' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>HAJI CEMENT TRADERS</h2>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#333', marginTop: '2px' }}>
                CUSTOMER BALANCE SHEET ({isAdmin ? activeCounter : (user?.module_type || 'Wholesale')}){isPrintingSelected ? ` — SELECTED (${customersToPrint.length})` : ''}
              </div>
              <div style={{ fontSize: '11px', color: '#333', marginTop: '4px' }}>
                Lahore - Sheikhupura - Faisalabad Rd, Kot Abdul Malik, 39250
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11.5px', lineHeight: '1.5' }}>
              <div>Tariq Mehmood: 0300-8485288 | Adeel: 0304-4556294</div>
              <div><strong>Date Generated:</strong> {formatDateTime(new Date())}</div>
              <div><strong>Total Customers:</strong> {customersToPrint.length}</div>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
            <thead>
              <tr style={{ background: '#e5e7eb' }}>
                <th style={{ border: '1px solid #000', padding: '5px 4px', textAlign: 'center', width: '36px' }}>Sr#</th>
                <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'left' }}>Customer Name</th>
                <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'left', width: '110px' }}>Phone No</th>
                <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'left', width: '125px' }}>CNIC No</th>
                <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'left' }}>Address</th>
                <th style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right', width: '115px' }}>Balance (Rs.)</th>
              </tr>
            </thead>
            <tbody>
              {customersToPrint.map((rec, idx) => {
                const bal = parseFloat(rec.balance || 0);
                return (
                  <tr key={rec.id} style={idx % 2 === 1 ? { background: '#f9fafb' } : {}}>
                    <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{idx + 1}</td>
                    <td style={{ border: '1px solid #000', padding: '4px 6px', fontWeight: 700 }}>{rec.name}</td>
                    <td style={{ border: '1px solid #000', padding: '4px 6px' }}>{[rec.phone, rec.phone2, rec.phone3].filter(Boolean).join(' / ') || '—'}</td>
                    <td style={{ border: '1px solid #000', padding: '4px 6px' }}>{rec.cnic || '—'}</td>
                    <td style={{ border: '1px solid #000', padding: '4px 6px' }}>{rec.address || '—'}</td>
                    <td style={{ border: '1px solid #000', padding: '4px 6px', textAlign: 'right', fontWeight: 700 }}>
                      {Math.abs(bal).toLocaleString()} {bal > 0 ? 'Dr' : bal < 0 ? 'Cr' : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr style={{ background: '#e5e7eb', fontWeight: 800 }}>
                <td colSpan="5" style={{ border: '1px solid #000', padding: '6px 8px', textAlign: 'right' }}>
                  Total Receivable: Rs. {Math.round(printTotalReceivable).toLocaleString()} | Total Advance: Rs. {Math.round(printTotalAdvance).toLocaleString()} | Net Balance:
                </td>
                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'right' }}>
                  {Math.round(Math.abs(printNetBalance)).toLocaleString()} {printNetBalance > 0 ? 'Dr' : printNetBalance < 0 ? 'Cr' : ''}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* General Ledger Modal (opens immediately when clicking any customer row) */}
      {showLedgerModal && selectedCustomer && (() => {
        const firstVisibleRow = sortedLedgerData[0];
        const periodOpeningBal = firstVisibleRow
          ? (parseFloat(firstVisibleRow.running_balance || 0) - ((parseFloat(firstVisibleRow.net_amount) || 0) - (parseFloat(firstVisibleRow.paid_amount) || 0)))
          : liveBalance;

        const fromDateDisplay = ledgerFrom
          ? fmtShortDate(ledgerFrom)
          : (filteredLedgerData[0]?.created_at ? fmtShortDate(filteredLedgerData[0].created_at) : fmtShortDate(new Date()));
        const toDateDisplay = ledgerTo
          ? fmtShortDate(ledgerTo)
          : (filteredLedgerData[filteredLedgerData.length - 1]?.created_at ? fmtShortDate(filteredLedgerData[filteredLedgerData.length - 1].created_at) : fmtShortDate(new Date()));

        const totalPeriodDebit = filteredLedgerData.reduce(
          (sum, r) => sum + (parseFloat(r.net_amount) > 0 ? parseFloat(r.net_amount) : 0),
          0
        );
        const totalPeriodCredit = filteredLedgerData.reduce((sum, r) => {
          const net = parseFloat(r.net_amount) || 0;
          const paid = parseFloat(r.paid_amount) || 0;
          return sum + (net < 0 ? Math.abs(net) : (paid > 0 ? paid : 0));
        }, 0);

        const ledgerHeaderGroup = (
          <ColumnGroup>
            <Row>
              <Column header="Sr#" rowSpan={2} style={{ width: '48px', textAlign: 'center' }} />
              <Column header="Date" rowSpan={2} style={{ width: '96px', textAlign: 'center' }} />
              <Column header="DESCRIPTION" colSpan={5} style={{ textAlign: 'center', background: '#e0e7ff', color: '#1e3a8a', letterSpacing: '0.08em' }} />
              <Column header="Debit" rowSpan={2} style={{ width: '105px', textAlign: 'right' }} />
              <Column header="Credit" rowSpan={2} style={{ width: '105px', textAlign: 'right' }} />
              <Column header="Balance" rowSpan={2} style={{ width: '115px', textAlign: 'right' }} />
            </Row>
            <Row>
              <Column header="Product" style={{ minWidth: '175px' }} />
              <Column header="Qty" style={{ width: '65px', textAlign: 'center' }} />
              <Column header="Rate" style={{ width: '75px', textAlign: 'right' }} />
              <Column header="Vehicle No" style={{ width: '100px' }} />
              <Column header="Receipt No" style={{ width: '95px' }} />
            </Row>
          </ColumnGroup>
        );

        const ledgerFooterGroup = (
          <ColumnGroup>
            <Row>
              <Column footer="Totals:" colSpan={7} footerStyle={{ textAlign: 'right', fontWeight: 800, color: '#1e293b' }} />
              <Column footer={`Rs. ${totalPeriodDebit.toLocaleString()}`} footerStyle={{ textAlign: 'right', fontWeight: 800, color: '#dc2626' }} />
              <Column footer={`Rs. ${totalPeriodCredit.toLocaleString()}`} footerStyle={{ textAlign: 'right', fontWeight: 800, color: '#16a34a' }} />
              <Column
                footer={
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.95rem', color: liveBalance > 0 ? '#dc2626' : '#16a34a' }}>
                      Rs. {Math.abs(liveBalance).toLocaleString()}
                    </div>
                    <small style={{ fontSize: '0.62rem', fontWeight: 600, color: '#64748b' }}>
                      {liveBalance > 0 ? 'Receivable' : liveBalance < 0 ? 'Advance' : 'Clear'}
                    </small>
                  </div>
                }
                footerStyle={{ textAlign: 'right' }}
              />
            </Row>
          </ColumnGroup>
        );

        const datatableRows = [
          ...(!ledgerSearch.trim() ? [{
            id: 'opening',
            isOpening: true,
            created_at: null,
            items: [],
            vehicle_number: null,
            paid_amount: 0,
            total_amount: 0,
            running_balance: periodOpeningBal
          }] : []),
          ...filteredLedgerData
        ];

        return (
          <div className="modal-overlay" onClick={() => { setShowLedgerModal(false); setIsLedgerMaximized(false); }}>
            <div
              className="modal"
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: isLedgerMaximized ? '100vw' : '1280px',
                width: isLedgerMaximized ? '100vw' : '96%',
                height: isLedgerMaximized ? '100vh' : 'auto',
                maxHeight: isLedgerMaximized ? '100vh' : '90vh',
                borderRadius: isLedgerMaximized ? '0' : '20px',
                margin: isLedgerMaximized ? '0' : 'auto',
                transition: 'all 0.2s ease-in-out'
              }}
            >
              <div className="modal-header no-print">
                <div className="header-info" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <UsersIcon size={24} color="#2563eb" />
                  <h3>Customer Ledger: {selectedCustomer.name}</h3>
                </div>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => { setTransferFromCustomer(selectedCustomer); setShowTransferModal(true); }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: '1px solid #c7d2fe',
                      background: '#eef2ff',
                      color: '#4338ca',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      cursor: 'pointer'
                    }}
                  >
                    <ArrowRightLeft size={15} /> Transfer Stock
                  </button>
                  <SendLedgerWhatsAppButton
                    customer={selectedCustomer}
                    rows={filteredLedgerData}
                    periodOpeningBal={periodOpeningBal}
                    liveBalance={liveBalance}
                    fromDateDisplay={fromDateDisplay}
                    toDateDisplay={toDateDisplay}
                    filterKey={ledgerFilter}
                  />
                  <button
                    className="btn-secondary"
                    onClick={() => window.print()}
                    style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Printer size={16} /> Print Ledger
                  </button>
                  <button
                    className="btn-secondary"
                    onClick={() => setIsLedgerMaximized(!isLedgerMaximized)}
                    title={isLedgerMaximized ? "Restore Normal Size" : "Maximize / Fullscreen"}
                    style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f1f5f9', border: '1px solid #cbd5e1', cursor: 'pointer', borderRadius: '8px' }}
                  >
                    {isLedgerMaximized ? <Minimize2 size={18} color="#475569" /> : <Maximize2 size={18} color="#475569" />}
                  </button>
                  <button className="modal-close" onClick={() => { setShowLedgerModal(false); setIsLedgerMaximized(false); }}>
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Print-Only Classic General Ledger */}
              <div className="ledger-report print-only" style={{ padding: '16px', color: '#000', fontFamily: 'Arial, sans-serif' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px', borderBottom: '2px solid #000', paddingBottom: '10px' }}>
                  <div>
                    <h2 style={{ margin: '0', fontSize: '18px', fontWeight: 800, letterSpacing: '0.03em' }}>HAJI CEMENT TRADERS</h2>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#333', marginBottom: '8px' }}>GENERAL LEDGER</div>
                    <table style={{ borderCollapse: 'collapse', fontSize: '12px', lineHeight: '1.45' }}>
                      <tbody>
                        <tr><td style={{ fontWeight: 700, paddingRight: '12px' }}>Customer Name:</td><td style={{ fontWeight: 700 }}>{selectedCustomer.name}</td></tr>
                        <tr><td style={{ fontWeight: 700, paddingRight: '12px' }}>Customer Address:</td><td>{selectedCustomer.address || '—'}</td></tr>
                        <tr><td style={{ fontWeight: 700, paddingRight: '12px' }}>Contact No:</td><td>{[selectedCustomer.phone, selectedCustomer.phone2, selectedCustomer.phone3].filter(Boolean).join(' / ') || '—'}</td></tr>
                        <tr><td style={{ fontWeight: 700, paddingRight: '12px' }}>CNIC No:</td><td>{selectedCustomer.cnic || '—'}</td></tr>
                      </tbody>
                    </table>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: '12px' }}>
                    <div style={{ fontSize: '10.5px', color: '#333', marginBottom: '8px', lineHeight: '1.4' }}>
                      <div>Tariq Mehmood: 0300-8485288 | Adeel: 0304-4556294</div>
                      <div>Lahore - Sheikhupura - Faisalabad Rd, Kot Abdul Malik, 39250</div>
                    </div>
                    <table style={{ borderCollapse: 'collapse', marginLeft: 'auto', fontSize: '12px', lineHeight: '1.5' }}>
                      <tbody>
                        <tr><td style={{ fontWeight: 700, paddingRight: '14px', textAlign: 'left' }}>From Date:</td><td style={{ textAlign: 'right' }}>{fromDateDisplay}</td></tr>
                        <tr><td style={{ fontWeight: 700, paddingRight: '14px', textAlign: 'left' }}>To Date:</td><td style={{ textAlign: 'right' }}>{toDateDisplay}</td></tr>
                        <tr>
                          <td style={{ fontWeight: 700, paddingRight: '14px', textAlign: 'left', paddingTop: '4px' }}>Opening:</td>
                          <td style={{ textAlign: 'right', fontWeight: 700, paddingTop: '4px' }}>
                            {periodOpeningBal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', marginTop: '6px' }}>
                  <thead>
                    <tr style={{ background: '#e5e7eb' }}>
                      <th rowSpan="2" style={{ border: '1px solid #000', padding: '5px 4px', textAlign: 'center', width: '34px' }}>Sr#</th>
                      <th rowSpan="2" style={{ border: '1px solid #000', padding: '5px 4px', textAlign: 'center', width: '74px' }}>Date</th>
                      <th colSpan="5" style={{ border: '1px solid #000', padding: '4px', textAlign: 'center', letterSpacing: '0.06em' }}>DESCRIPTION</th>
                      <th rowSpan="2" style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right', width: '76px' }}>Debit</th>
                      <th rowSpan="2" style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right', width: '76px' }}>Credit</th>
                      <th rowSpan="2" style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right', width: '82px' }}>Balance</th>
                    </tr>
                    <tr style={{ background: '#f3f4f6' }}>
                      <th style={{ border: '1px solid #000', padding: '4px 6px', textAlign: 'left' }}>Product</th>
                      <th style={{ border: '1px solid #000', padding: '4px 4px', textAlign: 'center', width: '48px' }}>Qty</th>
                      <th style={{ border: '1px solid #000', padding: '4px 4px', textAlign: 'right', width: '56px' }}>Rate</th>
                      <th style={{ border: '1px solid #000', padding: '4px 6px', textAlign: 'center', width: '82px' }}>Vehicle No</th>
                      <th style={{ border: '1px solid #000', padding: '4px 6px', textAlign: 'center', width: '74px' }}>Receipt No</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>1</td>
                      <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{fromDateDisplay}</td>
                      <td style={{ border: '1px solid #000', padding: '4px 6px', fontWeight: 700 }}>Opening Balance:</td>
                      <td style={{ border: '1px solid #000', padding: '4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '4px 6px', textAlign: 'right', fontWeight: 700 }}>
                        {Math.abs(periodOpeningBal).toLocaleString()}{periodOpeningBal < 0 ? ' Cr' : ''}
                      </td>
                    </tr>

                    {filteredLedgerData.map((row, index) => {
                      const items = Array.isArray(row.items) ? row.items : [];
                      const isReturn = parseFloat(row.net_amount) < 0;
                      const isPaymentOnly = parseFloat(row.net_amount) === 0 && parseFloat(row.paid_amount) > 0 && items.length === 0;
                      const debitVal = !isReturn && parseFloat(row.net_amount) > 0 ? parseFloat(row.net_amount) : 0;
                      const creditVal = isReturn ? Math.abs(parseFloat(row.net_amount)) : (parseFloat(row.paid_amount) > 0 ? parseFloat(row.paid_amount) : 0);
                      const receiptLabel = isReturn ? `RET-${row.id}` : isPaymentOnly ? `PYM-${row.id}` : `Sale#:${row.id}`;
                      const vehicleLabel = row.vehicle_number && row.vehicle_number2
                        ? `${row.vehicle_number}/${row.vehicle_number2}`
                        : (row.vehicle_number || '');

                      const productText = isReturn
                        ? (items.length > 0 ? `Return: ${items.map(i => formatItemName(i.brand, i.name)).join(', ')}` : 'Stock Return')
                        : items.length > 0
                          ? items.map(i => formatItemName(i.brand, i.name)).join(', ')
                          : row.payment_type && (row.payment_type.includes('Adjustment') || row.payment_type.includes('Manual Adjustment'))
                            ? row.payment_type
                            : `CASH RECEIVE${row.payment_type && row.payment_type !== 'Cash' ? ` (${row.payment_type})` : ''}`;

                      const qtyText = items.length > 0 ? items.map(i => Math.abs(parseFloat(i.qty || 0))).join(', ') : '';
                      const rateText = items.length > 0 ? items.map(i => parseFloat(i.rate || 0).toLocaleString()).join(', ') : '';
                      const runBal = parseFloat(row.running_balance || 0);

                      return (
                        <tr key={row.id} style={index % 2 === 1 ? { background: '#f9fafb' } : {}}>
                          <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{index + 2}</td>
                          <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{fmtShortDate(row.created_at)}</td>
                          <td style={{ border: '1px solid #000', padding: '4px 6px' }}>{productText}</td>
                          <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{qtyText}</td>
                          <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'right' }}>{rateText}</td>
                          <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{vehicleLabel}</td>
                          <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{receiptLabel}</td>
                          <td style={{ border: '1px solid #000', padding: '4px 6px', textAlign: 'right' }}>
                            {debitVal > 0 ? debitVal.toLocaleString() : ''}
                          </td>
                          <td style={{ border: '1px solid #000', padding: '4px 6px', textAlign: 'right' }}>
                            {creditVal > 0 ? creditVal.toLocaleString() : ''}
                          </td>
                          <td style={{ border: '1px solid #000', padding: '4px 6px', textAlign: 'right', fontWeight: 700 }}>
                            {Math.abs(runBal).toLocaleString()}{runBal < 0 ? ' Cr' : ''}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr style={{ background: '#e5e7eb', fontWeight: 800 }}>
                      <td colSpan="7" style={{ border: '1px solid #000', padding: '5px 8px', textAlign: 'right' }}>Totals:</td>
                      <td style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right' }}>{totalPeriodDebit.toLocaleString()}</td>
                      <td style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right' }}>{totalPeriodCredit.toLocaleString()}</td>
                      <td style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right' }}>
                        {Math.abs(liveBalance).toLocaleString()} {liveBalance > 0 ? 'Dr' : liveBalance < 0 ? 'Cr' : ''}
                      </td>
                    </tr>
                  </tfoot>
                </table>
                <div style={{ marginTop: '36px', display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <div style={{ borderTop: '1px solid #000', width: '180px', textAlign: 'center', paddingTop: '5px' }}>Customer Signature</div>
                  <div style={{ borderTop: '1px solid #000', width: '180px', textAlign: 'center', paddingTop: '5px' }}>Authorized Signature</div>
                </div>
              </div>

              {/* On-Screen Interactive Ledger Body */}
              <div className="detail-body no-print" style={{ padding: '24px' }}>
                <div className="profit-filter-bar" style={{ marginBottom: '16px', padding: '10px', background: '#f8fafc', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span className="filter-label" style={{ fontWeight: 600, color: '#64748b' }}>📅 Period:</span>
                  {[
                    { key: 'all', label: 'All Time' },
                    { key: 'today', label: 'Today' },
                    { key: 'yesterday', label: 'Yesterday' },
                    { key: 'week', label: '7 Days' },
                    { key: 'month', label: 'Month' },
                    { key: 'custom', label: 'Custom' },
                  ].map(f => (
                    <button
                      key={f.key}
                      onClick={() => applyLedgerFilter(f.key)}
                      className={`filter-btn ${ledgerFilter === f.key ? 'active' : ''}`}
                      style={{
                        padding: '4px 12px',
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0',
                        fontSize: '0.85rem',
                        background: ledgerFilter === f.key ? '#3b82f6' : 'white',
                        color: ledgerFilter === f.key ? 'white' : '#64748b',
                        cursor: 'pointer'
                      }}
                    >
                      {f.label}
                    </button>
                  ))}

                  {ledgerFilter === 'custom' && (
                    <div className="custom-date-row" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <DateInput value={ledgerFrom} onChange={e => setLedgerFrom(e.target.value)} style={{ padding: '2px 8px', borderRadius: '4px', border: '1px solid #cbd5e1' }} />
                      <span className="sep">→</span>
                      <DateInput value={ledgerTo} onChange={e => setLedgerTo(e.target.value)} style={{ padding: '2px 8px', borderRadius: '4px', border: '1px solid #cbd5e1' }} />
                    </div>
                  )}
                </div>

                {/* Search bar */}
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '8px 14px', background: 'white' }}>
                    <Search size={18} color="#64748b" />
                    <input
                      type="text"
                      placeholder="Search ledger by product, amount, bill no, vehicle, or date..."
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      style={{ border: 'none', outline: 'none', width: '100%', fontSize: '0.9rem', color: '#1e293b', padding: 0 }}
                    />
                    {ledgerSearch && (
                      <button type="button" onClick={() => setLedgerSearch("")} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 0 }}>
                        <X size={16} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Customer Identity Strip */}
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '12px 16px', marginBottom: '16px', fontSize: '0.84rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 14px', color: '#1e293b' }}>
                    <strong style={{ color: '#475569' }}>Customer Name:</strong><span style={{ fontWeight: 700 }}>{selectedCustomer.name}</span>
                    <strong style={{ color: '#475569' }}>Customer Address:</strong><span>{selectedCustomer.address || '—'}</span>
                    <strong style={{ color: '#475569' }}>Contact No:</strong><span>{[selectedCustomer.phone, selectedCustomer.phone2, selectedCustomer.phone3].filter(Boolean).join(' / ') || '—'}</span>
                    <strong style={{ color: '#475569' }}>CNIC No:</strong><span>{selectedCustomer.cnic || '—'}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 14px', color: '#1e293b', alignContent: 'start' }}>
                    <strong style={{ color: '#475569' }}>From Date:</strong><span style={{ textAlign: 'right', fontWeight: 600 }}>{fromDateDisplay}</span>
                    <strong style={{ color: '#475569' }}>To Date:</strong><span style={{ textAlign: 'right', fontWeight: 600 }}>{toDateDisplay}</span>
                    <strong style={{ color: '#475569' }}>Opening:</strong><span style={{ textAlign: 'right', fontWeight: 800, color: '#0f172a' }}>Rs. {periodOpeningBal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                </div>

                {ledgerLoading ? (
                  <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Loading ledger data...</div>
                ) : (
                  <div style={{ background: 'white', borderRadius: '10px', border: '1px solid #cbd5e1', overflow: 'hidden' }}>
                    <DataTable
                      value={datatableRows}
                      headerColumnGroup={ledgerHeaderGroup}
                      footerColumnGroup={ledgerFooterGroup}
                      scrollable
                      scrollHeight={isLedgerMaximized ? "calc(100vh - 360px)" : "380px"}
                      className="p-datatable-sm card-table"
                      stripedRows
                      responsiveLayout="scroll"
                      rowHover
                      style={{ fontSize: '0.88rem' }}
                      tableStyle={{ width: '100%' }}
                      emptyMessage="No records found in this period."
                    >
                      <Column
                        body={(_, options) => options.rowIndex + 1}
                        style={{ width: '48px', textAlign: 'center', fontWeight: 600, color: '#475569' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return <span style={{ fontWeight: 600, color: '#475569' }}>{fromDateDisplay}</span>;
                          return (
                            <div>
                              <div style={{ fontWeight: 600 }}>{fmtShortDate(row.created_at)}</div>
                              <small style={{ color: '#94a3b8', display: 'block', fontSize: '0.7rem' }}>
                                {new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </small>
                            </div>
                          );
                        }}
                        style={{ width: '96px', textAlign: 'center' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return <strong style={{ color: '#334155' }}>Opening Balance:</strong>;
                          const items = Array.isArray(row.items) ? row.items : [];
                          if (items.length > 0) {
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                {items.map((item, idx) => (
                                  <div key={idx} style={{ fontWeight: 600, color: '#1e293b', fontSize: '0.82rem' }}>
                                    {formatItemName(item.brand, item.name)}
                                  </div>
                                ))}
                                {parseFloat(row.delivery_charges || 0) > 0 && (
                                  <div style={{ fontWeight: 700, color: '#2563eb', fontSize: '0.78rem' }}>Delivery</div>
                                )}
                                {parseFloat(row.discount || 0) > 0 && (
                                  <div style={{ fontWeight: 700, color: '#dc2626', fontSize: '0.78rem' }}>Discount</div>
                                )}
                              </div>
                            );
                          }
                          if (parseFloat(row.net_amount) < 0) {
                            return <strong style={{ color: '#d97706', fontSize: '0.84rem' }}>↩ Stock Return</strong>;
                          }
                          if (row.payment_type && (row.payment_type.includes('Adjustment') || row.payment_type.includes('Manual Adjustment'))) {
                            return <strong style={{ color: '#0284c7', fontSize: '0.84rem' }}><ClipboardList size={13} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} />{row.payment_type}</strong>;
                          }
                          return (
                            <strong style={{ color: '#059669', fontSize: '0.84rem' }}>
                              CASH RECEIVE {row.payment_type && row.payment_type !== 'Cash' ? `(${row.payment_type})` : ''}
                            </strong>
                          );
                        }}
                        style={{ minWidth: '175px' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return null;
                          const items = Array.isArray(row.items) ? row.items : [];
                          if (items.length > 0) {
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center' }}>
                                {items.map((item, idx) => <div key={idx} style={{ fontSize: '0.82rem' }}>{item.qty}</div>)}
                                {parseFloat(row.delivery_charges || 0) > 0 && <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>—</div>}
                                {parseFloat(row.discount || 0) > 0 && <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>—</div>}
                              </div>
                            );
                          }
                          return <span style={{ color: '#cbd5e1' }}>—</span>;
                        }}
                        style={{ width: '65px', textAlign: 'center' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return null;
                          const items = Array.isArray(row.items) ? row.items : [];
                          if (items.length > 0) {
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-end' }}>
                                {items.map((item, idx) => <div key={idx} style={{ fontSize: '0.82rem' }}>{parseFloat(item.rate || 0).toLocaleString()}</div>)}
                                {parseFloat(row.delivery_charges || 0) > 0 && <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>{parseFloat(row.delivery_charges).toLocaleString()}</div>}
                                {parseFloat(row.discount || 0) > 0 && <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#dc2626' }}>-{parseFloat(row.discount).toLocaleString()}</div>}
                              </div>
                            );
                          }
                          return <span style={{ color: '#cbd5e1' }}>—</span>;
                        }}
                        style={{ width: '75px', textAlign: 'right' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return null;
                          if (row.vehicle_number && row.vehicle_number2) return <span>{row.vehicle_number} / {row.vehicle_number2}</span>;
                          if (row.vehicle_number) return <span>{row.vehicle_number}</span>;
                          return <span style={{ color: '#cbd5e1' }}>—</span>;
                        }}
                        style={{ width: '100px' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return null;
                          const isTransfer = row.status === 'Transfer Out' || row.status === 'Transfer In';
                          const isReturn = !isTransfer && parseFloat(row.net_amount) < 0;
                          const isPay = !isTransfer && parseFloat(row.net_amount) === 0 && parseFloat(row.paid_amount) > 0;
                          const refLabel = isTransfer ? `TRF-${row.id}` : isReturn ? `RET-${row.id}` : isPay ? `PYM-${row.id}` : `Sale#:${row.id}`;
                          return <span style={{ fontWeight: 700, color: isTransfer ? '#6d28d9' : isPay ? '#059669' : '#1d4ed8', fontSize: '0.8rem' }}>{refLabel}</span>;
                        }}
                        style={{ width: '95px' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return null;
                          const net = parseFloat(row.net_amount) || 0;
                          return net > 0 ? <span style={{ fontWeight: 700, color: '#dc2626' }}>{net.toLocaleString()}</span> : <span style={{ color: '#cbd5e1' }}>—</span>;
                        }}
                        style={{ textAlign: 'right', width: '105px' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return null;
                          const net = parseFloat(row.net_amount) || 0;
                          const paid = parseFloat(row.paid_amount) || 0;
                          const creditVal = net < 0 ? Math.abs(net) : (paid > 0 ? paid : 0);
                          return creditVal > 0 ? <span style={{ fontWeight: 700, color: '#16a34a' }}>{creditVal.toLocaleString()}</span> : <span style={{ color: '#cbd5e1' }}>—</span>;
                        }}
                        style={{ textAlign: 'right', width: '105px' }}
                      />
                      <Column
                        body={row => {
                          const b = parseFloat(row.running_balance || 0);
                          return (
                            <span style={{ fontWeight: 800, color: b > 0 ? '#dc2626' : '#16a34a' }}>
                              {Math.abs(b).toLocaleString()}
                              {b !== 0 && <small style={{ marginLeft: '3px', fontWeight: 600, fontSize: '0.65rem' }}>{b > 0 ? 'Dr' : 'Cr'}</small>}
                            </span>
                          );
                        }}
                        style={{ textAlign: 'right', width: '115px' }}
                      />
                    </DataTable>
                  </div>
                )}
              </div>

              <div className="modal-footer no-print" style={{ padding: '12px 24px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn-secondary" onClick={() => setShowLedgerModal(false)}>Close Ledger</button>
              </div>
            </div>
          </div>
        );
      })()}
      <CustomerTransferModal
        visible={showTransferModal}
        onClose={() => setShowTransferModal(false)}
        customers={filteredCustomers.length > 0 ? filteredCustomers : customers}
        initialFromCustomer={transferFromCustomer}
        activeModule={isAdmin ? activeCounter : (user?.module_type || 'Wholesale')}
        onSuccess={async () => {
          const updated = await fetchCustomers();
          if (showLedgerModal && selectedCustomer) {
            const refreshed = (updated || []).find(c => c.id === selectedCustomer.id) || selectedCustomer;
            setSelectedCustomer(refreshed);
            openLedger(refreshed, ledgerFilter);
          }
        }}
      />
    </div>
  );
}
