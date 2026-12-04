// ============================================================================
// pages/Login.jsx
// ----------------------------------------------------------------------------
// Admin login page. Step 1 authenticates via POST /api/auth/login (enforcing
// 5-try brute-force lockout, email allowlist, and TOTP 2FA detection).
// If `mfaRequired` is returned, transitions cleanly to Step 2 (6-digit TOTP
// Authenticator code verification via POST /api/auth/mfa/verify-login).
// ============================================================================

import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Lock,
  Mail,
  AlertCircle,
  Leaf,
  ShieldCheck,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [mfaTicket, setMfaTicket] = useState(null);
  const [mfaCode, setMfaCode] = useState('');

  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { status, login, verifyMfaLogin } = useAuth();

  useEffect(() => {
    if (status === 'authenticated') {
      navigate('/dashboard', { replace: true });
    }
  }, [status, navigate]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const result = await login(email.trim(), password);
      if (result?.mfaRequired && result?.mfaTicket) {
        setMfaTicket(result.mfaTicket);
        setMfaCode('');
        return;
      }
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Failed to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyMfa = async (e) => {
    e.preventDefault();
    const cleaned = mfaCode.replace(/\s+/g, '');
    if (cleaned.length < 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await verifyMfaLogin(mfaTicket, cleaned);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Invalid 2FA verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleBackToLogin = () => {
    setMfaTicket(null);
    setMfaCode('');
    setError(null);
  };

  return (
    <div className="min-h-screen bg-[#f6f8f6] flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="flex justify-center">
          <div className="w-12 h-12 rounded-2xl bg-[#0a5a32] text-white flex items-center justify-center shadow-sm">
            {mfaTicket ? <ShieldCheck className="w-6 h-6" /> : <Leaf className="w-6 h-6" />}
          </div>
        </div>
        <h1 className="mt-4 text-center text-3xl font-bold text-[#112018] tracking-tight">
          Swadyum OS
        </h1>
        <p className="mt-1.5 text-center text-sm text-[#52645a]">
          {mfaTicket
            ? 'Two-Factor Authentication Required'
            : 'Sign in to access the Swadyum Admin Console'}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="bg-white py-8 px-6 shadow-sm rounded-2xl sm:px-10 border border-[#e1ebe4] sw-animate-roll">
          {error && (
            <div
              role="alert"
              className="mb-5 bg-red-50 border border-red-200 p-3.5 rounded-xl flex items-start gap-2.5"
            >
              <AlertCircle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
              <p className="text-sm text-red-700 leading-snug">{error}</p>
            </div>
          )}

          {!mfaTicket ? (
            <form className="space-y-5" onSubmit={handleLogin}>
              <div>
                <label htmlFor="admin-email" className="block text-sm font-semibold text-[#112018] mb-1.5">
                  Email address
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Mail className="h-4 w-4 text-[#52645a]" />
                  </div>
                  <input
                    id="admin-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="sw-input block w-full pl-10 pr-3 py-2.5"
                    placeholder="admin@swadyum.com"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="admin-password" className="block text-sm font-semibold text-[#112018] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-4 w-4 text-[#52645a]" />
                  </div>
                  <input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="sw-input block w-full pl-10 pr-10 py-2.5"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#52645a] hover:text-[#112018]"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} className="sw-btn-primary w-full py-2.5">
                {loading ? 'Verifying credentials…' : 'Sign in'}
              </button>
            </form>
          ) : (
            <form className="space-y-5" onSubmit={handleVerifyMfa}>
              <div className="rounded-xl bg-[#eaf3ee] border border-[#cbe0d3] p-3.5 text-xs text-[#0a5a32] flex items-start gap-2.5">
                <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Authenticator Verification</p>
                  <p className="mt-0.5 text-[#112018]/80">
                    Enter the 6-digit TOTP code (or a backup recovery code) for{' '}
                    <span className="font-semibold">{email}</span>.
                  </p>
                </div>
              </div>

              <div>
                <label htmlFor="admin-mfa-code" className="block text-sm font-semibold text-[#112018] mb-1.5">
                  6-Digit Authentication Code
                </label>
                <input
                  id="admin-mfa-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={12}
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="sw-input block w-full px-4 py-3 text-center text-lg font-bold tracking-[0.35em]"
                  placeholder="000000"
                />
              </div>

              <button type="submit" disabled={loading} className="sw-btn-primary w-full py-2.5">
                {loading ? 'Verifying 2FA…' : 'Verify & Sign in'}
              </button>

              <button
                type="button"
                onClick={handleBackToLogin}
                disabled={loading}
                className="sw-btn-secondary w-full py-2"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to login
              </button>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-[#e1ebe4] flex items-center justify-center text-[11px] text-[#52645a]">
            <span>30-Day Persistent Session · Trusted IP 2FA</span>
          </div>
        </div>
      </div>
    </div>
  );
}
