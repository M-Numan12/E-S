import React, { useContext } from 'react';
import { Navigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import BrandLogo from './BrandLogo';

const PrivateRoute = ({ children }) => {
  const { user, loading } = useContext(AuthContext);

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '14px',
        height: '100vh',
        background: 'linear-gradient(135deg, #111113 0%, #27272a 100%)',
        color: '#ffffff',
        fontFamily: "'Space Grotesk', sans-serif"
      }}>
        <BrandLogo size={68} />
        <h2 style={{ margin: 0, letterSpacing: '-0.02em' }}>Haji Cement Traders ERP</h2>
        <span style={{ fontSize: '0.85rem', color: '#a1a1aa' }}>Loading your workspace...</span>
      </div>
    );
  }

  return user ? children : <Navigate to="/login" replace />;
};

export default PrivateRoute;
