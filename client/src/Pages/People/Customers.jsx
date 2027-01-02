// DYNAMIC API PATCH
const API_BASE_URL = process.env.REACT_APP_API_URL ? `${process.env.REACT_APP_API_URL}/api` : 'https://erp-backend-3rf8.onrender.com/api';

import React, { useState, useEffect, useContext, useMemo, useRef } from "react";
import {
  Users as UsersIcon, Plus, Pencil, Trash2, X, Search, Phone, Mail,
  MapPin, ChevronLeft, CreditCard, Banknote, UserPlus, Info, FileText, Printer,
  MessageCircle, ClipboardList, Maximize2, Minimize2, ArrowRightLeft
} from "lucide-react";
import { DataTable } from 'primereact/datatable';
import { Column } from 'primereact/column';
import { ColumnGroup } from 'primereact/columngroup';
import { Row } from 'primereact/row';
import ActionMenu from '../../components/ActionMenu';
import DateInput from '../../components/DateInput';
import SendLedgerWhatsAppButton from '../../components/SendLedgerWhatsAppButton';
import { sendCustomerLedgerWhatsApp } from '../../utils/sendCustomerLedgerWhatsApp';
import CustomerTransferModal from '../../components/CustomerTransferModal';
import { formatDate, formatDateTime } from '../../utils/dateUtils';
import { formatCnic } from '../../utils/cnicUtils';
import { AuthContext } from "../../context/AuthContext";
import "../../Styles/ModulePages.scss";

const API = (API_BASE_URL + "/customers");

const formatItemName = (brand, name) => {
  const b = (brand || '').trim();
  const n = (name || '').trim();
  if (!b || b === 'undefined') return n;
  if (!n) return b;

  const bLower = b.toLowerCase();
  const nLower = n.toLowerCase();

  if (nLower.includes(bLower)) {
    return n;
  }
  if (bLower.includes(nLower)) {
    return b;
  }

  return `${b} ${n}`;
};

// Check if customer has outstanding dues with no payment in 10+ days
export const checkCustomerOverdue = (customer) => {
  const balance = parseFloat(customer?.balance || 0);
  if (balance <= 0) return { isOverdue: false, days: 0 };

  const now = new Date();

  // Helper: calculate days from a date string
  const calcDays = (dateStr) => {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    return Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
  };

  // 1. Try last_payment_date first (most accurate — actual last payment)
  const paymentDays = calcDays(customer.last_payment_date);
  if (paymentDays !== null) {
    return {
      isOverdue: paymentDays >= 10,
      days: Math.max(0, paymentDays),
      neverPaid: false
    };
  }

  // 2. No payment ever — calculate from account creation date
  const createdDays = calcDays(customer.created_at);
  if (createdDays !== null) {
    return {
      isOverdue: createdDays >= 10,
      days: Math.max(0, createdDays),
      neverPaid: true
    };
  }

  // 3. Server flag fallback (when no date info available at all)
  if (customer.is_payment_overdue === true || customer.is_payment_overdue === 'true') {
    return { isOverdue: true, days: 10 };
  }

  // 4. Default: positive balance, no date info — mark as overdue
  return { isOverdue: true, days: 10, neverPaid: true };
};

const emptyForm = {
  name: "",
  phone: "",
  phone2: "",
  phone3: "",
  email: "",
  cnic: "",
  address: "",
  balance: "0",
};

