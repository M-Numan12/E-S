import React, { useContext } from 'react';
import { Navigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';

const PrivateRoute = ({ children }) => {
  const { user, loading } = useContext(AuthContext);

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '12px',
        height: '100vh',
        background: 'linear-gradient(135deg, #0a1f18 0%, #14362a 100%)',
        color: '#faf7f2',
        fontFamily: "'Space Grotesk', sans-serif"
      }}>
        <div style={{
          width: '44px',
          height: '44px',
          borderRadius: '10px',
          border: '3px solid rgba(234, 88, 12, 0.25)',
          borderTopColor: '#ea580c',
          animation: 'spin 0.9s linear infinite'
        }} />
        <h2 style={{ margin: 0, letterSpacing: '-0.02em' }}>Haji Tariq Cement ERP</h2>
        <span style={{ fontSize: '0.85rem', color: '#9ab3a7' }}>Loading your workspace...</span>
      </div>
    );
  }

  return user ? children : <Navigate to="/login" replace />;
};

export default PrivateRoute;
