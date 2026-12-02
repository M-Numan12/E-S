// DYNAMIC API PATCH
const API_BASE_URL = process.env.REACT_APP_API_URL ? `${process.env.REACT_APP_API_URL}/api` : 'https://erp-backend-3rf8.onrender.com/api';

import React, { useContext, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Building2, Store, Package, Boxes, Receipt, Users as UsersIcon,
  Truck, Wallet, Banknote, LineChart, UserSquare2, Home,
  TrendingUp, MoreHorizontal, ArrowRight, AlertTriangle
} from "lucide-react";
import { AuthContext } from '../../context/AuthContext';
import "../../Styles/Dashboard.scss";

export default function Dashboard() {
  const { user } = useContext(AuthContext);
  const [stats, setStats] = useState({ products: 0, lowStock: 0, customers: 0, monthlyExpenses: 0 });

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

        // Only request datasets needed to render the four dashboard counters.
        const [prodRes, expRes, custRes] = await Promise.all([
          fetch(`${API_BASE_URL}/products${counterQuery}`, { headers }),
          fetch(`${API_BASE_URL}/expenses${counterQuery}`, { headers }),
          fetch(`${API_BASE_URL}/customers${counterQuery}`, { headers })
        ]);
        const [products, expenses, customers] = await Promise.all([
          prodRes.ok ? prodRes.json() : [],
          expRes.ok ? expRes.json() : [],
          custRes.ok ? custRes.json() : []
        ]);

        // Extract standard stats for Dashboard view rendering
        if (Array.isArray(products) && Array.isArray(expenses) && Array.isArray(customers)) {
          const now = new Date();
          const currentYear = now.getFullYear();
          const currentMonth = now.getMonth();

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

          const newStats = {
            products: products.length,
            lowStock: products.filter(p => parseFloat(p.stock_quantity || 0) <= parseFloat(p.minimum_stock || 0)).length,
            customers: customers.length,
            monthlyExpenses: Array.isArray(expenses)
              ? expenses.reduce((sum, e) => {
                  const dateVal = e.expense_date || e.created_at;
                  if (isCurrentMonth(dateVal)) {
                    return sum + parseFloat(e.amount || 0);
                  }
                  return sum;
                }, 0)
              : 0
          };
          setStats(newStats);
        }
      } catch (err) {
        console.error("Dashboard stats fetching failed", err);
      }
    };
    fetchStats();
    // Smart polling: only when tab is visible
    const interval = setInterval(() => {
      if (!document.hidden) {
        fetchStats();
      }
    }, 90000);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        fetchStats();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user]);

  const modules = [
    { id: "products", name: "Products", path: "/products", icon: <Package size={24} />, desc: "Manage Items", color: "#18181b" },
    { id: "stock", name: "Stock", path: "/stock", icon: <Boxes size={24} />, desc: "Inventory", color: "#b45309" },
    { id: "billing", name: "Billing", path: "/billing", icon: <Receipt size={24} />, desc: "Invoices", color: "#3f3f46" },
    { id: "customers", name: "Customers", path: "/customers", icon: <UsersIcon size={24} />, desc: "CRM", color: "#92400e" },
    { id: "suppliers", name: "Suppliers", path: "/suppliers", icon: <UserSquare2 size={24} />, desc: "Vendors", color: "#27272a" },
    { id: "transport", name: "Transport", path: "/transport", icon: <Truck size={24} />, desc: "Fleet", color: "#b45309" },
    { id: "expenses", name: "Expenses", path: "/expenses", icon: <Wallet size={24} />, desc: "Daily Costs", color: "#9f1239" },
    { id: "salary", name: "Salary", path: "/salary", icon: <Banknote size={24} />, desc: "Payroll", color: "#3f3f46" },
    // { id: "profit", name: "Profit", path: "/profit", icon: <LineChart size={24} />, desc: "Analytics", color: "#15803d" },
    // { id: "rent", name: "Rent", path: "/rent", icon: <Home size={24} />, desc: "Property", color: "#78350f" },
    // { id: "investment", name: "Investment", path: "/investment", icon: <TrendingUp size={24} />, desc: "Track ROI", color: "#18181b" },
    { id: "other-expenses", name: "Other Expenses", path: "/other-expenses", icon: <MoreHorizontal size={24} />, desc: "Misc.", color: "#52525b" }
  ];

  const hasPermission = (moduleId) => {
    if (user?.role === 'admin') return true;
    return user?.permissions?.includes(moduleId);
  };

  return (
    <div className="dashboard-container">
      <header className="dashboard-header">
        <div className="welcome-section">
          <span className="brand-eyebrow">Haji Tariq Cement • Command Center</span>
          <h1>Welcome back, <span className="user-name">{user?.name || 'User'}</span></h1>
          <p className="subtitle">Live operations overview for Haji Tariq Cement &amp; Building Materials.</p>
        </div>
        <div className="current-time">
          <span className="clock-dot" />
          <span>
            {currentTime.toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })} &nbsp;|&nbsp; {currentTime.toLocaleTimeString()}
          </span>
        </div>
      </header>

      {/* Stats Grid - ONLY for Master Admin */}
      {user?.role === 'admin' && (
        <div className="stats-grid">
          <Link to="/products" className="stat-card">
            <div className="stat-icon emerald"><Package size={24} /></div>
            <div className="stat-info">
              <span className="stat-label">Inventory</span>
              <span className="stat-value">{stats.products} Items</span>
            </div>
            <div className="stat-chart mini-line emerald"></div>
          </Link>
          <Link to="/stock" className="stat-card">
            <div className="stat-icon copper"><AlertTriangle size={24} /></div>
            <div className="stat-info">
              <span className="stat-label">Low Stock</span>
              <span className="stat-value">{stats.lowStock} Alerts</span>
            </div>
            <div className="stat-chart mini-line copper"></div>
          </Link>
          <Link to="/customers" className="stat-card">
            <div className="stat-icon teal"><UsersIcon size={24} /></div>
            <div className="stat-info">
              <span className="stat-label">Partners</span>
              <span className="stat-value">{stats.customers} Contacts</span>
            </div>
            <div className="stat-chart mini-line teal"></div>
          </Link>
          <Link to="/expenses" className="stat-card">
            <div className="stat-icon wine"><Wallet size={24} /></div>
            <div className="stat-info">
              <span className="stat-label">Expense Flow</span>
              <span className="stat-value">Rs. {stats.monthlyExpenses.toLocaleString()}</span>
            </div>
            <div className="stat-chart mini-line wine"></div>
          </Link>
        </div>
      )}

      {/* Primary Actions */}
      <h3 className="section-kicker">Active Sales Counters</h3>
      <div className="primary-modules">
        {hasPermission('wholesale') && (
          <Link to="/wholesale" className="primary-card wholesale-card">
            <div className="card-content">
              <div className="card-top-row">
                <span className="counter-badge">Bulk Operations</span>
                <Building2 size={24} className="card-icon" />
              </div>
              <div className="text-content">
                <h3>Wholesale</h3>
                <p>Bulk orders, factory dispatches &amp; stock control</p>
              </div>
              <span className="cta-pill">Open Counter <ArrowRight size={15} /></span>
            </div>
          </Link>
        )}

        {hasPermission('retail1') && (
          <Link to="/retail1" className="primary-card retail-card retail1">
            <div className="card-content">
              <div className="card-top-row">
                <span className="counter-badge">Counter 01</span>
                <Store size={24} className="card-icon" />
              </div>
              <div className="text-content">
                <h3>Retail 1</h3>
                <p>Fast POS billing &amp; walk-in sales — Counter 1</p>
              </div>
              <span className="cta-pill">Open Counter <ArrowRight size={15} /></span>
            </div>
          </Link>
        )}

        {/* {hasPermission('retail2') && (
          <Link to="/retail2" className="primary-card retail-card retail2">
            <div className="card-content">
              <div className="card-top-row">
                <span className="counter-badge">Counter 02</span>
                <Store size={24} className="card-icon" />
              </div>
              <div className="text-content">
                <h3>Retail 2</h3>
                <p>Fast POS billing &amp; branch sales — Counter 2</p>
              </div>
              <span className="cta-pill">Open Counter <ArrowRight size={15} /></span>
            </div>
          </Link>
        )} */}

        {/* {hasPermission('retail3') && (
          <Link to="/retail3" className="primary-card retail-card retail3">
            <div className="card-content">
              <div className="card-top-row">
                <span className="counter-badge">Counter 03</span>
                <Store size={24} className="card-icon" />
              </div>
              <div className="text-content">
                <h3>Retail 3</h3>
                <p>Quick POS Billing - Counter 3</p>
              </div>
              <span className="cta-pill">Open Counter <ArrowRight size={15} /></span>
            </div>
          </Link>
        )} */}
      </div>

      {/* Module Navigation Grid */}
      <div className="module-navigation">
        <h3 className="section-title">Business Modules</h3>
        <div className="secondary-modules">
          {modules.filter(mod => hasPermission(mod.id)).map((mod, idx) => (
            <Link to={mod.path} key={idx} className="secondary-card">
              <div className="mod-left">
                <div className="icon-wrapper" style={{ backgroundColor: `${mod.color}18`, color: mod.color, border: `1px solid ${mod.color}35` }}>
                  {mod.icon}
                </div>
                <div className="mod-info">
                  <h4>{mod.name}</h4>
                  <p>{mod.desc}</p>
                </div>
              </div>
              <ArrowRight size={16} className="mod-arrow" />
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