export default function Customers({ type }) {
  const { user } = useContext(AuthContext);
  const ledgerReportRef = useRef(null);
  const ledgerCacheRef = useRef({});

  const [activeTab, setActiveTab] = useState(() => {
    if (type) return type;
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      if (token) {
        const payload = JSON.parse(atob(token.split('.')[1]));
        const u = payload.user || payload;
        if (u.role === 'admin') return "";
        let m = u.module_type;
        if (m === 'Wholesale & Retail 1') m = 'Wholesale';
        if (!m && u.email) {
          const em = u.email.toLowerCase();
          if (em.includes('wholesale')) m = 'Wholesale';
          else if (em.includes('retail1') || em.includes('retailsaller1')) m = 'Retail 1';
          else if (em.includes('retail2') || em.includes('retailseller2') || em.includes('wali2022')) m = 'Retail 2';
          else if (em.includes('retail3') || em.includes('retailseller3')) m = 'Retail 3';
        }
        return m || "Wholesale";
      }
    } catch (e) { }
    return "Wholesale";
  });

  useEffect(() => {
    if (type) {
      setActiveTab(type);
    } else if (user?.module_type && user?.role !== 'admin' && user.module_type !== 'Wholesale & Retail 1') {
      setActiveTab(user.module_type);
    }
  }, [type, user?.module_type, user?.email]);

  const [records, setRecords] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editId, setEditId] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  const [showLedgerModal, setShowLedgerModal] = useState(false);
  const [balanceAdjustModal, setBalanceAdjustModal] = useState(null);
  const [savingBalanceAdjust, setSavingBalanceAdjust] = useState(false);
  const [receiveStockModal, setReceiveStockModal] = useState(null);
  const [savingReceiveStock, setSavingReceiveStock] = useState(false);
  const [receiveStockSearch, setReceiveStockSearch] = useState("");
  const [editingLedgerRow, setEditingLedgerRow] = useState(null);
  const [savingLedgerEdit, setSavingLedgerEdit] = useState(false);
  const [ledgerProducts, setLedgerProducts] = useState([]);
  const [isLedgerMaximized, setIsLedgerMaximized] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [ledgerData, setLedgerData] = useState([]);
  const todayStr = new Date().toLocaleDateString('en-CA');
  const [ledgerFrom, setLedgerFrom] = useState(todayStr);
  const [ledgerTo, setLedgerTo] = useState(todayStr);
  const [ledgerFilter, setLedgerFilter] = useState("today");
  const [ledgerSearch, setLedgerSearch] = useState("");
  const liveBalance = useMemo(() => {
    const bal = parseFloat(selectedCustomer?.balance);
    return isNaN(bal) ? 0 : bal;
  }, [selectedCustomer?.balance]);

  const sortedLedgerData = useMemo(() => {
    // 1. Sort chronologically ascending (oldest first)
    const sortedAsc = [...ledgerData].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    // 2. Backtrack starting balance: Current Balance - Total Period Movements
    const historySum = sortedAsc.reduce((sum, r) => sum + ((parseFloat(r.net_amount) || 0) - (parseFloat(r.paid_amount) || 0)), 0);

    // The starting point before all available history
    const absoluteBaseOpeningBal = liveBalance - historySum;

    // 3. Generate running balance per row and pre-parse items once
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
      const rowDate = new Date(row.created_at);
      const rowDateStr = rowDate.toLocaleDateString('en-CA');
      const today = new Date();
      const todayStr = today.toLocaleDateString('en-CA');

      if (ledgerFilter === 'custom' && ledgerFrom && ledgerTo) {
        return rowDateStr >= ledgerFrom && rowDateStr <= ledgerTo;
      }
      if (ledgerFilter === 'today') {
        return rowDateStr === todayStr;
      }
      if (ledgerFilter === 'yesterday') {
        const yest = new Date(); yest.setDate(today.getDate() - 1);
        return rowDateStr === yest.toLocaleDateString('en-CA');
      }
      if (ledgerFilter === 'week') {
        const weekAgo = new Date(); weekAgo.setDate(today.getDate() - 7);
        return rowDateStr >= weekAgo.toLocaleDateString('en-CA') && rowDateStr <= todayStr;
      }
      if (ledgerFilter === 'month') {
        const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
        return rowDateStr >= monthStart.toLocaleDateString('en-CA') && rowDateStr <= todayStr;
      }
      return true;
    });
  }, [ledgerData, liveBalance, ledgerFilter, ledgerFrom, ledgerTo]);

  const filteredLedgerData = useMemo(() => {
    if (!ledgerSearch.trim()) return sortedLedgerData;
    const term = ledgerSearch.trim().toLowerCase();
    const numericTerm = term.replace(/,/g, '');

    const matchesAmount = (val) => {
      if (val === null || val === undefined || val === '') return false;
      const num = parseFloat(val);
      if (isNaN(num)) return false;
      const absNum = Math.abs(num);
      const rawStr = String(absNum);
      const formattedStr = absNum.toLocaleString().toLowerCase();
      return rawStr.includes(numericTerm) || formattedStr.includes(term);
    };

    return sortedLedgerData.filter(row => {
      const dateStr = row.created_at ? new Date(row.created_at).toLocaleDateString('en-GB').toLowerCase() : '';
      const billIdStr = `#sal-${row.id}`.toLowerCase();
      const payIdStr = `#pay-${row.id}`.toLowerCase();
      const vehicleStr = `${row.vehicle_number || ''} ${row.vehicle_number2 || ''}`.toLowerCase();
      const paymentTypeStr = (row.payment_type || '').toLowerCase();
      const notesStr = `${row.notes || ''} ${row.description || ''}`.toLowerCase();

      const isReturn = parseFloat(row.net_amount) < 0;
      const debitVal = !isReturn && parseFloat(row.net_amount) > 0 ? parseFloat(row.net_amount) : 0;
      const creditVal = isReturn ? Math.abs(parseFloat(row.net_amount)) : (parseFloat(row.paid_amount) > 0 ? parseFloat(row.paid_amount) : 0);

      if (
        dateStr.includes(term) ||
        billIdStr.includes(term) ||
        payIdStr.includes(term) ||
        String(row.id || '').toLowerCase().includes(term) ||
        vehicleStr.includes(term) ||
        paymentTypeStr.includes(term) ||
        notesStr.includes(term)
      ) {
        return true;
      }

      if (
        (debitVal > 0 && matchesAmount(debitVal)) ||
        (creditVal > 0 && matchesAmount(creditVal)) ||
        matchesAmount(row.net_amount) ||
        matchesAmount(row.paid_amount) ||
        matchesAmount(row.total_amount) ||
        matchesAmount(row.running_balance) ||
        (parseFloat(row.delivery_charges || 0) > 0 && (matchesAmount(row.delivery_charges) || 'delivery'.includes(term))) ||
        (parseFloat(row.discount || 0) > 0 && (matchesAmount(row.discount) || 'discount'.includes(term))) ||
        (parseFloat(row.steel_labour || 0) > 0 && (matchesAmount(row.steel_labour) || 'steel labour'.includes(term)))
      ) {
        return true;
      }

      let items = [];
      try {
        items = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []);
      } catch (e) { items = []; }

      for (const item of items) {
        const formattedName = formatItemName(item.brand, item.name || item.product_name).toLowerCase();
        const itemName = (item.name || item.product_name || '').toLowerCase();
        const itemBrand = (item.brand || '').toLowerCase();
        const itemTotal = (parseFloat(item.qty) || 0) * (parseFloat(item.rate) || 0);

        if (
          formattedName.includes(term) ||
          itemName.includes(term) ||
          itemBrand.includes(term) ||
          String(item.qty || '').includes(numericTerm) ||
          matchesAmount(item.rate) ||
          matchesAmount(itemTotal)
        ) {
          return true;
        }
      }

      if (isReturn && ('stock return'.includes(term) || 'refund'.includes(term))) return true;
      if (parseFloat(row.net_amount || 0) === 0 && parseFloat(row.paid_amount || 0) > 0 && 'payment received'.includes(term)) return true;

      return false;
    });
  }, [sortedLedgerData, ledgerSearch]);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [paymentRef, setPaymentRef] = useState("");
  const [paymentType, setPaymentType] = useState("Cash");
  const [bankAccounts, setBankAccounts] = useState([]);
  const [selectedBank, setSelectedBank] = useState("");
  // Loading state for undo payment action (admin only)
  const [undoLoading, setUndoLoading] = useState(false);
  const [adjForm, setAdjForm] = useState({ type: "Debit", amount: "", notes: "", adjustment_date: new Date().toLocaleDateString('en-CA') });
  const [balanceFilter, setBalanceFilter] = useState("all");
  const [activityFilter, setActivityFilter] = useState("all");



  // Receipt Generator 
  const [showReceipt, setShowReceipt] = useState(false);
  const [receiptData, setReceiptData] = useState(null);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferFromCustomer, setTransferFromCustomer] = useState(null);

  const fetchRecords = async () => {
    if (!activeTab) return;
    try {
      const headers = { "Authorization": `Bearer ${localStorage.getItem('token')}` };
      const [res, banksRes] = await Promise.all([
        fetch(`${API}?type=${activeTab}`, { headers }),
        fetch(`${API_BASE_URL}/banks`, { headers })
      ]);
      const [data, banksData] = await Promise.all([res.json(), banksRes.json()]);
      const finalRecs = Array.isArray(data) ? data : [];
      const finalBanks = Array.isArray(banksData) ? banksData : [];
      setRecords(finalRecs);
      setBankAccounts(finalBanks);
      return finalRecs;
    } catch (err) {
      console.error("Failed to fetch data", err);
      return [];
    }
  };

  useEffect(() => {
    if (!activeTab) return;
    fetchRecords();

    const handleSync = () => {
      if (!document.hidden) {
        fetchRecords();
      }
    };
    const interval = setInterval(handleSync, 30000);
    document.addEventListener('visibilitychange', handleSync);
    window.addEventListener('erp:db-sync', handleSync);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleSync);
      window.removeEventListener('erp:db-sync', handleSync);
    };
  }, [activeTab]);

  // If Admin and no counter selected, show selection screen
  if (user?.role === 'admin' && !activeTab && !type) {
    return (
      <div className="admin-selection-container">
        <h2>Select Counter</h2>
        <p>Choose which counter's customer directory you want to manage</p>
        <div className="selection-grid">
          <div className="selection-card wholesale" onClick={() => setActiveTab('Wholesale')}>
            <div className="icon-box">🏢</div>
            <h3>Wholesale</h3>
            <span>Main Warehouse</span>
          </div>
          <div className="selection-card retail1" onClick={() => setActiveTab('Retail 1')}>
            <div className="icon-box">🏪</div>
            <h3>Retail 1</h3>
            <span>Counter A</span>
          </div>
          {/* <div className="selection-card retail2" onClick={() => setActiveTab('Retail 2')}>
            <div className="icon-box">🏬</div>
            <h3>Retail 2</h3>
            <span>Counter B</span>
          </div> */}
          {/* <div className="selection-card retail3" onClick={() => setActiveTab('Retail 3')}>
            <div className="icon-box">🛍️</div>
            <h3>Retail 3</h3>
            <span>Counter C</span>
          </div> */}
        </div>
      </div>
    );
  }

  const openAdd = () => { setForm(emptyForm); setEditId(null); setShowModal(true); };
  const openEdit = (rec) => {
    setForm({
      name: rec.name,
      phone: rec.phone || "",
      phone2: rec.phone2 || "",
      phone3: rec.phone3 || "",
      email: rec.email || "",
      cnic: formatCnic(rec.cnic || ""),
      address: rec.address || "",
      balance: rec.balance,
    });
    setEditId(rec.id);
    setShowModal(true);
  };

  const openLedger = async (customer, filter = "today") => {
    const todayDate = new Date().toLocaleDateString('en-CA');
    setSelectedCustomer(customer);
    setLedgerFilter(filter);
    setLedgerSearch("");
    if (filter === 'today' || filter === 'all') {
      setLedgerFrom(filter === 'today' ? todayDate : "");
      setLedgerTo(filter === 'today' ? todayDate : "");
    }
    setShowLedgerModal(true);
    setLedgerData([]);
    setLoading(true);

    try {
      const url = `${API_BASE_URL}/sales/ledger/${customer.id}`;
      const res = await fetch(url, {
        headers: { "Authorization": `Bearer ${localStorage.getItem('token')}` }
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data)) {
        setLedgerData(data);
      } else {
        setLedgerData([]);
      }
    } catch (err) {
      console.error("Failed to fetch ledger", err);
      setLedgerData([]);
    }
    setLoading(false);
  };

  const applyLedgerFilter = (filterKey) => {
    setLedgerFilter(filterKey);
    const today = new Date();

    if (filterKey === 'all') {
      setLedgerFrom(""); setLedgerTo("");
    } else if (filterKey === 'today') {
      const t = today.toLocaleDateString('en-CA');
      setLedgerFrom(t); setLedgerTo(t);
    } else if (filterKey === 'yesterday') {
      const yest = new Date(); yest.setDate(today.getDate() - 1);
      const yt = yest.toLocaleDateString('en-CA');
      setLedgerFrom(yt); setLedgerTo(yt);
    } else if (filterKey === 'week') {
      const weekAgo = new Date(); weekAgo.setDate(today.getDate() - 7);
      setLedgerFrom(weekAgo.toLocaleDateString('en-CA'));
      setLedgerTo(today.toLocaleDateString('en-CA'));
    } else if (filterKey === 'month') {
      setLedgerFrom(new Date(today.getFullYear(), today.getMonth(), 1).toLocaleDateString('en-CA'));
      setLedgerTo(today.toLocaleDateString('en-CA'));
    }
  };

  const openPayment = (customer) => {
    setSelectedCustomer(customer);
    setPaymentAmount("");
    setPaymentDate(new Date().toLocaleDateString('en-CA'));
    setPaymentRef("");
    setPaymentType("Cash");
    setSelectedBank("");
    setShowPaymentModal(true);
  };

  // Unified undo payment function
  const handleUndoPayment = async (paymentId) => {
    if (!paymentId) return;
    if (!window.confirm('Are you sure you want to undo this payment? This will revert the customer balance.')) return;
    setUndoLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/sales/payment/undo`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({ payment_id: paymentId })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert('Payment undone successfully');
        fetchRecords();
        if (selectedCustomer) openLedger(selectedCustomer);
      } else {
        alert(data.error || 'Undo payment failed');
      }
    } catch (err) {
      console.error('Undo payment error:', err);
      alert('An error occurred while undoing payment');
    } finally {
      setUndoLoading(false);
    }
  };

  const handlePostAdjustment = async (e) => {
    e.preventDefault();
    if (!adjForm.amount || parseFloat(adjForm.amount) <= 0) return;

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/sales/adjustment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          customer_id: selectedCustomer.id,
          amount: adjForm.amount,
          notes: adjForm.notes,
          type: adjForm.type,
          adjustment_date: adjForm.adjustment_date,
          module_type: activeTab
        })
      });
      if (res.ok) {
        setAdjForm({ type: "Debit", amount: "", notes: "", adjustment_date: new Date().toLocaleDateString('en-CA') });
        const updatedRecords = await fetchRecords();
        const updatedCust = (updatedRecords || []).find(c => c.id === selectedCustomer.id);
        if (updatedCust) setSelectedCustomer(updatedCust);
        // Refetch ledger using existing state values
        openLedger(updatedCust || selectedCustomer, ledgerFilter);
      }
    } catch (err) { console.error("Adjustment post failed", err); }
    setLoading(false);
  };

  const handlePayment = async (e) => {
    e.preventDefault();
    if (!paymentAmount || isNaN(paymentAmount) || Number(paymentAmount) <= 0) return alert("Enter a valid amount");

    // Remove the restriction - allow any payment amount
    // The excess will automatically become advance (negative balance)

    let finalPaymentType = paymentType;
    if (paymentType === 'Bank') {
      if (!selectedBank) return alert("Select a bank account");
      finalPaymentType = `Bank - ${selectedBank}`;
    }

    setLoading(true);
    try {
      const res = await fetch((API_BASE_URL + "/sales/payment"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          customer_id: selectedCustomer.id,
          amount: parseFloat(paymentAmount),
          payment_date: paymentDate,
          payment_reference: paymentRef,
          payment_type: finalPaymentType,
          module_type: activeTab
        }),
      });
      const resData = await res.json();
      if (res.ok && resData.success) {
        setShowPaymentModal(false);
        const previousBal = liveBalance;
        const amt = parseFloat(paymentAmount);
        const remBal = previousBal - amt;

        setReceiptData({
          id: resData.recordId || "N/A",
          customer_name: selectedCustomer.name,
          customer_phone: selectedCustomer.phone || "",
          customer_address: selectedCustomer.address || "",
          amount: amt,
          payment_type: finalPaymentType,
          payment_date: (!paymentDate || paymentDate === new Date().toLocaleDateString('en-CA')) ? new Date().toISOString() : paymentDate,
          previousBalance: previousBal,
          newBalance: remBal,
          isAdvance: remBal < 0
        });
        setShowReceipt(true);
        fetchRecords();
        if (showLedgerModal) {
          openLedger(selectedCustomer); // refresh ledger
        }
      } else {
        alert(resData.error || resData.message || "Payment failed!");
      }

    } catch (err) {
      console.error("Payment failed", err);
      alert("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleItemUpdate = async (saleId, itemId, newQty, newRate) => {
    try {
      const res = await fetch((API_BASE_URL + "/sales/update-item"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          sale_id: saleId,
          item_id: itemId,
          new_qty: newQty,
          new_rate: newRate
        }),
      });
      if (res.ok) {
        const updatedRecords = await fetchRecords(); // Make sure fetchRecords returns data or wait for state update
        // Find updated customer and refresh selected state
        const updatedCust = (updatedRecords || []).find(c => c.id === selectedCustomer.id);
        if (updatedCust) setSelectedCustomer(updatedCust);

        openLedger(updatedCust || selectedCustomer, ledgerFilter); // Refresh ledger
      }
    } catch (err) {
      console.error("Failed to update item", err);
    }
  };

  const handleDeleteLedgerRow = async (row) => {
    if (!row || row.isOpening) return;
    try {
      const res = await fetch(`${API_BASE_URL}/sales/${row.id}`, {
        method: "DELETE",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem('token') || sessionStorage.getItem('token')}`
        }
      });
      if (res.ok) {
        const updatedRecords = await fetchRecords();
        const updatedCust = (updatedRecords || []).find(c => c.id === selectedCustomer.id);
        if (updatedCust) setSelectedCustomer(updatedCust);
        openLedger(updatedCust || selectedCustomer, ledgerFilter);
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.msg || errData.error || "Failed to delete entry.");
      }
    } catch (err) {
      console.error("Failed to delete ledger row", err);
      alert("Network error while deleting entry.");
    }
  };

  const handleOpenLedgerEdit = async (row) => {
    if (!row || row.isOpening) return;
    if (ledgerProducts.length === 0) {
      try {
        const res = await fetch(`${API_BASE_URL}/products?module_type=${encodeURIComponent(activeTab)}`, {
          headers: { "Authorization": `Bearer ${localStorage.getItem('token') || sessionStorage.getItem('token')}` }
        });
        if (res.ok) {
          const data = await res.json();
          setLedgerProducts(Array.isArray(data) ? data : (data.products || []));
        }
      } catch (e) {}
    }
    let parsedItems = [];
    try {
      parsedItems = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []);
    } catch (e) {}
    const rowDate = row.created_at ? new Date(row.created_at).toLocaleDateString('en-CA') : new Date().toLocaleDateString('en-CA');
    setEditingLedgerRow({
      id: row.id,
      created_at: rowDate,
      vehicle_number: row.vehicle_number || '',
      delivery_charges: row.delivery_charges ?? 0,
      items: parsedItems.map(it => ({
        ...it,
        product_name: formatItemName(it.brand, it.product_name),
        qty: it.qty ?? '',
        rate: it.rate ?? ''
      }))
    });
  };

  const handleSaveLedgerEdit = async (e) => {
    e.preventDefault();
    if (!editingLedgerRow) return;
    setSavingLedgerEdit(true);
    try {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      for (const item of editingLedgerRow.items) {
        const res = await fetch(`${API_BASE_URL}/sales/update-item`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify({
            sale_id: editingLedgerRow.id,
            item_id: item.id,
            new_qty: item.qty,
            new_rate: item.rate,
            new_product_name: item.product_name,
            vehicle_number: editingLedgerRow.vehicle_number,
            delivery_charges: editingLedgerRow.delivery_charges,
            created_at: editingLedgerRow.created_at
          })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || errData.msg || 'Update failed');
        }
      }

      const updatedRecords = await fetchRecords();
      const updatedCust = (updatedRecords || []).find(c => c.id === selectedCustomer?.id);
      if (updatedCust) setSelectedCustomer(updatedCust);
      openLedger(updatedCust || selectedCustomer, ledgerFilter);

      setEditingLedgerRow(null);
    } catch (err) {
      console.error("Failed to save ledger edit", err);
      alert(err.message || "Failed to save changes.");
    } finally {
      setSavingLedgerEdit(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const method = editId ? "PUT" : "POST";
      const url = editId ? `${API}/${editId}` : API;
      await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({ ...form, module_type: activeTab }),
      });
      setShowModal(false);
      fetchRecords();
    } catch (err) {
      console.error("Failed to save customer", err);
    }
    setLoading(false);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this customer?')) return;
    await fetch(`${API}/${id}`, {
      method: "DELETE",
      headers: { "Authorization": `Bearer ${localStorage.getItem('token')}` }
    });
    fetchRecords();
  };

  const filtered = records.filter((r) => {
    // 1. Search Query Match
    const q = search.toLowerCase();
    const matchesSearch =
      r.name.toLowerCase().includes(q) ||
      (r.phone || "").toLowerCase().includes(q) ||
      (r.phone2 || "").toLowerCase().includes(q) ||
      (r.phone3 || "").toLowerCase().includes(q) ||
      (r.cnic || "").toLowerCase().includes(q);
    if (!matchesSearch) return false;

    // 2. Balance Filter (1 Lack/50k/Debtors/Creditors/Zero)
    const bal = parseFloat(r.balance || 0);
    if (balanceFilter === "gt100k" && bal <= 100000) return false;
    if (balanceFilter === "gt50k" && bal <= 50000) return false;
    if (balanceFilter === "debtors" && bal <= 0) return false;
    if (balanceFilter === "creditors" && bal >= 0) return false;
    if (balanceFilter === "zero" && bal !== 0) return false;

    // 3. Last Transaction Activity / Overdue Date Filter
    if (activityFilter === "overdue10") {
      const overdueInfo = checkCustomerOverdue(r);
      if (!overdueInfo.isOverdue) return false;
    } else if (activityFilter !== "all") {
      if (r.last_transaction_date) {
        const txDate = new Date(r.last_transaction_date);
        const today = new Date();
        const yesterday = new Date();
        yesterday.setDate(today.getDate() - 1);

        const isToday = txDate.toLocaleDateString('en-GB') === today.toLocaleDateString('en-GB');
        const isYesterday = txDate.toLocaleDateString('en-GB') === yesterday.toLocaleDateString('en-GB');

        if (activityFilter === "today" && !isToday) return false;
        if (activityFilter === "yesterday" && !isYesterday) return false;
        if (activityFilter === "older" && (isToday || isYesterday)) return false;
      } else {
        // If customer has never had a sale/transaction, they only match "older"
        if (activityFilter !== "older") return false;
      }
    }

    return true;
  });

  const totalReceivable = filtered.filter(r => parseFloat(r.balance) > 0).reduce((sum, r) => sum + parseFloat(r.balance), 0);
  const totalPayable = filtered.filter(r => parseFloat(r.balance) < 0).reduce((sum, r) => sum + Math.abs(parseFloat(r.balance)), 0);
  const totalOverdueCustomers = records.filter(r => checkCustomerOverdue(r).isOverdue).length;

  return (
    <div className="module-page">
      <div className="no-print">
        <div className="module-header">
          <div className="module-title">
            <button className="btn-icon back-btn" onClick={() => window.history.back()} style={{ marginRight: '15px', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: '50%', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#475569', transition: 'all 0.2s' }}>
              <ChevronLeft size={20} />
            </button>
            <div className="module-icon investment-icon" style={{ background: '#eff6ff', color: '#3b82f6' }}><UsersIcon size={28} /></div>
            <div>
              <h1>{activeTab} CRM</h1>
              <p>Manage customer directory and ledger balances</p>
            </div>
          </div>

          {!type && (
            <div className="counter-switcher">
              <button className={activeTab === 'Wholesale' ? 'active' : ''} onClick={() => setActiveTab('Wholesale')}>Wholesale</button>
              <button className={activeTab === 'Retail 1' ? 'active' : ''} onClick={() => setActiveTab('Retail 1')}>Retail 1</button>
              {/* <button className={activeTab === 'Retail 2' ? 'active' : ''} onClick={() => setActiveTab('Retail 2')}>Retail 2</button> */}
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => { setTransferFromCustomer(null); setShowTransferModal(true); }}
              style={{ background: '#eef2ff', color: '#4338ca', border: '1px solid #c7d2fe', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '7px', padding: '0 15px', height: '42px', fontWeight: 700, cursor: 'pointer' }}
            >
              <ArrowRightLeft size={17} /> Transfer Stock
            </button>
            <button className="btn-secondary" onClick={() => window.print()} style={{ background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '8px', padding: '0 16px', height: '42px', fontWeight: 600, cursor: 'pointer' }}>
              <Printer size={18} /> Print List
            </button>
            <button className="btn-primary" onClick={openAdd}>
              <Plus size={18} /> Add New Customer
            </button>
          </div>
        </div>

        <div className="stats-grid-pos">
          <div className="pos-stat-card">
            <div className="icon blue"><UsersIcon size={24} /></div>
            <div className="info">
              <span className="label">Total Customers</span>
              <span className="value">{filtered.length} Users</span>
            </div>
          </div>
          {totalOverdueCustomers > 0 && (
            <div
              className="pos-stat-card"
              style={{
                cursor: 'pointer',
                border: activityFilter === 'overdue10' ? '2px solid #ef4444' : '1px solid #fee2e2',
                background: activityFilter === 'overdue10' ? '#fef2f2' : '#fff5f5',
                transition: 'all 0.2s'
              }}
              onClick={() => setActivityFilter(activityFilter === 'overdue10' ? 'all' : 'overdue10')}
              title="Click to toggle 10+ days overdue filter"
            >
              <div className="icon red" style={{ background: '#fee2e2', color: '#dc2626' }}>
                <span style={{ fontSize: '1.25rem' }}>⚠️</span>
              </div>
              <div className="info">
                <span className="label" style={{ color: '#b91c1c', fontWeight: 600 }}>10+ Din Overdue</span>
                <span className="value" style={{ color: '#dc2626' }}>{totalOverdueCustomers} Users</span>
              </div>
            </div>
          )}
          {user?.role === 'admin' && (
            <>
              <div className="pos-stat-card">
                <div className="icon green"><CreditCard size={24} /></div>
                <div className="info">
                  <span className="label">Receivables</span>
                  <span className="value">Rs. {totalReceivable.toLocaleString()}</span>
                </div>
              </div>
              <div className="pos-stat-card">
                <div className="icon red"><Banknote size={24} /></div>
                <div className="info">
                  <span className="label">Payables</span>
                  <span className="value">Rs. {totalPayable.toLocaleString()}</span>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="pos-table-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '15px', flexWrap: 'wrap', marginBottom: '20px' }}>
          <div className="search-bar" style={{ flex: '1', minWidth: '250px' }}>
            <Search size={18} />
            <input type="text" placeholder="Search by name, phone, or CNIC..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          
          <div style={{ display: 'flex', gap: '15px', flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Balance Filter Dropdown */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>Balance:</span>
              <select 
                value={balanceFilter} 
                onChange={(e) => setBalanceFilter(e.target.value)}
                style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', outline: 'none', background: 'white', fontSize: '0.85rem', fontWeight: 500, color: '#334155', cursor: 'pointer' }}
              >
                <option value="all">All Balances</option>
                <option value="gt100k">Receivable &gt; 1 Lakh</option>
                <option value="gt50k">Receivable &gt; 50k</option>
                <option value="debtors">Total Debtors (Balance &gt; 0)</option>
                <option value="creditors">Total Advances (Balance &lt; 0)</option>
                <option value="zero">Zero Balance</option>
              </select>
            </div>

            {/* Activity/Transaction Filter Dropdown */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>Activity:</span>
              <select 
                value={activityFilter} 
                onChange={(e) => setActivityFilter(e.target.value)}
                style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', outline: 'none', background: 'white', fontSize: '0.85rem', fontWeight: 500, color: '#334155', cursor: 'pointer' }}
              >
                <option value="all">All Activity</option>
                <option value="overdue10">🚨 10+ Din Se Payment Nahi Aayi</option>
                <option value="today">Active Today</option>
                <option value="yesterday">Active Yesterday</option>
                <option value="older">Older / Inactive</option>
              </select>
            </div>
          </div>
        </div>

        <div className="module-table-container" style={{ padding: '20px', background: 'white', borderRadius: '16px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
          <DataTable value={filtered} paginator rows={10} rowsPerPageOptions={[5, 10, 25, 50]}
            emptyMessage="No customers found." className="p-datatable-sm" stripedRows>
            <Column field="id" header="ID" body={(rec) => <span style={{ fontWeight: 600, color: '#64748b' }}>#{rec.id}</span>} sortable style={{ width: '80px' }} />

            <Column field="name" header="Customer Name" body={(rec) => {
              const overdueInfo = checkCustomerOverdue(rec);
              return (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {overdueInfo.isOverdue && (
                    <span
                      className="pulsing-live-dot"
                      title={`Alert: ${overdueInfo.days || '10+'} din se koi payment nahi aayi`}
                    />
                  )}
                  <span style={{ fontWeight: 700, fontSize: '1rem', color: '#1e293b' }}>{rec.name}</span>
                  {overdueInfo.isOverdue && (
                    <button
                      type="button"
                      className="blinking-overdue-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        openPayment(rec);
                      }}
                      title={`Alert: ${overdueInfo.days || '10+'} din se koi payment nahi aayi! Click karke payment receive karein.`}
                    >
                      <span className="blink-dot"></span>
                      {overdueInfo.days >= 10 ? `${overdueInfo.days} Din Overdue` : '10+ Din Overdue'}
                    </button>
                  )}
                </div>
              );
            }} sortable />

            <Column header="Contact Details" body={(rec) => (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', fontWeight: '600', color: '#334155' }}><Phone size={12} /> {rec.phone || "—"}</div>
                {rec.phone2 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: '500', color: '#475569' }}><Phone size={11} /> {rec.phone2}</div>
                )}
                {rec.phone3 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: '500', color: '#475569' }}><Phone size={11} /> {rec.phone3}</div>
                )}
                {rec.email && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: '#64748b' }}><Mail size={12} /> {rec.email}</div>
                )}
              </div>
            )} />

            <Column field="cnic" header="CNIC" body={(rec) => (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', fontWeight: rec.cnic ? 600 : 400, color: rec.cnic ? '#1e293b' : '#94a3b8' }}>
                <CreditCard size={12} /> {rec.cnic || "—"}
              </div>
            )} />

            <Column header="Location" body={(rec) => (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', color: '#475569' }}><MapPin size={12} /> {rec.address || "—"}</div>
            )} />

            <Column field="balance" header="Ledger Balance" body={(rec) => (
              <span style={{ fontWeight: 800, fontSize: '1rem', color: parseFloat(rec.balance) > 0 ? '#16a34a' : parseFloat(rec.balance) < 0 ? '#e11d48' : '#64748b' }}>
                Rs. {parseFloat(rec.balance).toLocaleString()}
              </span>
            )} sortable />

            <Column header="" body={(rec) => (
              <ActionMenu
                onEdit={() => openEdit(rec)}
                onDelete={() => handleDelete(rec.id)}
                extraItems={[
                  { label: 'View Ledger', icon: 'pi pi-book', command: () => openLedger(rec) },
                  { label: 'Receive Payment', icon: 'pi pi-money-bill', command: () => openPayment(rec) },
                  { label: 'Add Payment', icon: 'pi pi-plus-circle', command: () => setBalanceAdjustModal({ customer: rec, type: 'Debit', amount: '', notes: 'Add Payment', date: new Date().toLocaleDateString('en-CA') }) },
                  { label: 'Less Payment', icon: 'pi pi-minus-circle', command: () => setBalanceAdjustModal({ customer: rec, type: 'Credit', amount: '', notes: 'Less Payment', date: new Date().toLocaleDateString('en-CA') }) },
                  {
                    label: 'Receive Stock',
                    icon: 'pi pi-box',
                    command: async () => {
                      if (ledgerProducts.length === 0) {
                        try {
                          const token = localStorage.getItem('token') || sessionStorage.getItem('token');
                          const res = await fetch(`${API_BASE_URL}/products`, { headers: { Authorization: `Bearer ${token}` } });
                          if (res.ok) {
                            const data = await res.json();
                            setLedgerProducts(Array.isArray(data) ? data : (data.products || []));
                          }
                        } catch (e) {}
                      }
                      setReceiveStockModal({ customer: rec, product_id: '', qty: '', rate: '', date: new Date().toLocaleDateString('en-CA'), notes: '' });
                    }
                  },
                  { label: 'Transfer Stock to Another Customer', icon: 'pi pi-arrow-right-arrow-left', command: () => { setTransferFromCustomer(rec); setShowTransferModal(true); } }
                ]}
              />
            )} style={{ textAlign: 'center', width: '80px' }} />
          </DataTable>
        </div>
      </div>

      {/* Print Only Layout */}
      <div className="print-only" style={{ padding: '20px', fontFamily: 'Inter, sans-serif' }}>
        <div style={{ textAlign: 'center', marginBottom: '20px', borderBottom: '2px solid #1e293b', paddingBottom: '10px' }}>
          <h2 style={{ margin: '0 0 5px 0', fontSize: '1.6rem', color: '#1e293b' }}>HAJI CEMENT TRADERS</h2>
          <h3 style={{ margin: '0', fontSize: '1.25rem', color: '#475569', textTransform: 'uppercase' }}>{activeTab} CUSTOMER LIST REPORT</h3>
          <p style={{ margin: '5px 0 0 0', fontSize: '0.85rem', color: '#64748b' }}>Date Generated: {formatDateTime(new Date())}</p>
        </div>
        
        <div style={{ display: 'flex', gap: '20px', marginBottom: '20px', fontSize: '0.9rem' }}>
          <div><strong>Total Customers:</strong> {filtered.length}</div>
          <div><strong>Total Receivables:</strong> Rs. {totalReceivable.toLocaleString()}/-</div>
          <div><strong>Total Payables:</strong> Rs. {totalPayable.toLocaleString()}/-</div>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
          <thead>
            <tr style={{ background: '#f1f5f9', borderBottom: '2px solid #cbd5e1' }}>
              <th style={{ padding: '8px', textAlign: 'left', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>ID</th>
              <th style={{ padding: '8px', textAlign: 'left', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Customer Name</th>
              <th style={{ padding: '8px', textAlign: 'left', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Phone</th>
              <th style={{ padding: '8px', textAlign: 'left', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>CNIC</th>
              <th style={{ padding: '8px', textAlign: 'left', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Location</th>
              <th style={{ padding: '8px', textAlign: 'right', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Balance</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(rec => {
              const bal = parseFloat(rec.balance || 0);
              let balStr = `Rs. ${Math.abs(bal).toLocaleString()}/-`;
              if (bal > 0) balStr += " (Due)";
              else if (bal < 0) balStr += " (Advance)";
              else balStr = "Rs. 0/-";

              return (
                <tr key={rec.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                  <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>#{rec.id}</td>
                  <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>
                    {rec.name}
                    {(() => { const oi = checkCustomerOverdue(rec); return oi.isOverdue ? (
                      <span style={{ marginLeft: '6px', fontSize: '0.7rem', color: '#b91c1c', background: '#fee2e2', padding: '1px 5px', borderRadius: '4px', border: '1px solid #fca5a5' }}>
                        {oi.days >= 10 ? `${oi.days} Din Overdue` : '10+ Din Overdue'}
                      </span>
                    ) : null; })()}
                  </td>
                  <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>{[rec.phone, rec.phone2, rec.phone3].filter(Boolean).join(' / ') || '—'}</td>
                  <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>{rec.cnic || '—'}</td>
                  <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>{rec.address || '—'}</td>
                  <td style={{ padding: '8px', border: '1px solid #cbd5e1', textAlign: 'right', fontWeight: 'bold', color: bal > 0 ? '#b91c1c' : bal < 0 ? '#15803d' : '#64748b' }}>
                    {balStr}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editId ? "Edit Customer Profile" : "Create New Customer"}</h3>
              <button className="modal-close" onClick={() => setShowModal(false)}><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="section-label">Identity & Contact</div>
              <div className="form-grid">
                <div className="form-group">
                  <label>Full Name *</label>
                  <div className="input-wrapper">
                    <UsersIcon size={18} />
                    <input type="text" required value={form.name} placeholder="e.g. Ali Ahmed"
                      onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </div>
                </div>
                <div className="form-group">
                  <label>Phone Number 1</label>
                  <div className="input-wrapper">
                    <Phone size={18} />
                    <input type="text" value={form.phone} placeholder="e.g. 300-1234567"
                      onChange={(e) => {
                        let val = e.target.value;
                        if (val.startsWith('0')) {
                          val = val.substring(1);
                        }
                        setForm({ ...form, phone: val });
                      }} />
                  </div>
                </div>
                <div className="form-group">
                  <label>Phone Number 2 (Optional)</label>
                  <div className="input-wrapper">
                    <Phone size={18} />
                    <input type="text" value={form.phone2} placeholder="e.g. 301-1234567 (Optional)"
                      onChange={(e) => {
                        let val = e.target.value;
                        if (val.startsWith('0')) {
                          val = val.substring(1);
                        }
                        setForm({ ...form, phone2: val });
                      }} />
                  </div>
                </div>
                <div className="form-group">
                  <label>Phone Number 3 (Optional)</label>
                  <div className="input-wrapper">
                    <Phone size={18} />
                    <input type="text" value={form.phone3} placeholder="e.g. 302-1234567 (Optional)"
                      onChange={(e) => {
                        let val = e.target.value;
                        if (val.startsWith('0')) {
                          val = val.substring(1);
                        }
                        setForm({ ...form, phone3: val });
                      }} />
                  </div>
                </div>
                <div className="form-group">
                  <label>CNIC Number (Optional)</label>
                  <div className="input-wrapper">
                    <CreditCard size={18} />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={15}
                      value={form.cnic}
                      placeholder="e.g. 35202-1234567-1"
                      onChange={(e) => setForm({ ...form, cnic: formatCnic(e.target.value) })}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>Home/Office Address</label>
                  <div className="input-wrapper">
                    <MapPin size={18} />
                    <input type="text" value={form.address} placeholder="City, Area, Street"
                      onChange={(e) => setForm({ ...form, address: e.target.value })} />
                  </div>
                </div>
              </div>

              {(!editId || user?.role === 'admin') && (
                <>
                  <div className="section-label">Financial Ledger</div>
                  <div className="form-grid">
                    <div className="form-group full-width">
                      <label>Opening Balance (Rs.)</label>
                      <div className="input-wrapper">
                        <Banknote size={18} />
                        <input type="number" value={form.balance}
                          onChange={(e) => setForm({ ...form, balance: e.target.value })}
                          placeholder="Positive: Receivable | Negative: Payable" />
                      </div>
                    </div>
                  </div>
                </>
              )}

              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={loading}>
                  {loading ? "Saving..." : editId ? "Update Profile" : "Register Customer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ledger Modal */}
      {showLedgerModal && selectedCustomer && (() => {
        // Compute filtered range opening balance
        const firstVisibleRow = sortedLedgerData[0];
        const periodOpeningBal = firstVisibleRow
          ? (parseFloat(firstVisibleRow.running_balance || 0) - (parseFloat(firstVisibleRow.net_amount || 0) - parseFloat(firstVisibleRow.paid_amount || 0)))
          : liveBalance;


        // Format helper for DD/MM/YYYY (Pakistan standard Day/Month/Year)
        const fmtShortDate = (dInput) => {
          if (!dInput) return '—';
          const out = formatDate(dInput);
          return out === '-' ? '—' : out;
        };

        const fromDateDisplay = ledgerFrom
          ? fmtShortDate(ledgerFrom)
          : (filteredLedgerData[0]?.created_at ? fmtShortDate(filteredLedgerData[0].created_at) : fmtShortDate(new Date()));
        const toDateDisplay = ledgerTo
          ? fmtShortDate(ledgerTo)
          : (filteredLedgerData[filteredLedgerData.length - 1]?.created_at ? fmtShortDate(filteredLedgerData[filteredLedgerData.length - 1].created_at) : fmtShortDate(new Date()));

        const totalPeriodDebit = filteredLedgerData.reduce((sum, r) => sum + (parseFloat(r.net_amount) > 0 ? parseFloat(r.net_amount) : 0), 0);
        const totalPeriodCredit = filteredLedgerData.reduce((sum, r) => {
          const net = parseFloat(r.net_amount) || 0;
          const paid = parseFloat(r.paid_amount) || 0;
          return sum + (net < 0 ? Math.abs(net) : (paid > 0 ? paid : 0));
        }, 0);

        const ledgerHeaderGroup = (
          <ColumnGroup>
            <Row>
              <Column header="Sr#" rowSpan={2} style={{ width: '48px', textAlign: 'center' }} />
              <Column header="Date" rowSpan={2} style={{ width: '88px', textAlign: 'center' }} />
              <Column header="DESCRIPTION" colSpan={5} style={{ textAlign: 'center', background: '#e0e7ff', color: '#1e3a8a', letterSpacing: '0.08em' }} />
              <Column header="Debit" rowSpan={2} style={{ width: '105px', textAlign: 'right' }} />
              <Column header="Credit" rowSpan={2} style={{ width: '105px', textAlign: 'right' }} />
              <Column header="Balance" rowSpan={2} style={{ width: '115px', textAlign: 'right' }} />
              <Column header="Actions" rowSpan={2} style={{ width: '72px', textAlign: 'center' }} />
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
              <Column footer="" />
            </Row>
          </ColumnGroup>
        );

        // Construct rows for PrimeReact DataTable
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
            <div className="modal" onClick={(e) => e.stopPropagation()} style={{
              maxWidth: isLedgerMaximized ? '100vw' : '1280px',
              width: isLedgerMaximized ? '100vw' : '96%',
              height: isLedgerMaximized ? '100vh' : 'auto',
              maxHeight: isLedgerMaximized ? '100vh' : '90vh',
              borderRadius: isLedgerMaximized ? '0' : '20px',
              margin: isLedgerMaximized ? '0' : 'auto',
              transition: 'all 0.2s ease-in-out'
            }}>
              <div className="modal-header no-print">
                <div className="header-info" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <UsersIcon size={24} color="#3b82f6" />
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
                  <button className="btn-secondary" onClick={() => window.print()} style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <FileText size={16} /> Print Ledger
                  </button>
                  <button 
                    className="btn-secondary" 
                    onClick={() => setIsLedgerMaximized(!isLedgerMaximized)} 
                    title={isLedgerMaximized ? "Restore Normal Size" : "Maximize / Fullscreen"} 
                    style={{padding: '6px 10px', display:'flex', alignItems:'center', justifyContent:'center', background: '#f1f5f9', border: '1px solid #cbd5e1', cursor: 'pointer', borderRadius: '8px'}}
                  >
                    {isLedgerMaximized ? <Minimize2 size={18} color="#475569" /> : <Maximize2 size={18} color="#475569" />}
                  </button>
                  <button className="modal-close" onClick={() => { setShowLedgerModal(false); setIsLedgerMaximized(false); }}><X size={20} /></button>
                </div>
              </div>

              {/* Print Only General Ledger Report (Classic HAJI CEMENT TRADERS Layout) */}
              <div ref={ledgerReportRef} className="ledger-report print-only" style={{ padding: '16px', color: '#000', fontFamily: 'Arial, sans-serif' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px', borderBottom: '2px solid #000', paddingBottom: '10px' }}>
                  <div>
                    <h2 style={{ margin: '0', fontSize: '18px', fontWeight: 800, letterSpacing: '0.03em' }}>HAJI CEMENT TRADERS</h2>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#333', marginBottom: '8px' }}>GENERAL LEDGER</div>
                    <table style={{ borderCollapse: 'collapse', fontSize: '12px', lineHeight: '1.45' }}>
                      <tbody>
                        <tr>
                          <td style={{ fontWeight: 700, paddingRight: '12px' }}>Customer Name:</td>
                          <td style={{ fontWeight: 700 }}>{selectedCustomer.name}</td>
                        </tr>
                        <tr>
                          <td style={{ fontWeight: 700, paddingRight: '12px' }}>Customer Address:</td>
                          <td>{selectedCustomer.address || '—'}</td>
                        </tr>
                        <tr>
                          <td style={{ fontWeight: 700, paddingRight: '12px' }}>Contact No:</td>
                          <td>{[selectedCustomer.phone, selectedCustomer.phone2, selectedCustomer.phone3].filter(Boolean).join(' / ') || '—'}</td>
                        </tr>
                        <tr>
                          <td style={{ fontWeight: 700, paddingRight: '12px' }}>CNIC No:</td>
                          <td>{selectedCustomer.cnic || '—'}</td>
                        </tr>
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
                        <tr>
                          <td style={{ fontWeight: 700, paddingRight: '14px', textAlign: 'left' }}>From Date:</td>
                          <td style={{ textAlign: 'right' }}>{fromDateDisplay}</td>
                        </tr>
                        <tr>
                          <td style={{ fontWeight: 700, paddingRight: '14px', textAlign: 'left' }}>To Date:</td>
                          <td style={{ textAlign: 'right' }}>{toDateDisplay}</td>
                        </tr>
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
                      <th rowSpan="2" style={{ border: '1px solid #000', padding: '5px 4px', textAlign: 'center', width: '68px' }}>Date</th>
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
                      let items = [];
                      try { items = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []); } catch (e) { }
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
                      <td style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right' }}>
                        {totalPeriodDebit.toLocaleString()}
                      </td>
                      <td style={{ border: '1px solid #000', padding: '5px 6px', textAlign: 'right' }}>
                        {totalPeriodCredit.toLocaleString()}
                      </td>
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

              <div className="detail-body no-print" style={{ padding: '24px' }}>
                {/* Date Filter Bar */}
                <div className="profit-filter-bar" style={{ marginBottom: '20px', padding: '10px', background: '#f8fafc', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span className="filter-label" style={{ fontWeight: 600, color: '#64748b' }}>📅 Period:</span>
                  {[
                    { key: 'all', label: 'All Time' },
                    { key: 'today', label: 'Today' },
                    { key: 'yesterday', label: 'Yesterday' },
                    { key: 'week', label: '7 Days' },
                    { key: 'month', label: 'Month' },
                    { key: 'custom', label: 'Custom' },
                  ].map(f => (
                    <button key={f.key} onClick={() => applyLedgerFilter(f.key)}
                      className={`filter-btn ${ledgerFilter === f.key ? 'active' : ''}`}
                      style={{
                        padding: '4px 12px',
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0',
                        fontSize: '0.85rem',
                        background: ledgerFilter === f.key ? '#3b82f6' : 'white',
                        color: ledgerFilter === f.key ? 'white' : '#64748b',
                        cursor: 'pointer'
                      }}>
                      {f.label}
                    </button>
                  ))}

                  {ledgerFilter === 'custom' && (
                    <div className="custom-date-row" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <DateInput value={ledgerFrom} onChange={e => setLedgerFrom(e.target.value)} style={{ padding: '2px 8px', borderRadius: '4px', border: '1px solid #cbd5e1' }} />
                      <span className="sep">→</span>
                      <DateInput value={ledgerTo} onChange={e => setLedgerTo(e.target.value)} style={{ padding: '2px 8px', borderRadius: '4px', border: '1px solid #cbd5e1' }} />
                      <button className="btn-primary" onClick={() => setLedgerFilter('custom')} style={{ padding: '2px 10px', fontSize: '0.8rem' }}>Apply</button>
                    </div>
                  )}
                </div>

                {/* Search Bar inside Customer CRM Ledger */}
                <div style={{ marginBottom: '20px', display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <div className="search-bar" style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    border: '1px solid #cbd5e1',
                    borderRadius: '10px',
                    padding: '8px 14px',
                    background: 'white',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                  }}>
                    <Search size={18} color="#64748b" />
                    <input
                      type="text"
                      placeholder="Search ledger by product/project name, amount, bill no, vehicle, or description..."
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      style={{ border: 'none', outline: 'none', width: '100%', fontSize: '0.9rem', color: '#1e293b' }}
                    />
                    {ledgerSearch && (
                      <button
                        type="button"
                        onClick={() => setLedgerSearch("")}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="stats-mini-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '24px' }}>
                  <div className="stat-item" style={{ background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px solid #f1f5f9' }}>
                    <div style={{ fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 600 }}>Total Records</div>
                    <div style={{ fontSize: '1.25rem', color: '#0f172a', fontWeight: 700 }}>{filteredLedgerData.length} items</div>
                  </div>
                  <div className="stat-item" style={{ background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px solid #f1f5f9' }}>
                    <div style={{ fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 600 }}>Total Billed Value</div>
                    <div style={{ fontSize: '1.25rem', color: '#0f172a', fontWeight: 700 }}>Rs. {filteredLedgerData.reduce((sum, item) => sum + (parseFloat(item.total_amount) || 0), 0).toLocaleString()}</div>
                  </div>
                  <div className="stat-item" style={{ background: liveBalance > 0 ? '#fff1f2' : '#f0fdf4', padding: '16px', borderRadius: '12px', border: '1px solid #f1f5f9' }}>
                    <div style={{ fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 600 }}>Current Live Balance</div>
                    <div style={{ fontSize: '1.25rem', color: liveBalance > 0 ? '#e11d48' : '#16a34a', fontWeight: 700 }}>
                      Rs. {Math.abs(liveBalance).toLocaleString()}
                      <span style={{ fontSize: '0.8rem', marginLeft: '8px' }}>({liveBalance > 0 ? 'Receivable' : 'Advance'})</span>
                    </div>
                  </div>
                </div>

                {/* General Ledger Customer Identity Strip (Matches Printed General Ledger) */}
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

                {loading ? (
                  <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Loading ledger data...</div>
                ) : (
                  <div style={{ background: 'white', borderRadius: '10px', border: '1px solid #cbd5e1', overflow: 'hidden' }}>
                    <DataTable
                      value={datatableRows}
                      headerColumnGroup={ledgerHeaderGroup}
                      footerColumnGroup={ledgerFooterGroup}
                      scrollable
                      scrollHeight={isLedgerMaximized ? "calc(100vh - 430px)" : "380px"}
                      className="p-datatable-sm card-table"
                      stripedRows
                      responsiveLayout="scroll"
                      rowHover
                      style={{ fontSize: '0.88rem' }}
                      tableStyle={{ width: '100%' }}
                      emptyMessage="No records found in this period."
                    >
                      <Column
                        body={(row, options) => options.rowIndex + 1}
                        style={{ width: '48px', textAlign: 'center', fontWeight: 600, color: '#475569' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return <span style={{ fontWeight: 600, color: '#475569' }}>{fromDateDisplay}</span>;
                          return (
                            <div>
                              <div style={{ fontWeight: 600 }}>{fmtShortDate(row.created_at)}</div>
                              <small style={{ color: '#94a3b8', display: 'block', fontSize: '0.7rem' }}>{new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                            </div>
                          );
                        }}
                        style={{ width: '88px', textAlign: 'center' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return <strong style={{ color: '#334155' }}>Opening Balance:</strong>;
                          let items = [];
                          try { items = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []); } catch (e) { }
                          if (items.length > 0) {
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                {items.map((item, idx) => (
                                  <div
                                    key={idx}
                                    style={{
                                      fontWeight: 600,
                                      color: '#1e293b',
                                      minHeight: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      whiteSpace: 'normal',
                                      wordBreak: 'break-word',
                                      fontSize: '0.82rem',
                                      lineHeight: '1.2'
                                    }}
                                    title={formatItemName(item.brand, item.name)}
                                  >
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
                          const isReturn = parseFloat(row.net_amount) < 0;
                          if (isReturn) {
                            return <strong style={{ color: '#d97706', fontSize: '0.84rem' }}>↩ Stock Return{Math.abs(parseFloat(row.paid_amount) || 0) > 0 ? ` | Refund (${row.payment_type || 'Cash'})` : ''}</strong>;
                          }
                          const isAdjustment = row.payment_type && (row.payment_type.includes('Adjustment') || row.payment_type.includes('Manual Adjustment'));
                          if (isAdjustment) {
                            return <strong style={{ color: '#0284c7', fontSize: '0.84rem' }}><ClipboardList size={13} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} />{row.payment_type}</strong>;
                          }
                          return (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <strong style={{ color: '#059669', fontSize: '0.84rem' }}>
                                CASH RECEIVE {row.payment_type && row.payment_type !== 'Cash' ? `(${row.payment_type})` : ''}
                              </strong>
                              {user?.role === 'admin' && parseFloat(row.net_amount) === 0 && parseFloat(row.paid_amount) > 0 && (
                                <button className="btn-secondary" style={{ padding: '2px 6px', fontSize: '0.7rem', height: '20px', lineHeight: '1' }} onClick={() => handleUndoPayment(row.id)} disabled={undoLoading}>
                                  Undo
                                </button>
                              )}
                            </div>
                          );
                        }}
                        style={{ minWidth: '175px' }}
                      />
                      <Column
                        body={row => {
                          if (row.isOpening) return null;
                          let items = [];
                          try { items = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []); } catch (e) { }
                          if (items.length > 0) {
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center' }}>
                                {items.map((item, idx) => (
                                  <div key={`${row.id}-${item.id || idx}`} style={{ display: 'flex', alignItems: 'center', minHeight: '28px' }}>
                                      <input
                                        key={`qty-${row.id}-${item.id || idx}-${item.qty}`}
                                        type="number"
                                        defaultValue={item.qty}
                                        style={{ width: '50px', padding: '2px 4px', fontSize: '0.8rem', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'center' }}
                                        onBlur={(e) => { if (e.target.value !== String(item.qty)) handleItemUpdate(row.id, item.id, e.target.value, item.rate); }}
                                        onClick={(e) => e.stopPropagation()}
                                      />
                                  </div>
                                ))}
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
                          let items = [];
                          try { items = typeof row.items === 'string' ? JSON.parse(row.items) : (row.items || []); } catch (e) { }
                          if (items.length > 0) {
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-end' }}>
                                {items.map((item, idx) => (
                                  <div key={`${row.id}-${item.id || idx}`} style={{ minHeight: '28px', display: 'flex', alignItems: 'center' }}>
                                      <input
                                        key={`rate-${row.id}-${item.id || idx}-${item.rate}`}
                                        type="number"
                                        defaultValue={item.rate}
                                        style={{ width: '60px', padding: '2px 4px', fontSize: '0.8rem', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'right' }}
                                        onBlur={(e) => { if (e.target.value !== String(item.rate)) handleItemUpdate(row.id, item.id, item.qty, e.target.value); }}
                                        onClick={(e) => e.stopPropagation()}
                                      />
                                  </div>
                                ))}
                                {parseFloat(row.delivery_charges || 0) > 0 && (
                                  <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>{parseFloat(row.delivery_charges).toLocaleString()}</div>
                                )}
                                {parseFloat(row.discount || 0) > 0 && (
                                  <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#dc2626' }}>-{parseFloat(row.discount).toLocaleString()}</div>
                                )}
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
                          const vNum1 = row.vehicle_number;
                          const vNum2 = row.vehicle_number2;
                          if (vNum1 && vNum2) return <span style={{ fontWeight: 500, color: '#475569' }}>{vNum1} / {vNum2}</span>;
                          if (vNum1) return <span style={{ fontWeight: 500, color: '#475569' }}>{vNum1}</span>;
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
                          return creditVal > 0
                            ? <span style={{ fontWeight: 700, color: '#16a34a' }}>{creditVal.toLocaleString()}</span>
                            : <span style={{ color: '#cbd5e1' }}>—</span>;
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
                      <Column
                        body={row => {
                          if (row.isOpening) return null;
                          return (
                            <ActionMenu
                              onEdit={() => handleOpenLedgerEdit(row)}
                              onDelete={() => handleDeleteLedgerRow(row)}
                            />
                          );
                        }}
                        style={{ textAlign: 'center', width: '72px' }}
                      />
                    </DataTable>
                  </div>
                )}

                {/* Bottom Manual Ledger Adjustment Panel (Admin only) */}
                {user?.role === 'admin' && (
                  <div className="ledger-adjustment-panel" style={{ marginTop: '18px', background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px dashed #cbd5e1' }}>
                    <h4 style={{ margin: '0 0 12px 0', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.95rem' }}>
                      <Plus size={16} color="#3b82f6" /> Add Manual Ledger Entry (Adjustment)
                    </h4>
                    <form onSubmit={handlePostAdjustment} style={{ display: 'flex', gap: '12px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                      <div className="form-group" style={{ flex: '1', minWidth: '140px', margin: 0 }}>
                        <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: '4px', display: 'block', color: '#64748b' }}>Adjustment Type</label>
                        <select
                          value={adjForm.type}
                          onChange={e => setAdjForm({ ...adjForm, type: e.target.value })}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', outline: 'none', fontSize: '0.85rem' }}
                        >
                          <option value="Debit">Debit (+ Increases Balance)</option>
                          <option value="Credit">Credit (- Decreases Balance)</option>
                        </select>
                      </div>
                      <div className="form-group" style={{ flex: '2', minWidth: '200px', margin: 0 }}>
                        <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: '4px', display: 'block', color: '#64748b' }}>Memo / Description</label>
                        <input
                          type="text"
                          value={adjForm.notes}
                          onChange={e => setAdjForm({ ...adjForm, notes: e.target.value })}
                          placeholder="e.g. Claim adjustment, discount, manual discount"
                          required
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                        />
                      </div>
                      <div className="form-group" style={{ flex: '1', minWidth: '145px', margin: 0 }}>
                        <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: '4px', display: 'block', color: '#64748b' }}>Date</label>
                        <DateInput
                          required
                          value={adjForm.adjustment_date}
                          onChange={e => setAdjForm({ ...adjForm, adjustment_date: e.target.value })}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                        />
                      </div>
                      <div className="form-group" style={{ flex: '1', minWidth: '150px', margin: 0 }}>
                        <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: '4px', display: 'block', color: '#64748b' }}>Adjustment Amount (Rs.)</label>
                        <input
                          type="number"
                          step="0.01"
                          required
                          value={adjForm.amount}
                          onChange={e => setAdjForm({ ...adjForm, amount: e.target.value })}
                          placeholder="0.00"
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                        />
                      </div>
                      <button type="submit" className="btn-primary" style={{ height: '36px', background: '#2563eb', padding: '0 20px', fontSize: '0.85rem', border: 'none' }} disabled={loading}>
                        {loading ? "Posting..." : "Save Entry"}
                      </button>
                    </form>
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

      {/* Receive Payment Modal */}
      {showPaymentModal && selectedCustomer && (
        <div className="modal-overlay" onClick={() => setShowPaymentModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '400px' }}>
            <div className="modal-header">
              <h3>Receive Payment</h3>
              <button className="modal-close" onClick={() => setShowPaymentModal(false)}><X size={20} /></button>
            </div>
            <form onSubmit={handlePayment} className="custom-form">
              <div style={{ background: '#f8fafc', padding: '15px', borderRadius: '8px', marginBottom: '20px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.8rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 600 }}>Customer</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#1e293b' }}>{selectedCustomer.name}</div>
                <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.85rem', color: '#64748b' }}>Current Balance:</span>
                  <span style={{ fontWeight: 700, color: liveBalance > 0 ? '#e11d48' : liveBalance < 0 ? '#3b82f6' : '#64748b' }}>
                    Rs. {Math.abs(liveBalance).toLocaleString()}
                    {liveBalance > 0 ? ' (Receivable)' : liveBalance < 0 ? ' (Advance)' : ' (Settled)'}
                  </span>
                </div>
                {liveBalance < 0 && (
                  <div style={{ marginTop: '8px', fontSize: '0.75rem', color: '#3b82f6', background: '#eff6ff', padding: '6px', borderRadius: '4px' }}>
                    ⚡ Customer has advance balance of Rs. {Math.abs(liveBalance).toLocaleString()}
                  </div>
                )}
              </div>

              <div className="form-group" style={{ marginBottom: '15px' }}>
                <label>Payment Date *</label>
                <DateInput
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: '15px' }}>
                <label>Payment Amount *</label>
                <div className="input-wrapper">
                  <Banknote size={18} />
                  <input type="number" required min="1" value={paymentAmount} placeholder="e.g. 5000"
                    onChange={(e) => setPaymentAmount(e.target.value)} />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '15px' }}>
                <label>Payment Method *</label>
                <select value={paymentType} onChange={(e) => {
                  setPaymentType(e.target.value);
                  if (e.target.value !== 'Bank') setSelectedBank("");
                }}
                  style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #cbd5e1', outline: 'none' }}>
                  <option value="Cash">Cash Account</option>
                  <option value="Bank">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>

              {paymentType === 'Bank' && (
                <div className="form-group" style={{ marginBottom: '15px' }}>
                  <label>Select Receiving Bank *</label>
                  <select value={selectedBank} onChange={(e) => setSelectedBank(e.target.value)}
                    style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #3b82f6', background: '#f0f9ff', outline: 'none' }}
                    required
                  >
                    <option value="">-- Select Bank --</option>
                    {bankAccounts.filter(b => {
                      const name = b.bank_name.toLowerCase().trim();
                      return name !== 'cash' && name !== 'cash account';
                    }).map(b => {
                      const digits = b.account_number ? b.account_number.slice(-4) : '';
                      return <option key={b.id} value={`${b.bank_name} ${digits ? `(****${digits})` : ''}`}>{b.bank_name} {digits ? `(****${digits})` : ''}</option>;
                    })}
                  </select>
                </div>
              )}

              <div className="form-group" style={{ marginBottom: '20px' }}>
                <label>Reference / Note (Optional)</label>
                <div className="input-wrapper">
                  <FileText size={18} />
                  <input type="text" value={paymentRef} placeholder="e.g. Sent via Easypaisa"
                    onChange={(e) => setPaymentRef(e.target.value)} />
                </div>
              </div>

              <div className="form-actions" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button type="button" className="btn-secondary" onClick={() => setShowPaymentModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={loading}>
                  {loading ? "Processing..." : "Confirm Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print Receipt Modal - with advance breakdown */}
      {showReceipt && receiptData && (
        <div className="modal-overlay receipt-preview-overlay" style={{ zIndex: 1000 }} onClick={() => setShowReceipt(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '450px', borderRadius: '12px', padding: '20px', border: 'none', background: '#ffffff' }}>
            <div className="modal-header no-print" style={{ padding: '0 0 15px 0', borderBottom: '1px solid #eee', marginBottom: '15px' }}>
              <h3>📋 Payment Voucher</h3>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={() => window.print()} style={{ background: '#10b981', color: 'white', border: 'none', padding: '8px 15px', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px' }}><Printer size={16} /> Print Bill</button>
                <button className="modal-close" onClick={() => setShowReceipt(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
              </div>
            </div>

            <div className="print-bill-box" style={{ background: 'white', padding: '0', width: '100%', color: 'black', fontFamily: 'monospace' }}>
              <div style={{ textAlign: 'center' }}>
                <h2>HAJI CEMENT TRADERS</h2>
                <div style={{ fontSize: '11px', margin: '5px 0' }}>
                  <p style={{ margin: '2px 0' }}>Tariq Mehmood: 0300-8485288</p>
                  <p style={{ margin: '2px 0' }}>Adeel: 0304-4556294</p>
                </div>
                <p style={{ fontSize: '10px', margin: '5px 0' }}>
                  Lahore - Sheikhupura - Faisalabad Rd,<br />
                  Kot Abdul Malik, 39250
                </p>
              </div>

              <div style={{ borderTop: '1.5px dashed #000', margin: '8px 0' }}></div>
              <h3 style={{ textAlign: 'center', fontSize: '15px', margin: '8px 0', fontWeight: '900' }}>RECEIPT VOUCHER</h3>

              <div style={{ margin: '10px 0', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <div style={{ display: 'flex' }}><span style={{ width: '90px' }}>Receipt No</span> <span>: PYM-{receiptData.id}</span></div>
                <div style={{ display: 'flex' }}><span style={{ width: '90px' }}>Date</span> <span>: {new Date(receiptData.payment_date).toLocaleDateString('en-GB')} {new Date(receiptData.payment_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
                <div style={{ display: 'flex' }}><span style={{ width: '90px' }}>Post By</span> <span>: {user?.name || user?.username || 'Admin'}</span></div>
                <div style={{ display: 'flex' }}><span style={{ width: '90px' }}>Name</span> <span>: {receiptData.customer_name}</span></div>
                {receiptData.customer_phone && <div style={{ display: 'flex' }}><span style={{ width: '90px' }}>Phone</span> <span>: {receiptData.customer_phone}</span></div>}
                {receiptData.customer_address && <div style={{ display: 'flex' }}><span style={{ width: '90px' }}>Address</span> <span>: {receiptData.customer_address}</span></div>}
                <div style={{ display: 'flex' }}><span style={{ width: '90px' }}>Payment Type</span> <span>: {receiptData.payment_type}</span></div>
              </div>

              <div style={{ borderTop: '1.5px dashed #000', margin: '8px 0' }}></div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: '900', margin: '5px 0' }}>
                <span>PAID NOW</span>
                <span>Rs. {receiptData.amount.toLocaleString()}/-</span>
              </div>

              <div style={{ borderTop: '1.5px dashed #000', margin: '8px 0' }}></div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', margin: '5px 0' }}>
                <span>PREVIOUS BALANCE</span>
                <span>Rs. {receiptData.previousBalance.toLocaleString()}/-</span>
              </div>

              {/* Advance breakdown - Change #4 */}
              {receiptData.isAdvance && receiptData.previousBalance > 0 && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', margin: '5px 0', color: '#16a34a' }}>
                    <span>PAID AGAINST BILL</span>
                    <span>Rs. {receiptData.previousBalance.toLocaleString()}/-</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', margin: '5px 0', color: '#3b82f6' }}>
                    <span>ADVANCE PAYMENT</span>
                    <span>Rs. {(receiptData.amount - receiptData.previousBalance).toLocaleString()}/-</span>
                  </div>
                </>
              )}

              {receiptData.isAdvance && receiptData.previousBalance <= 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', margin: '5px 0', color: '#3b82f6' }}>
                  <span>ADVANCE PAYMENT</span>
                  <span>Rs. {receiptData.amount.toLocaleString()}/-</span>
                </div>
              )}

              <div style={{ borderTop: '1.5px dashed #000', margin: '8px 0' }}></div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', fontWeight: 'bold', margin: '5px 0' }}>
                <span>{receiptData.newBalance < 0 ? 'ADVANCE BALANCE' : 'REMAINING BALANCE'}</span>
                <span style={{ color: receiptData.newBalance < 0 ? '#3b82f6' : '#ef4444' }}>
                  Rs. {Math.abs(receiptData.newBalance).toLocaleString()}/- {receiptData.newBalance < 0 ? '(Advance)' : '(Due)'}
                </span>
              </div>

              <div style={{ borderTop: '1.5px dashed #000', margin: '8px 0' }}></div>

              <h3 style={{ textAlign: 'center', fontSize: '15px', margin: '8px 0', fontWeight: '900', color: receiptData.newBalance > 0 ? '#ef4444' : receiptData.newBalance < 0 ? '#16a34a' : '#64748b' }}>
                {receiptData.newBalance > 0 ? 'PENDING' : receiptData.newBalance < 0 ? 'ADVANCE RECEIVED' : 'CLEAR'}
              </h3>

              <div style={{ borderTop: '1.5px dashed #000', margin: '8px 0' }}></div>

              <div style={{ textAlign: 'center', marginTop: '10px', fontSize: '11px' }}>
                <p style={{ margin: '2px 0' }}>For Any Query:</p>
                <p style={{ margin: '2px 0', fontWeight: 'bold' }}>0300-8485288 / 0304-4556294</p>
                <div style={{ borderTop: '1px dashed #000', margin: '8px 0' }}></div>
                <p style={{ fontWeight: 'bold', fontSize: '10px', textTransform: 'uppercase', marginTop: '5px' }}>Thank you for your trust</p>
                <p style={{ fontWeight: 'bold', fontSize: '10px', textTransform: 'uppercase' }}>We appreciate your business</p>
                <div style={{ borderTop: '1px dashed #000', margin: '8px 0' }}></div>
              </div>
            </div>
          </div>
        </div>
      )}

      <CustomerTransferModal
        visible={showTransferModal}
        onClose={() => setShowTransferModal(false)}
        customers={records}
        initialFromCustomer={transferFromCustomer}
        activeModule={activeTab}
        onSuccess={async () => {
          const updated = await fetchRecords();
          if (showLedgerModal && selectedCustomer) {
            const refreshedCust = (updated || []).find(c => c.id === selectedCustomer.id) || selectedCustomer;
            setSelectedCustomer(refreshedCust);
            openLedger(refreshedCust, ledgerFilter);
          }
        }}
      />

      {editingLedgerRow && (
        <div className="modal-overlay" onClick={() => setEditingLedgerRow(null)} style={{ zIndex: 100000 }}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '620px', width: '95%', borderRadius: '16px', zIndex: 100001 }}>
            <div className="modal-header">
              <div className="header-info">
                <Pencil size={20} color="#3b82f6" />
                <h3>Edit Ledger Entry (Sale #{editingLedgerRow.id})</h3>
              </div>
              <button className="modal-close" onClick={() => setEditingLedgerRow(null)}><X size={20} /></button>
            </div>
            <form onSubmit={handleSaveLedgerEdit} style={{ padding: '20px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', marginBottom: '16px' }}>
                <div>
                  <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Date</label>
                  <input
                    type="date"
                    value={editingLedgerRow.created_at}
                    onChange={(e) => setEditingLedgerRow({ ...editingLedgerRow, created_at: e.target.value })}
                    style={{ width: '100%', padding: '7px 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Vehicle No</label>
                  <input
                    type="text"
                    value={editingLedgerRow.vehicle_number}
                    onChange={(e) => setEditingLedgerRow({ ...editingLedgerRow, vehicle_number: e.target.value })}
                    placeholder="e.g. LEA-1234"
                    style={{ width: '100%', padding: '7px 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Delivery Charges</label>
                  <input
                    type="number"
                    step="any"
                    value={editingLedgerRow.delivery_charges}
                    onChange={(e) => setEditingLedgerRow({ ...editingLedgerRow, delivery_charges: e.target.value })}
                    style={{ width: '100%', padding: '7px 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                  />
                </div>
              </div>

              {editingLedgerRow.items.length === 0 ? (
                <p style={{ color: '#64748b', marginBottom: '16px' }}>No editable product items in this row.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '20px' }}>
                  {editingLedgerRow.items.map((item, idx) => (
                    <div key={item.id || idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: '10px', alignItems: 'center', background: '#f8fafc', padding: '10px 12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                      <div>
                        <label style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Product</label>
                        <select
                          required
                          value={item.product_name}
                          onChange={(e) => {
                            const selectedName = e.target.value;
                            const matched = ledgerProducts.find(p => formatItemName(p.brand, p.name) === selectedName);
                            const next = [...editingLedgerRow.items];
                            next[idx] = {
                              ...next[idx],
                              product_name: selectedName,
                              ...(matched && matched.sale_price ? { rate: matched.sale_price } : {})
                            };
                            setEditingLedgerRow({ ...editingLedgerRow, items: next });
                          }}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 600, background: 'white' }}
                        >
                          {!ledgerProducts.some(p => formatItemName(p.brand, p.name) === item.product_name) && (
                            <option value={item.product_name}>{item.product_name}</option>
                          )}
                          {ledgerProducts.map((p) => {
                            const label = formatItemName(p.brand, p.name);
                            return (
                              <option key={p.id} value={label}>{label}</option>
                            );
                          })}
                        </select>
                        <small style={{ color: '#64748b' }}>Total: Rs. {(Number(item.qty || 0) * Number(item.rate || 0)).toLocaleString()}</small>
                      </div>
                      <div>
                        <label style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Qty</label>
                        <input
                          type="number"
                          step="any"
                          required
                          value={item.qty}
                          onChange={(e) => {
                            const next = [...editingLedgerRow.items];
                            next[idx] = { ...next[idx], qty: e.target.value };
                            setEditingLedgerRow({ ...editingLedgerRow, items: next });
                          }}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Rate</label>
                        <input
                          type="number"
                          step="any"
                          required
                          value={item.rate}
                          onChange={(e) => {
                            const next = [...editingLedgerRow.items];
                            next[idx] = { ...next[idx], rate: e.target.value };
                            setEditingLedgerRow({ ...editingLedgerRow, items: next });
                          }}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                        />
                      </div>
                      {editingLedgerRow.items.length > 1 && (
                        <button
                          type="button"
                          title="Remove product"
                          onClick={() => {
                            const next = editingLedgerRow.items.filter((_, i) => i !== idx);
                            setEditingLedgerRow({ ...editingLedgerRow, items: next });
                          }}
                          style={{
                            background: '#fee2e2',
                            color: '#dc2626',
                            border: '1px solid #fecaca',
                            borderRadius: '6px',
                            padding: '6px 8px',
                            cursor: 'pointer',
                            marginTop: '16px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    const firstProd = ledgerProducts[0];
                    const defaultName = firstProd ? formatItemName(firstProd.brand, firstProd.name) : '';
                    const defaultRate = firstProd?.sale_price || '';
                    setEditingLedgerRow({
                      ...editingLedgerRow,
                      items: [
                        ...editingLedgerRow.items,
                        { id: null, product_name: defaultName, qty: 1, rate: defaultRate }
                      ]
                    });
                  }}
                >
                  + Add Product
                </button>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button type="button" className="btn-secondary" onClick={() => setEditingLedgerRow(null)}>Cancel</button>
                  <button type="submit" className="btn-primary" disabled={savingLedgerEdit || editingLedgerRow.items.length === 0}>
                    {savingLedgerEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {balanceAdjustModal && (
        <div className="modal-overlay" onClick={() => setBalanceAdjustModal(null)} style={{ zIndex: 100000 }}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '420px', width: '95%', borderRadius: '16px', zIndex: 100001 }}>
            <div className="modal-header">
              <div className="header-info">
                <Banknote size={20} color={balanceAdjustModal.type === 'Debit' ? '#16a34a' : '#dc2626'} />
                <h3>{balanceAdjustModal.type === 'Debit' ? 'Add Payment' : 'Less Payment'}: {balanceAdjustModal.customer?.name}</h3>
              </div>
              <button className="modal-close" onClick={() => setBalanceAdjustModal(null)}><X size={20} /></button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!balanceAdjustModal.amount || Number(balanceAdjustModal.amount) <= 0) return;
                setSavingBalanceAdjust(true);
                try {
                  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
                  const res = await fetch(`${API_BASE_URL}/sales/adjustment`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`
                    },
                    body: JSON.stringify({
                      customer_id: balanceAdjustModal.customer.id,
                      type: balanceAdjustModal.type,
                      amount: parseFloat(balanceAdjustModal.amount),
                      notes: balanceAdjustModal.notes,
                      adjustment_date: balanceAdjustModal.date
                    })
                  });
                  if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    throw new Error(errData.error || errData.msg || 'Failed to save');
                  }
                  await fetchRecords();
                  setBalanceAdjustModal(null);
                } catch (err) {
                  alert(err.message || 'Failed to update balance');
                } finally {
                  setSavingBalanceAdjust(false);
                }
              }}
              style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Amount (Rs.)</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={balanceAdjustModal.amount}
                  onChange={(e) => setBalanceAdjustModal({ ...balanceAdjustModal, amount: e.target.value })}
                  placeholder="Enter amount"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Date</label>
                <input
                  type="date"
                  required
                  value={balanceAdjustModal.date}
                  onChange={(e) => setBalanceAdjustModal({ ...balanceAdjustModal, date: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Notes</label>
                <input
                  type="text"
                  value={balanceAdjustModal.notes}
                  onChange={(e) => setBalanceAdjustModal({ ...balanceAdjustModal, notes: e.target.value })}
                  placeholder="Optional notes"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button type="button" className="btn-secondary" onClick={() => setBalanceAdjustModal(null)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={savingBalanceAdjust}>
                  {savingBalanceAdjust ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {receiveStockModal && (
        <div className="modal-overlay" onClick={() => setReceiveStockModal(null)} style={{ zIndex: 100000 }}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px', width: '95%', borderRadius: '16px', zIndex: 100001 }}>
            <div className="modal-header">
              <div className="header-info">
                <h3>Receive Stock: {receiveStockModal.customer?.name}</h3>
              </div>
              <button className="modal-close" onClick={() => setReceiveStockModal(null)}><X size={20} /></button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!receiveStockModal.product_id || !receiveStockModal.qty || !receiveStockModal.rate) return;
                setSavingReceiveStock(true);
                try {
                  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
                  const res = await fetch(`${API_BASE_URL}/sales/receive-stock`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`
                    },
                    body: JSON.stringify({
                      customer_id: receiveStockModal.customer.id,
                      product_id: receiveStockModal.product_id,
                      qty: parseFloat(receiveStockModal.qty),
                      rate: parseFloat(receiveStockModal.rate),
                      receive_date: receiveStockModal.date,
                      notes: receiveStockModal.notes
                    })
                  });
                  if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    throw new Error(errData.error || errData.msg || 'Failed to receive stock');
                  }
                  await fetchRecords();
                  setReceiveStockModal(null);
                } catch (err) {
                  alert(err.message || 'Failed to receive stock');
                } finally {
                  setSavingReceiveStock(false);
                }
              }}
              style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Search Product</label>
                <input
                  type="text"
                  value={receiveStockSearch}
                  onChange={(e) => setReceiveStockSearch(e.target.value)}
                  placeholder="Search product by name or brand..."
                  style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '8px' }}
                />
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Select Product (Add Stock To) *</label>
                <select
                  required
                  value={receiveStockModal.product_id}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const matched = ledgerProducts.find(p => String(p.id) === String(pid));
                    setReceiveStockModal({
                      ...receiveStockModal,
                      product_id: pid,
                      rate: matched?.price || matched?.sale_price || receiveStockModal.rate
                    });
                  }}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white' }}
                >
                  <option value="">-- Choose Product --</option>
                  {ledgerProducts
                    .filter(p => !receiveStockSearch.trim() || formatItemName(p.brand, p.name).toLowerCase().includes(receiveStockSearch.toLowerCase()))
                    .sort((a, b) => formatItemName(a.brand, a.name).localeCompare(formatItemName(b.brand, b.name)))
                    .map(p => (
                    <option key={p.id} value={p.id}>{formatItemName(p.brand, p.name)} (Stock: {p.stock_quantity})</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Quantity *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={receiveStockModal.qty}
                    onChange={(e) => setReceiveStockModal({ ...receiveStockModal, qty: e.target.value })}
                    placeholder="Qty"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Rate (Rs.) *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={receiveStockModal.rate}
                    onChange={(e) => setReceiveStockModal({ ...receiveStockModal, rate: e.target.value })}
                    placeholder="Rate"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                  />
                </div>
              </div>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Date</label>
                <input
                  type="date"
                  required
                  value={receiveStockModal.date}
                  onChange={(e) => setReceiveStockModal({ ...receiveStockModal, date: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: '4px' }}>Notes (Optional)</label>
                <input
                  type="text"
                  value={receiveStockModal.notes}
                  onChange={(e) => setReceiveStockModal({ ...receiveStockModal, notes: e.target.value })}
                  placeholder="Optional notes"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button type="button" className="btn-secondary" onClick={() => setReceiveStockModal(null)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={savingReceiveStock}>
                  {savingReceiveStock ? 'Saving...' : 'Receive Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}