import React, { useState, useEffect, useContext } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import api from '../../services/api';
import { getDeviceId } from '../../services/deviceIdentity';
import { Eye, EyeOff, ShieldAlert, Lock, Activity, ArrowRight } from 'lucide-react';
import BrandLogo from '../../components/BrandLogo';
import '../../Styles/LoginPage.scss';

const AdminLoginPage = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [isPendingApproval, setIsPendingApproval] = useState(false);
  const [pollEmail, setPollEmail] = useState('');

  const { login } = useContext(AuthContext);
  const navigate = useNavigate();

  useEffect(() => {
    let intervalId;
    if (isPendingApproval && pollEmail) {
      intervalId = setInterval(async () => {
        try {
          const res = await api.get(`/auth/check-device-status?email=${encodeURIComponent(pollEmail)}&deviceId=${encodeURIComponent(getDeviceId())}`);
          if (res.data && res.data.approved) {
            clearInterval(intervalId);
            setIsPendingApproval(false);
            setError('Device approved. Please log in again with your password.');
          }
        } catch (err) {
          console.error("Polling device status failed", err);
        }
      }, 3000);
    }
    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [isPendingApproval, pollEmail]);

  const getCoordinates = () => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        return resolve(null);
      }

      const timer = setTimeout(() => {
        resolve(null);
      }, 1500);

      navigator.geolocation.getCurrentPosition(
        (position) => {
          clearTimeout(timer);
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude
          });
        },
        () => {
          clearTimeout(timer);
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: 2500 }
      );
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    const coords = await getCoordinates();
    try {
      await login(email, password, rememberMe, true, coords);
      navigate('/dashboard');
    } catch (err) {
      if (err.response?.status === 403 && err.response?.data?.isPendingApproval) {
        setIsPendingApproval(true);
        setPollEmail(err.response.data.email);
        setError('');
      } else {
        setError(err.response?.data?.msg || err.message || 'Login failed. Please check admin credentials.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-container split-exec admin-theme">
      {/* Left Executive Admin Showcase */}
      <div className="auth-showcase admin-showcase">
        <div className="showcase-top">
          <BrandLogo size={42} variant="admin" />
          <div className="showcase-brand-copy">
            <span className="sb-name">Haji Cement Traders</span>
            <span className="sb-tag">Executive Control</span>
          </div>
        </div>

        <div className="showcase-body">
          <span className="showcase-kicker admin-kicker">Restricted Console</span>
          <h1>Master administrative oversight &amp; security governance.</h1>
          <p>
            Authorize counter devices, audit cash &amp; bank accounts, oversee payroll, and control enterprise permissions across all active branches.
          </p>

          <div className="showcase-specs">
            <div className="spec-row">
              <div className="spec-icon"><ShieldAlert size={16} /></div>
              <div>
                <strong>Role &amp; Device Authorization</strong>
                <span>Approve or revoke operator hardware sessions in real time</span>
              </div>
            </div>
            <div className="spec-row">
              <div className="spec-icon"><Activity size={16} /></div>
              <div>
                <strong>Centralized Ledger Visibility</strong>
                <span>Cross-counter stock, daily expenses, and vendor balances</span>
              </div>
            </div>
            <div className="spec-row">
              <div className="spec-icon"><Lock size={16} /></div>
              <div>
                <strong>Encrypted Audit Trail</strong>
                <span>Protected administrative access with instant email alerts</span>
              </div>
            </div>
          </div>
        </div>

        <div className="showcase-foot">
          <span>© {new Date().getFullYear()} Haji Cement Traders</span>
          <span>Admin Authentication</span>
        </div>
      </div>

      {/* Right Clean Admin Form Workspace */}
      <div className="auth-form-stage">
        <div className="login-box">
          <div className="mobile-brand-bar">
            <BrandLogo size={36} variant="admin" />
            <span>Haji Cement Traders · Admin</span>
          </div>

          <div className="login-header">
            <span className="portal-chip admin-chip">Executive Admin Portal</span>
            <h2>Administrator sign in</h2>
            <p>Authenticate with master administrator credentials.</p>
          </div>

          {error && (
            <div className="error-message">
              {error}
              {(error.includes('admin portal') || error.includes('Regular users')) && (
                <div style={{ marginTop: '8px' }}>
                  <Link to="/login" style={{ color: '#b45309', fontWeight: 700, textDecoration: 'underline' }}>
                    Go to Staff / Counter Login →
                  </Link>
                </div>
              )}
            </div>
          )}

          {isPendingApproval ? (
            <div className="pending-approval-box" style={{ textAlign: 'center', padding: '12px 0' }}>
              <div className="spinner-container">
                <div className="premium-spinner" />
              </div>
              <h3 style={{ marginBottom: '10px', color: '#111827' }}>Waiting for Admin Approval</h3>
              <p style={{ fontSize: '0.86rem', color: '#6b7280', marginBottom: '22px', lineHeight: '1.6' }}>
                Your device details have been submitted. Once approved, sign in again with your password.
              </p>
              <button
                onClick={() => {
                  setIsPendingApproval(false);
                  setPollEmail('');
                  setError('');
                }}
                className="login-btn secondary-back"
              >
                Go Back
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="login-form">
              <div className="form-group">
                <label>Admin Name or Email</label>
                <input
                  type="text"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter admin name or email"
                  required
                />
              </div>

              <div className="form-group">
                <label>Password</label>
                <div className="password-input-wrapper">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter administrator password"
                    required
                  />
                  <button
                    type="button"
                    className="toggle-password-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    tabIndex="-1"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div className="form-options">
                <label className="remember-me">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  Keep session active
                </label>
                <Link to="/forgot" className="forgot-link">Forgot password?</Link>
              </div>

              <button type="submit" className="login-btn admin-btn" disabled={submitting}>
                <span>{submitting ? 'Signing In...' : 'Access Command Center'}</span>
                {!submitting && <ArrowRight size={16} />}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminLoginPage;
