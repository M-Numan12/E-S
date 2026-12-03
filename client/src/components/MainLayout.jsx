import React, { useState } from 'react';
import Sidebar from './Sidebar';
import "../Styles/MainLayout.scss";

const MainLayout = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);

  return (
    <div className={`main-layout exec-shell ${railCollapsed ? 'rail-is-collapsed' : ''}`}>
      {/* Mobile Backdrop */}
      <div
        className={`sidebar-overlay ${sidebarOpen ? 'active' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onOpenMobile={() => setSidebarOpen(true)}
        collapsed={railCollapsed}
        onToggleCollapse={() => setRailCollapsed(prev => !prev)}
      />

      <div className="main-stage">
        <main className="content-area">
          <div className="workspace-frame">
            {children}
          </div>
        </main>

        <footer className="exec-footer no-print">
          <div className="exec-footer-inner">
            <div className="footer-left">
              <span className="footer-dot" />
              <span>Haji Cement Traders ERP</span>
              <span className="footer-sep">·</span>
              <span>Enterprise Operations Platform</span>
            </div>
            <div className="footer-right">
              <span>Asia/Karachi (PKT)</span>
              <span className="footer-sep">·</span>
              <span>Secured Session</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};

export default MainLayout;
