import React, { useContext, useState, useEffect, useMemo, useRef } from 'react';
import { NavLink, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  Store,
  Package,
  Boxes,
  Users as UsersIcon,
  UserSquare2,
  Truck,
  Wallet,
  Banknote,
  ShieldAlert,
  LogOut,
  MoreHorizontal,
  ShoppingCart,
  Search,
  Menu,
  X,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  FileSpreadsheet,
  ClipboardList
} from 'lucide-react';
import { AuthContext } from '../context/AuthContext';
import BrandLogo from './BrandLogo';
import '../Styles/Sidebar.scss';

const Sidebar = ({ isOpen, onClose, onOpenMobile, collapsed, onToggleCollapse }) => {
  const { user, logout } = useContext(AuthContext);
  const location = useLocation();
  const navigate = useNavigate();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const cmdInputRef = useRef(null);

  const navSections = useMemo(() => [
    {
      label: 'Workspace',
      tone: 'amber',
      items: [
        { id: 'dashboard', name: 'Overview', path: '/dashboard', icon: <LayoutDashboard size={16} />, tone: 'amber' },
        { id: 'wholesale', name: 'Wholesale Counter', path: '/wholesale', icon: <Building2 size={16} />, tone: 'indigo' },
        { id: 'retail1', name: 'Retail 1 Counter', path: '/retail1', icon: <Store size={16} />, tone: 'sky' }
        // { id: 'retail2', name: 'Retail 2 Counter', path: '/retail2', icon: <Store size={16} />, tone: 'amber' },
        // { id: 'retail3', name: 'Retail 3 Counter', path: '/retail3', icon: <Store size={16} />, tone: 'orange' },
      ]
    },
    {
      label: 'Inventory & Sales',
      tone: 'emerald',
      items: [
        { id: 'products', name: 'Product Catalog', path: '/products', icon: <Package size={16} />, tone: 'orange' },
        { id: 'stock', name: 'Stock Inventory', path: '/stock', icon: <Boxes size={16} />, tone: 'teal' },
        { id: 'billing', name: 'Billing POS', path: '/billing', icon: <ShoppingCart size={16} />, tone: 'emerald' },
        { id: 'daily-order', permissionKeys: ['daily-order', 'billing', 'customers'], name: 'Daily Order', path: '/daily-order', icon: <ClipboardList size={16} />, tone: 'amber' }
      ]
    },
    {
      label: 'Partners & Fleet',
      tone: 'blue',
      items: [
        { id: 'customers', name: 'Customers CRM', path: '/customers', icon: <UsersIcon size={16} />, tone: 'blue' },
        { id: 'balance-sheet', permissionKey: 'customers', name: 'Balance Sheet', path: '/balance-sheet', icon: <FileSpreadsheet size={16} />, tone: 'emerald' },
        { id: 'suppliers', name: 'Suppliers / Factory', path: '/suppliers', icon: <UserSquare2 size={16} />, tone: 'violet' },
        { id: 'transport', name: 'Transport Fleet', path: '/transport', icon: <Truck size={16} />, tone: 'cyan' }
      ]
    },
    {
      label: 'Finance & People',
      tone: 'rose',
      items: [
        { id: 'expenses', name: 'Daily Expenses', path: '/expenses', icon: <Wallet size={16} />, tone: 'rose' },
        { id: 'salary', name: 'Employee Salary', path: '/salary', icon: <Banknote size={16} />, tone: 'lime' },
        // { id: 'labours', name: 'Labour Tracking', path: '/labours', icon: <UsersIcon size={16} />, tone: 'orange' },
        // { id: 'profit', name: 'Profit & Loss', path: '/profit', icon: <LineChart size={16} />, tone: 'emerald' },
        // { id: 'rent', name: 'Rent Tracking', path: '/rent', icon: <Home size={16} />, tone: 'amber' },
        // { id: 'investment', name: 'Investments', path: '/investment', icon: <TrendingUp size={16} />, tone: 'indigo' },
        { id: 'staff', name: 'Staff Ledger', path: '/staff', icon: <MoreHorizontal size={16} />, tone: 'fuchsia' },
        { id: 'accounts', name: 'Bank Accounts', path: '/accounts', icon: <Wallet size={16} />, tone: 'indigo' }
      ]
    },
    {
      label: 'Administration',
      tone: 'violet',
      items: [
        { id: 'users', name: 'Admin Control', path: '/users', icon: <ShieldAlert size={16} />, tone: 'slate' }
      ]
    }
  ], []);

  const canSeeNav = (item) => {
    if (user?.role === 'admin') {
      return item.id !== 'wholesale' && item.id !== 'retail1';
    }
    if (item.id === 'dashboard') return true;
    if (Array.isArray(item.permissionKeys)) {
      return item.permissionKeys.some((k) => user?.permissions?.includes(k));
    }
    return user?.permissions?.includes(item.permissionKey || item.id);
  };

  const visibleSections = useMemo(() => {
    return navSections
      .map(section => ({
        ...section,
        items: section.items.filter(canSeeNav)
      }))
      .filter(section => section.items.length > 0);
  }, [navSections, user]);

  const allFlatItems = useMemo(() => {
    const list = [];
    navSections.forEach(sec => {
      sec.items.forEach(item => {
        const permitted = user?.role === 'admin' || item.id === 'dashboard' || (
          Array.isArray(item.permissionKeys)
            ? item.permissionKeys.some((k) => user?.permissions?.includes(k))
            : user?.permissions?.includes(item.permissionKey || item.id)
        );
        if (permitted) list.push({ ...item, group: sec.label });
      });
    });
    return list;
  }, [navSections, user]);

  const commandItems = useMemo(() => {
    if (!cmdQuery.trim()) return allFlatItems;
    const q = cmdQuery.toLowerCase().trim();
    return allFlatItems.filter(
      item => item.name.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)
    );
  }, [allFlatItems, cmdQuery]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen(prev => !prev);
      } else if (e.key === 'Escape' && cmdOpen) {
        setCmdOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cmdOpen]);

  useEffect(() => {
    if (cmdOpen) {
      setCmdQuery('');
      setTimeout(() => cmdInputRef.current?.focus(), 40);
    }
  }, [cmdOpen]);

  const currentPageMeta = useMemo(() => {
    const found = allFlatItems.find(item => location.pathname === item.path);
    if (found) return { title: found.name, group: found.group };
    if (location.pathname === '/other-expenses') return { title: 'Misc Expenses', group: 'Finance & People' };
    return { title: 'Overview', group: 'Workspace' };
  }, [allFlatItems, location.pathname]);

  const userInitials = useMemo(() => {
    if (!user?.name) return 'HCT';
    return user.name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0].toUpperCase())
      .join('');
  }, [user?.name]);

  const canBill = user?.role === 'admin' || user?.permissions?.includes('billing');

  const handleJump = (path) => {
    setCmdOpen(false);
    navigate(path);
  };

  return (
    <>
      {/* Sleek Light-Rail Left Workspace Navigation (Stripe / Mercury Style) */}
      <aside className={`exec-rail no-print ${collapsed ? 'collapsed' : ''} ${isOpen ? 'open' : ''}`}>
        <div className="rail-header">
          <NavLink to="/dashboard" className="rail-brand" onClick={onClose}>
            <BrandLogo size={32} />
            {!collapsed && (
              <div className="rail-brand-copy">
                <span className="rb-title">Haji Cement Traders</span>
                <span className="rb-sub">Building Materials</span>
              </div>
            )}
          </NavLink>

          <button
            type="button"
            className="rail-collapse-btn"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>

          <button
            type="button"
            className="rail-mobile-close"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        {/* Grouped Enterprise Sections */}
        <nav className="rail-nav" aria-label="Main navigation">
          {visibleSections.map((section) => (
            <div key={section.label} className={`rail-section sec-${section.tone || 'amber'}`}>
              {!collapsed && (
                <div className="rail-section-label">
                  <span className="sec-dot" />
                  <span>{section.label}</span>
                </div>
              )}
              <div className="rail-section-list">
                {section.items.map((item) => (
                  <NavLink
                    key={item.id}
                    to={item.path}
                    className={({ isActive }) => `rail-item tone-${item.tone || 'amber'} ${isActive ? 'active' : ''}`}
                    onClick={onClose}
                    title={collapsed ? item.name : undefined}
                  >
                    <span className="rail-item-icon">{item.icon}</span>
                    {!collapsed && <span className="rail-item-text">{item.name}</span>}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Compact Account Footer */}
        <div className="rail-footer">
          {user && !collapsed && (
            <div className="rail-user-card">
              <div className="rail-avatar">{userInitials}</div>
              <div className="rail-user-info">
                <span className="ru-name">{user.name}</span>
                <span className="ru-role">
                  {user.role === 'admin' ? 'Administrator' : `${user.module_type} Desk`}
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            className="rail-logout-btn"
            onClick={() => {
              logout();
              onClose?.();
            }}
            title="Sign Out"
          >
            <LogOut size={15} />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Clean Sticky Top App Header (Mercury / Linear Style) */}
      <header className={`exec-topbar no-print ${collapsed ? 'rail-collapsed' : ''}`}>
        <div className="topbar-left">
          <button
            type="button"
            className="topbar-mobile-toggle"
            onClick={onOpenMobile}
            aria-label="Open menu"
          >
            <Menu size={19} />
          </button>

          <div className="topbar-breadcrumbs">
            <span className="bc-group">{currentPageMeta.group}</span>
            <ChevronRight size={14} className="bc-chevron" />
            <span className="bc-title">{currentPageMeta.title}</span>
          </div>
        </div>

        <div className="topbar-center">
          <button
            type="button"
            className="topbar-search-btn"
            onClick={() => setCmdOpen(true)}
          >
            <Search size={14} className="search-ic" />
            <span>Search modules, counters, ledgers...</span>
            <kbd>Ctrl K</kbd>
          </button>
        </div>

        <div className="topbar-right">
          <span className="topbar-live-badge">
            <span className="live-dot" />
            Online
          </span>

          {canBill && (
            <Link to="/billing" className="topbar-cta-btn">
              <Plus size={14} />
              <span>New Bill</span>
            </Link>
          )}
        </div>
      </header>

      {/* Quick Command Palette Modal (Ctrl+K) */}
      {cmdOpen && (
        <div className="cmd-palette-overlay no-print" onClick={() => setCmdOpen(false)}>
          <div className="cmd-palette" onClick={(e) => e.stopPropagation()}>
            <div className="cmd-input-row">
              <Search size={16} />
              <input
                ref={cmdInputRef}
                type="text"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Jump to module, counter, or ledger..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && commandItems.length > 0) {
                    handleJump(commandItems[0].path);
                  }
                }}
              />
              <button type="button" className="cmd-esc" onClick={() => setCmdOpen(false)}>
                ESC
              </button>
            </div>
            <div className="cmd-results">
              {commandItems.length === 0 ? (
                <div className="cmd-empty">No matching module found.</div>
              ) : (
                commandItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`cmd-item tone-${item.tone || 'amber'} ${location.pathname === item.path ? 'is-current' : ''}`}
                    onClick={() => handleJump(item.path)}
                  >
                    <div className="cmd-item-left">
                      <span className="cmd-item-icon">{item.icon}</span>
                      <span className="cmd-item-name">{item.name}</span>
                    </div>
                    <span className="cmd-item-group">{item.group}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Sidebar;
