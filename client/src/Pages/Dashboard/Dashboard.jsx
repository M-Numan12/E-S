// DYNAMIC API PATCH
const API_BASE_URL = process.env.REACT_APP_API_URL ? `${process.env.REACT_APP_API_URL}/api` : 'https://erp-backend-3rf8.onrender.com/api';

import React, { useContext, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Building2, Store, Package, Boxes, Receipt, Users as UsersIcon,
  Truck, Wallet, Banknote, UserSquare2, MoreHorizontal,
  ArrowUpRight, ShieldAlert, Landmark, Plus,
  TrendingUp, CheckCircle2, FileText, FileSpreadsheet, ClipboardList
} from "lucide-react";
import { AuthContext } from '../../context/AuthContext';
import { formatDate } from '../../utils/dateUtils';
import "../../Styles/Dashboard.scss";

export default function Dashboard() {
  const { user } = useContext(AuthContext);
  const [stats, setStats] = useState({
    products: 0,
    lowStock: 0,
    customers: 0,
    monthlyExpenses: 0,
    todaySales: 0,
    todayCount: 0,
    monthlySales: 0,
    monthlySalesCount: 0
  });
  const [recentSales, setRecentSales] = useState([]);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const headers = { "Authorization": `Bearer ${localStorage.getItem('token')}` };
        const counterQuery = user?.role === 'admin' ? '' : `?type=${user?.module_type}`;
        const salesQuery = user?.role === 'admin'
          ? '?limit=250'
          : `?type=${encodeURIComponent(user?.module_type || '')}&limit=250`;

        const [prodRes, expRes, custRes, salesRes] = await Promise.all([
          fetch(`${API_BASE_URL}/products${counterQuery}`, { headers }),
          fetch(`${API_BASE_URL}/expenses${counterQuery}`, { headers }),
          fetch(`${API_BASE_URL}/customers${counterQuery}`, { headers }),
          fetch(`${API_BASE_URL}/sales${salesQuery}`, { headers })
        ]);

        const [products, expenses, customers, sales] = await Promise.all([
          prodRes.ok ? prodRes.json() : [],
          expRes.ok ? expRes.json() : [],
          custRes.ok ? custRes.json() : [],
          salesRes.ok ? salesRes.json() : []
        ]);

        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();
        const todayStr = now.toLocaleDateString('en-CA');

        const isCurrentMonth = (dateStr) => {
          if (!dateStr) return false;
          if (typeof dateStr === 'string') {
            const cleanStr = dateStr.split('T')[0];
            const parts = cleanStr.split('-');
            if (parts.length >= 2) {
              const y = parseInt(parts[0], 10);
              const m = parseInt(parts[1], 10) - 1;
              return y === currentYear && m === currentMonth;
            }
          }
          const d = new Date(dateStr);
          return !isNaN(d.getTime()) && d.getFullYear() === currentYear && d.getMonth() === currentMonth;
        };

        const isToday = (dateStr) => {
          if (!dateStr) return false;
          const d = new Date(dateStr);
          return !isNaN(d.getTime()) && d.toLocaleDateString('en-CA') === todayStr;
        };

        const prodArr = Array.isArray(products) ? products : [];
        const expArr = Array.isArray(expenses) ? expenses : [];
        const custArr = Array.isArray(customers) ? customers : [];
        const salesArr = Array.isArray(sales) ? sales : [];

        const lowList = prodArr
          .filter(p => parseFloat(p.stock_quantity || 0) <= parseFloat(p.minimum_stock || 0))
          .sort((a, b) => parseFloat(a.stock_quantity || 0) - parseFloat(b.stock_quantity || 0));

        let todaySalesTotal = 0;
        let todaySalesCount = 0;
        let monthlySalesTotal = 0;
        let monthlySalesCount = 0;

        for (let i = 0; i < salesArr.length; i++) {
          const s = salesArr[i];
          const amt = parseFloat(s.net_amount ?? s.total_amount ?? 0) || 0;
          if (isCurrentMonth(s.created_at)) {
            monthlySalesTotal += amt;
            monthlySalesCount += 1;
          }
          if (isToday(s.created_at)) {
            todaySalesTotal += amt;
            todaySalesCount += 1;
          }
        }

        const monthlyExpTotal = expArr.reduce((sum, e) => {
          const dateVal = e.expense_date || e.created_at;
          if (isCurrentMonth(dateVal)) {
            return sum + (parseFloat(e.amount || 0) || 0);
          }
          return sum;
        }, 0);

        setStats({
          products: prodArr.length,
          lowStock: lowList.length,
          customers: custArr.length,
          monthlyExpenses: monthlyExpTotal,
          todaySales: todaySalesTotal,
          todayCount: todaySalesCount,
          monthlySales: monthlySalesTotal,
          monthlySalesCount
        });
        setLowStockItems(lowList.slice(0, 5));
        setRecentSales(salesArr.slice(0, 6));
      } catch (err) {
        console.error("Dashboard stats fetching failed", err);
      } finally {
        setLoadingTelemetry(false);
      }
    };

    fetchStats();
    const handleSync = () => {
      if (!document.hidden) fetchStats();
    };
    const interval = setInterval(handleSync, 30000);
    document.addEventListener('visibilitychange', handleSync);
    window.addEventListener('erp:db-sync', handleSync);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleSync);
      window.removeEventListener('erp:db-sync', handleSync);
    };
  }, [user]);

  const allModules = [
    { id: "products", name: "Product Catalog", path: "/products", icon: <Package size={17} />, desc: "Pricing & SKUs", tone: "orange" },
    { id: "stock", name: "Stock Inventory", path: "/stock", icon: <Boxes size={17} />, desc: "Warehouse levels", tone: "teal" },
    { id: "billing", name: "Billing POS", path: "/billing", icon: <Receipt size={17} />, desc: "Invoices & returns", tone: "emerald" },
    { id: "daily-order", permissionKeys: ["daily-order", "billing", "customers"], name: "Daily Order", path: "/daily-order", icon: <ClipboardList size={17} />, desc: "Pending & delivered orders", tone: "amber" },
    { id: "customers", name: "Customers CRM", path: "/customers", icon: <UsersIcon size={17} />, desc: "Accounts & credit", tone: "blue" },
    { id: "balance-sheet", permissionKey: "customers", name: "Balance Sheet", path: "/balance-sheet", icon: <FileSpreadsheet size={17} />, desc: "All balances & ledgers", tone: "emerald" },
    { id: "suppliers", name: "Suppliers / Factory", path: "/suppliers", icon: <UserSquare2 size={17} />, desc: "Factory payables", tone: "violet" },
    { id: "transport", name: "Transport Fleet", path: "/transport", icon: <Truck size={17} />, desc: "Vehicles & freight", tone: "cyan" },
    { id: "expenses", name: "Daily Expenses", path: "/expenses", icon: <Wallet size={17} />, desc: "Overheads & fleet", tone: "rose" },
    { id: "salary", name: "Employee Salary", path: "/salary", icon: <Banknote size={17} />, desc: "Payroll & payouts", tone: "emerald" },
    // { id: "profit", name: "Profit & Loss", path: "/profit", icon: <LineChart size={17} />, desc: "Analytics", tone: "emerald" },
    // { id: "rent", name: "Rent Tracking", path: "/rent", icon: <Home size={17} />, desc: "Property", tone: "amber" },
    // { id: "investment", name: "Investments", path: "/investment", icon: <TrendingUp size={17} />, desc: "Track ROI", tone: "amber" },
    { id: "accounts", name: "Bank Accounts", path: "/accounts", icon: <Landmark size={17} />, desc: "Cash & bank flow", tone: "indigo" },
    { id: "staff", name: "Staff Ledger", path: "/staff", icon: <UsersIcon size={17} />, desc: "Staff advances", tone: "amber" },
    { id: "other-expenses", name: "Misc Expenses", path: "/other-expenses", icon: <MoreHorizontal size={17} />, desc: "Other vouchers", tone: "rose" },
    { id: "users", name: "Admin Control", path: "/users", icon: <ShieldAlert size={17} />, desc: "Users & devices", tone: "violet" }
  ];

  const hasPermission = (moduleId) => {
    if (user?.role === 'admin') return true;
    return user?.permissions?.includes(moduleId);
  };

  const greeting = (() => {
    const h = currentTime.getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  })();

  const visibleModules = allModules.filter((m) =>
    Array.isArray(m.permissionKeys)
      ? m.permissionKeys.some((k) => hasPermission(k))
      : hasPermission(m.permissionKey || m.id)
  );

  const getPaymentBadge = (sale) => {
    const bal = parseFloat(sale.balance_amount || 0);
    const paid = parseFloat(sale.paid_amount || 0);
    if (bal <= 0.5) return { label: "Paid", cls: "paid" };
    if (paid > 0) return { label: "Partial", cls: "partial" };
    return { label: "Credit", cls: "credit" };
  };

  return (
    <div className="dashboard-container exec-dashboard">
      {/* Crisp Executive Page Title Bar */}
      <header className="exec-header">
        <div className="exec-header-left">
          <h1>
            {greeting}, <span>{user?.name || 'Administrator'}</span>
          </h1>
          <p className="exec-sub">
            {currentTime.toLocaleDateString('en-GB', { weekday: 'long' })}, {formatDate(currentTime)}
            {' · '}
            {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            {' — Live operations & financial overview'}
          </p>
        </div>

        <div className="exec-header-actions">
          {hasPermission('expenses') && (
            <Link to="/expenses" className="exec-btn-secondary">
              <Wallet size={15} />
              <span>Record Expense</span>
            </Link>
          )}
          {hasPermission('billing') && (
            <Link to="/billing" className="exec-btn-primary">
              <Plus size={15} />
              <span>New POS Invoice</span>
            </Link>
          )}
        </div>
      </header>

      {/* Unified 4-Column Financial Telemetry Strip */}
      {user?.role === 'admin' && (
        <section className="kpi-ledger-strip" aria-label="Financial Telemetry">
          <Link to="/billing" className="kpi-cell tone-emerald">
            <div className="kpi-top">
              <span className="kpi-label">Today&apos;s Revenue</span>
              <span className="kpi-tag emerald">Today</span>
            </div>
            <div className="kpi-value mono tabular-nums">
              Rs. {Math.round(stats.todaySales).toLocaleString()}
            </div>
            <div className="kpi-foot">
              <span>{stats.todayCount} invoice{stats.todayCount === 1 ? '' : 's'} issued today</span>
              <ArrowUpRight size={13} />
            </div>
          </Link>

          <Link to="/billing" className="kpi-cell tone-amber">
            <div className="kpi-top">
              <span className="kpi-label">Monthly Sales</span>
              <span className="kpi-icon-badge amber"><TrendingUp size={14} /></span>
            </div>
            <div className="kpi-value mono tabular-nums">
              Rs. {Math.round(stats.monthlySales).toLocaleString()}
            </div>
            <div className="kpi-foot">
              <span>{stats.monthlySalesCount} bills this month</span>
              <ArrowUpRight size={13} />
            </div>
          </Link>

          <Link to="/expenses" className="kpi-cell tone-rose">
            <div className="kpi-top">
              <span className="kpi-label">Monthly Expenses</span>
              <span className="kpi-icon-badge rose"><Wallet size={14} /></span>
            </div>
            <div className="kpi-value mono tabular-nums">
              Rs. {Math.round(stats.monthlyExpenses).toLocaleString()}
            </div>
            <div className="kpi-foot">
              <span>{stats.customers.toLocaleString()} registered partners</span>
              <ArrowUpRight size={13} />
            </div>
          </Link>

          <Link to="/stock" className="kpi-cell tone-teal">
            <div className="kpi-top">
              <span className="kpi-label">Inventory Health</span>
              {stats.lowStock > 0 ? (
                <span className="kpi-tag warn">{stats.lowStock} Low</span>
              ) : (
                <span className="kpi-tag emerald">Healthy</span>
              )}
            </div>
            <div className="kpi-value tabular-nums">
              {stats.products.toLocaleString()} <small>SKUs</small>
            </div>
            <div className="kpi-foot">
              <span>{stats.lowStock > 0 ? `${stats.lowStock} item(s) below minimum` : 'All stock above threshold'}</span>
              <ArrowUpRight size={13} />
            </div>
          </Link>
        </section>
      )}

      {/* Asymmetric 2-Column Executive Workspace */}
      <div className="exec-workspace-grid">
        {/* Left Main Column: Live Invoices Ledger + Compact Modules Matrix */}
        <div className="exec-main-col">
          {/* Live Recent Invoices Ledger */}
          {hasPermission('billing') && (
            <section className="ledger-panel">
              <div className="panel-head">
                <div>
                  <h2>Recent Sales Ledger</h2>
                  <p>Latest invoices issued across active sales counters</p>
                </div>
                <Link to="/billing" className="panel-link">
                  <span>View all invoices</span>
                  <ArrowUpRight size={14} />
                </Link>
              </div>

              {loadingTelemetry ? (
                <div className="ledger-empty">Loading live sales ledger...</div>
              ) : recentSales.length === 0 ? (
                <div className="ledger-empty">
                  <FileText size={24} />
                  <div>
                    <strong>No invoices recorded yet</strong>
                    <span>Create your first Wholesale or Retail 1 invoice to see live revenue activity here.</span>
                  </div>
                  <Link to="/billing" className="empty-cta">Open Billing POS</Link>
                </div>
              ) : (
                <div className="ledger-table-wrap">
                  <table className="exec-mini-table">
                    <thead>
                      <tr>
                        <th>Invoice</th>
                        <th>Customer</th>
                        <th>Counter</th>
                        <th>Status</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentSales.map((s) => {
                        const badge = getPaymentBadge(s);
                        return (
                          <tr key={s.id}>
                            <td className="mono id-cell">#{s.id}</td>
                            <td className="cust-cell">
                              <strong>{s.customer_name || 'Walk-in Customer'}</strong>
                              <span>
                                {s.created_at
                                  ? formatDate(s.created_at)
                                  : '—'}
                              </span>
                            </td>
                            <td>
                              <span className={`counter-chip ${(s.sale_type || 'Wholesale').toLowerCase().includes('retail') ? 'retail' : 'wholesale'}`}>
                                {s.sale_type || 'Wholesale'}
                              </span>
                            </td>
                            <td>
                              <span className={`pay-badge ${badge.cls}`}>{badge.label}</span>
                            </td>
                            <td className="num mono amt-cell">
                              Rs. {Math.round(parseFloat(s.net_amount ?? s.total_amount ?? 0)).toLocaleString()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Compact Structured Modules Directory */}
          {visibleModules.length > 0 && (
            <section className="directory-panel">
              <div className="panel-head">
                <div>
                  <h2>Enterprise Modules</h2>
                  <p>Direct access to inventory, CRM, finance, and system administration</p>
                </div>
                <span className="panel-count">{visibleModules.length} active</span>
              </div>
              <div className="directory-grid three-col">
                {visibleModules.map((mod) => (
                  <Link to={mod.path} key={mod.id} className={`dir-item tone-${mod.tone}`}>
                    <div className={`dir-icon tone-${mod.tone}`}>{mod.icon}</div>
                    <div className="dir-copy">
                      <span className="dir-name">{mod.name}</span>
                      <span className="dir-desc">{mod.desc}</span>
                    </div>
                    <ArrowUpRight size={14} className="dir-arrow" />
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right Executive Rail: Sales Counters + Low Stock Watchlist */}
        <aside className="exec-side-col">
          {/* Active Sales Counters */}
          <section className="counters-rail-panel">
            <div className="panel-head">
              <div>
                <h2>Sales Counters</h2>
                <p>Dedicated counter POS &amp; stock desks</p>
              </div>
              <span className="live-pill">Active</span>
            </div>

            <div className="counter-stack">
              {hasPermission('wholesale') && (
                <Link to="/wholesale" className="counter-launch-card wholesale">
                  <div className="cl-top">
                    <span className="cl-tag">Bulk Dispatch</span>
                    <div className="cl-icon"><Building2 size={17} /></div>
                  </div>
                  <h3>Wholesale Counter</h3>
                  <p>Dealer orders, credit ledgers, factory dispatches, and bulk inventory.</p>
                  <div className="cl-action">
                    <span>Open Wholesale Desk</span>
                    <ArrowUpRight size={15} />
                  </div>
                </Link>
              )}

              {hasPermission('retail1') && (
                <Link to="/retail1" className="counter-launch-card retail1">
                  <div className="cl-top">
                    <span className="cl-tag">Counter 01</span>
                    <div className="cl-icon"><Store size={17} /></div>
                  </div>
                  <h3>Retail 1 Counter</h3>
                  <p>Walk-in POS invoicing, thermal receipts, and daily cash galla tracking.</p>
                  <div className="cl-action">
                    <span>Open Retail 1 Desk</span>
                    <ArrowUpRight size={15} />
                  </div>
                </Link>
              )}

              {/* {hasPermission('retail2') && (
                <Link to="/retail2" className="counter-launch-card retail2">
                  <div className="cl-top">
                    <span className="cl-tag">Counter 02</span>
                    <div className="cl-icon"><Store size={17} /></div>
                  </div>
                  <h3>Retail 2 Counter</h3>
                  <p>Fast POS billing &amp; branch sales — Counter 2</p>
                  <div className="cl-action">
                    <span>Open Retail 2 Desk</span>
                    <ArrowUpRight size={15} />
                  </div>
                </Link>
              )} */}
            </div>
          </section>

          {/* Live Low Stock Watchlist */}
          {hasPermission('stock') && (
            <section className="watchlist-panel">
              <div className="panel-head">
                <div>
                  <h2>Stock Watchlist</h2>
                  <p>Items at or below minimum threshold</p>
                </div>
                <Link to="/stock" className="panel-link">
                  <span>Stock</span>
                  <ArrowUpRight size={13} />
                </Link>
              </div>

              {lowStockItems.length === 0 ? (
                <div className="watchlist-healthy">
                  <CheckCircle2 size={18} />
                  <span>All warehouse stock levels are healthy.</span>
                </div>
              ) : (
                <div className="watchlist-rows">
                  {lowStockItems.map((item) => (
                    <Link to="/stock" key={item.id} className="watch-row">
                      <div className="watch-left">
                        <span className="watch-name">{item.name}</span>
                        <span className="watch-meta">{item.module_type || 'Wholesale'} · Min {item.minimum_stock || 0}</span>
                      </div>
                      <span className="watch-qty mono">
                        {parseFloat(item.stock_quantity || 0).toLocaleString()} left
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
