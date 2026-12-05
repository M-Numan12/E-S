import React, { useState, useEffect, useContext } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import api from '../../services/api';
import { getDeviceId } from '../../services/deviceIdentity';
import { Eye, EyeOff, ShieldCheck, Layers, Receipt, ArrowRight } from 'lucide-react';
import BrandLogo from '../../components/BrandLogo';
import '../../Styles/LoginPage.scss';

const LoginPage = () => {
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
        console.log("Geolocation permission prompt timed out. Continuing login...");
        resolve(null);
      }, 2000);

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
        { enableHighAccuracy: true, timeout: 5000 }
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
      await login(email, password, rememberMe, false, coords);
      navigate('/dashboard');
    } catch (err) {
      if (err.response?.status === 403 && err.response?.data?.isPendingApproval) {
        setIsPendingApproval(true);
        setPollEmail(err.response.data.email);
        setError('');
      } else {
        setError(err.response?.data?.msg || err.message || 'Login failed. Please check credentials.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-container split-exec">
      {/* Left Architectural Showcase */}
      <div className="auth-showcase">
        <div className="showcase-top">
          <BrandLogo size={42} />
          <div className="showcase-brand-copy">
            <span className="sb-name">Haji Cement Traders</span>
            <span className="sb-tag">Building Materials</span>
          </div>
        </div>

        <div className="showcase-body">
          <span className="showcase-kicker">Operations Platform</span>
          <h1>Precision control for cement &amp; building material trade.</h1>
          <p>
            Unified counter invoicing, live warehouse inventory, supplier accounts, and financial ledgers built for daily high-volume operations.
          </p>

          <div className="showcase-specs">
            <div className="spec-row">
              <div className="spec-icon"><Receipt size={16} /></div>
              <div>
                <strong>Instant Thermal POS</strong>
                <span>Wholesale &amp; Retail counter billing with live ledger sync</span>
              </div>
            </div>
            <div className="spec-row">
              <div className="spec-icon"><Layers size={16} /></div>
              <div>
                <strong>Multi-Counter Stock Control</strong>
                <span>Automated stock deductions, returns, and factory dispatches</span>
              </div>
            </div>
            <div className="spec-row">
              <div className="spec-icon"><ShieldCheck size={16} /></div>
              <div>
                <strong>Device-Verified Access</strong>
                <span>Hardware session tracking with administrator approval</span>
              </div>
            </div>
          </div>
        </div>

        <div className="showcase-foot">
          <span>© {new Date().getFullYear()} Haji Cement Traders</span>
          <span>Secure Workspace</span>
        </div>
      </div>

      {/* Right Clean Form Workspace */}
      <div className="auth-form-stage">
        <div className="login-box">
          <div className="mobile-brand-bar">
            <BrandLogo size={36} />
            <span>Haji Cement Traders</span>
          </div>

          <div className="login-header">
            <span className="portal-chip">Staff &amp; Counter Portal</span>
            <h2>Sign in to workspace</h2>
            <p>Enter your assigned operator credentials to continue.</p>
          </div>

          {error && (
            <div className="error-message">
              {error}
              {error.includes('admin portal') && (
                <div style={{ marginTop: '8px' }}>
                  <Link to="/portal-admin" style={{ color: '#b45309', fontWeight: 700, textDecoration: 'underline' }}>
                    Go to Admin Portal Login →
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
                Your device details have been submitted. Once the administrator approves this device, sign in again with your password.
              </p>
              <button
                onClick={() => {
                  setIsPendingApproval(false);
                  setPollEmail('');
                  setError('');
                }}
                className="login-btn secondary-back"
              >
                Back to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="login-form">
              <div className="form-group">
                <label>Name or Email</label>
                <input
                  type="text"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your name or email"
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
                    placeholder="Enter your password"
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
                  Remember this browser
                </label>
                <Link to="/forgot" className="forgot-link">Forgot password?</Link>
              </div>

              <button type="submit" className="login-btn" disabled={submitting}>
                <span>{submitting ? 'Signing In...' : 'Sign In'}</span>
                {!submitting && <ArrowRight size={16} />}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
