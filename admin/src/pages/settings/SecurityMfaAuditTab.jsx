import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import {
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  Smartphone,
  Copy,
  Download,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Plus,
  Trash2,
  Globe,
  ScrollText,
  Search,
  ChevronLeft,
  ChevronRight,
  Lock,
  ExternalLink,
  Mail,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import StatusBadge from '../../components/ui/StatusBadge';

function formatDateTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function actorBadgeTone(actorType) {
  switch (actorType) {
    case 'mcp':
      return 'info';
    case 'api_key':
      return 'warning';
    case 'system':
      return 'neutral';
    default:
      return 'brand';
  }
}

function actionBadgeTone(action = '') {
  const lower = String(action).toLowerCase();
  if (lower.includes('failed') || lower.includes('forbidden') || lower.includes('revoked') || lower.includes('deleted') || lower.includes('disabled')) {
    return 'danger';
  }
  if (lower.includes('enabled') || lower.includes('success') || lower.includes('created')) {
    return 'success';
  }
  if (lower.includes('challenged') || lower.includes('updated')) {
    return 'warning';
  }
  return 'neutral';
}

export default function SecurityMfaAuditTab() {
  // MFA state
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [mfaLoading, setMfaLoading] = useState(true);
  const [setupData, setSetupData] = useState(null); // { secret, otpauthUri, recoveryCodes }
  const [mfaCode, setMfaCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  // Store security policy state (require_mfa_for_admins + admin_email_allowlist)
  const [requireMfaForAdmins, setRequireMfaForAdmins] = useState(false);
  const [allowlist, setAllowlist] = useState([]);
  const [newEmail, setNewEmail] = useState('');
  const [policySaving, setPolicySaving] = useState(false);

  // Trusted IPs state
  const [trustedIps, setTrustedIps] = useState([]);
  const [currentIp, setCurrentIp] = useState('');
  const [ipsLoading, setIpsLoading] = useState(true);
  const [ipsError, setIpsError] = useState('');
  const [revokingIpId, setRevokingIpId] = useState(null);

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditSearch, setAuditSearch] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');

  const AUDIT_LIMIT = 20;

  const loadSessionAndPolicy = useCallback(async () => {
    setMfaLoading(true);
    try {
      const [sessionRes, storeRes] = await Promise.all([
        apiClient.get('/auth/session').catch(() => null),
        apiClient.get('/settings/store').catch(() => null),
      ]);
      if (sessionRes) {
        setMfaEnabled(Boolean(sessionRes.mfaEnabled));
      }
      const storeData = storeRes?.data || storeRes;
      if (storeData) {
        setRequireMfaForAdmins(Boolean(storeData.require_mfa_for_admins));
        setAllowlist(Array.isArray(storeData.admin_email_allowlist) ? storeData.admin_email_allowlist : []);
      }
    } finally {
      setMfaLoading(false);
    }
  }, []);

  const loadTrustedIps = useCallback(async () => {
    setIpsLoading(true);
    setIpsError('');
    try {
      const res = await apiClient.get('/settings/trusted-ips');
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res?.trustedIps) ? res.trustedIps : Array.isArray(res) ? res : [];
      setTrustedIps(list);
      setCurrentIp(res?.currentIp || res?.current_ip || '');
    } catch (err) {
      if (err?.status === 404) {
        setIpsError('Trusted IPs endpoint (/api/settings/trusted-ips) is not active on this backend instance yet.');
      } else {
        setIpsError(err?.message || 'Unable to load trusted IPs.');
      }
      setTrustedIps([]);
    } finally {
      setIpsLoading(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await apiClient.get('/settings/audit-logs', {
        params: {
          page: auditPage,
          limit: AUDIT_LIMIT,
          search: auditSearch.trim() || undefined,
          actor_type: actorFilter || undefined,
          action: actionFilter.trim() || undefined,
        },
      });
      setAuditLogs(Array.isArray(res?.data) ? res.data : []);
      setAuditTotal(res?.pagination?.total || 0);
    } catch (err) {
      toast.error(err?.message || 'Failed to load audit logs.');
      setAuditLogs([]);
    } finally {
      setAuditLoading(false);
    }
  }, [auditPage, auditSearch, actorFilter, actionFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadSessionAndPolicy();
      loadTrustedIps();
    }, 0);
    return () => clearTimeout(t);
  }, [loadSessionAndPolicy, loadTrustedIps]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadAuditLogs();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAuditLogs]);

  // MFA Handlers
  const handleStartMfaSetup = async () => {
    setMfaBusy(true);
    try {
      const res = await apiClient.post('/auth/mfa/setup', {});
      setSetupData(res);
      setMfaCode('');
      toast.success('2FA secret & recovery codes generated. Scan or enter the key in your authenticator.');
    } catch (err) {
      toast.error(err?.message || 'Failed to initialize 2FA setup.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleEnableMfa = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(mfaCode.trim())) {
      toast.error('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setMfaBusy(true);
    try {
      await apiClient.post('/auth/mfa/enable', { code: mfaCode.trim() });
      setMfaEnabled(true);
      setSetupData(null);
      setMfaCode('');
      toast.success('Two-factor authentication is now enabled!');
      loadAuditLogs();
    } catch (err) {
      toast.error(err?.message || 'Invalid 6-digit verification code.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleDisableMfa = async (e) => {
    e.preventDefault();
    if (!disableCode.trim()) {
      toast.error('Enter a current 6-digit authenticator code or recovery code to disable 2FA.');
      return;
    }
    setMfaBusy(true);
    try {
      await apiClient.post('/auth/mfa/disable', { code: disableCode.trim() });
      setMfaEnabled(false);
      setDisableCode('');
      toast.success('Two-factor authentication disabled.');
      loadAuditLogs();
    } catch (err) {
      toast.error(err?.message || 'Failed to disable 2FA.');
    } finally {
      setMfaBusy(false);
    }
  };

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied to clipboard.`);
    } catch {
      toast.error('Clipboard copy failed.');
    }
  };

  const downloadRecoveryCodes = () => {
    if (!setupData?.recoveryCodes?.length) return;
    const content = [
      'Swadyum Admin 2FA Recovery Codes',
      `Generated: ${new Date().toISOString()}`,
      'Each code can be used ONCE if you lose access to your authenticator app.',
      '',
      ...setupData.recoveryCodes,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'swadyum-admin-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Store Policy Handlers
  const saveSecurityPolicy = async (nextRequireMfa, nextAllowlist) => {
    setPolicySaving(true);
    try {
      await apiClient.put('/settings/store', {
        require_mfa_for_admins: nextRequireMfa,
        admin_email_allowlist: nextAllowlist,
      });
      setRequireMfaForAdmins(nextRequireMfa);
      setAllowlist(nextAllowlist);
      toast.success('Admin security policy updated.');
      loadAuditLogs();
    } catch (err) {
      toast.error(err?.message || 'Failed to save security policy.');
    } finally {
      setPolicySaving(false);
    }
  };

  const handleAddAllowlistEmail = async (e) => {
    e.preventDefault();
    const email = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('Enter a valid email address.');
      return;
    }
    if (allowlist.includes(email)) {
      toast.error('This email is already in the allowlist.');
      return;
    }
    const next = [...allowlist, email];
    await saveSecurityPolicy(requireMfaForAdmins, next);
    setNewEmail('');
  };

  const handleRemoveAllowlistEmail = async (email) => {
    const next = allowlist.filter((e) => e !== email);
    await saveSecurityPolicy(requireMfaForAdmins, next);
  };

  // Trusted IP Revocation
  const handleRevokeIp = async (ipRow) => {
    if (!window.confirm(`Revoke trusted status for IP ${ipRow.ip_address}? Future logins from this IP will require 2FA.`)) {
      return;
    }
    setRevokingIpId(ipRow.id);
    try {
      await apiClient.delete(`/settings/trusted-ips/${ipRow.id}`);
      setTrustedIps((prev) => prev.filter((row) => row.id !== ipRow.id));
      toast.success(`Revoked trusted IP ${ipRow.ip_address}.`);
      loadAuditLogs();
    } catch (err) {
      toast.error(err?.message || 'Failed to revoke trusted IP.');
    } finally {
      setRevokingIpId(null);
    }
  };

  const totalAuditPages = Math.max(1, Math.ceil(auditTotal / AUDIT_LIMIT));

  return (
    <div className="space-y-6">
      {/* 1. TOTP 2FA Setup + Admin Policy Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* TOTP 2FA Setup */}
        <div className="sw-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-[#e1ebe4] pb-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#112018]">Your Authenticator 2FA (TOTP)</h3>
                <p className="text-xs text-[#52645a]">
                  Protect your admin account with Google Authenticator, Authy, or 1Password.
                </p>
              </div>
            </div>
            {!mfaLoading && (
              <StatusBadge
                tone={mfaEnabled ? 'success' : 'warning'}
                label={mfaEnabled ? '2FA Active' : 'Not Enabled'}
                dot
              />
            )}
          </div>

          {mfaLoading ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#0a5a32]" />
            </div>
          ) : mfaEnabled ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Two-factor authentication is active on your account.</p>
                  <p className="text-emerald-800/80 mt-0.5">
                    Unrecognized IP addresses will require a 6-digit TOTP verification code on sign-in.
                  </p>
                </div>
              </div>

              <form onSubmit={handleDisableMfa} className="space-y-2.5 pt-2 border-t border-[#e1ebe4]">
                <label className="block text-xs font-semibold text-[#112018]">
                  Disable 2FA (requires current 6-digit code or recovery code)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={disableCode}
                    onChange={(e) => setDisableCode(e.target.value)}
                    placeholder="123456 or recovery code"
                    className="sw-input flex-1 px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="submit"
                    disabled={mfaBusy}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 disabled:opacity-50"
                  >
                    {mfaBusy ? 'Verifying...' : 'Disable 2FA'}
                  </button>
                </div>
              </form>
            </div>
          ) : setupData ? (
            <div className="space-y-4">
              {/* Scannable URI + Base32 Secret */}
              <div className="p-4 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#112018]">Step 1: Add to Authenticator App</span>
                  <a
                    href={setupData.otpauthUri}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0a5a32] hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open otpauth:// Link
                  </a>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#52645a] mb-1">
                    Base32 Secret Key (manual entry)
                  </label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#e1ebe4] text-xs font-mono text-[#112018] break-all">
                      {setupData.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(setupData.secret, 'Base32 secret')}
                      className="sw-btn-secondary text-xs py-2 px-2.5 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#52645a] mb-1">
                    Provisioning URI (otpauth://)
                  </label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-3 py-1.5 rounded-lg bg-white border border-[#e1ebe4] text-[11px] font-mono text-[#52645a] truncate">
                      {setupData.otpauthUri}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(setupData.otpauthUri, 'otpauth URI')}
                      className="sw-btn-secondary text-xs py-1.5 px-2.5 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* 8 Recovery Codes */}
              <div className="p-4 rounded-xl bg-[#fef6e7] border border-[#f2d49b] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#7a4f0c]">
                    Step 2: Save 8 One-Time Recovery Codes
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText((setupData.recoveryCodes || []).join('\n'), 'Recovery codes')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-[#f2d49b] text-[11px] font-semibold text-[#7a4f0c] hover:bg-amber-50"
                    >
                      <Copy className="w-3 h-3" />
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={downloadRecoveryCodes}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-[#f2d49b] text-[11px] font-semibold text-[#7a4f0c] hover:bg-amber-50"
                    >
                      <Download className="w-3 h-3" />
                      .TXT
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(setupData.recoveryCodes || []).map((code) => (
                    <code
                      key={code}
                      className="px-2 py-1 rounded bg-white border border-[#f2d49b] text-[11px] font-mono text-center text-[#112018]"
                    >
                      {code}
                    </code>
                  ))}
                </div>
              </div>

              {/* Verify 6-digit code */}
              <form onSubmit={handleEnableMfa} className="space-y-2">
                <label className="block text-xs font-semibold text-[#112018]">
                  Step 3: Enter 6-Digit Verification Code to Activate
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="sw-input flex-1 px-3 py-2 text-sm font-mono tracking-widest"
                  />
                  <button type="submit" disabled={mfaBusy} className="sw-btn-primary">
                    {mfaBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                    Verify &amp; Enable
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-[#52645a] leading-relaxed">
                2FA is currently disabled on your admin profile. Generate a TOTP secret and recovery codes to secure sign-ins from unrecognized IPs.
              </p>
              <button type="button" onClick={handleStartMfaSetup} disabled={mfaBusy} className="sw-btn-primary">
                {mfaBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                Setup Authenticator 2FA
              </button>
            </div>
          )}
        </div>

        {/* Admin Enforcement & Email Allowlist */}
        <div className="sw-card p-5 space-y-4">
          <div className="flex items-start gap-2.5 border-b border-[#e1ebe4] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#fef6e7] text-[#b7740c] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#112018]">Admin 2FA Policy &amp; Email Allowlist</h3>
              <p className="text-xs text-[#52645a]">
                Enforce 2FA across admin accounts and restrict panel sign-ins to approved email addresses.
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4] flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold text-[#112018]">Require 2FA for All Admins</p>
              <p className="text-[11px] text-[#52645a] mt-0.5">
                Prompts admins without TOTP configured to enroll before sensitive operations.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={requireMfaForAdmins}
              disabled={policySaving}
              onClick={() => saveSecurityPolicy(!requireMfaForAdmins, allowlist)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                requireMfaForAdmins ? 'bg-[#0a5a32]' : 'bg-[#cbd8cf]'
              } ${policySaving ? 'opacity-50' : 'cursor-pointer'}`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  requireMfaForAdmins ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#112018]">Admin Email Allowlist</label>
              <span className="text-[11px] text-[#52645a]">
                {allowlist.length === 0 ? 'Empty (any admin role allowed)' : `${allowlist.length} allowed`}
              </span>
            </div>

            <form onSubmit={handleAddAllowlistEmail} className="flex gap-2">
              <div className="relative flex-1">
                <Mail className="w-4 h-4 text-[#52645a] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="founder@swadyum.store"
                  className="sw-input w-full pl-9 pr-3 py-2 text-xs"
                />
              </div>
              <button type="submit" disabled={policySaving} className="sw-btn-secondary text-xs shrink-0">
                <Plus className="w-3.5 h-3.5 text-[#0a5a32]" />
                Add Email
              </button>
            </form>

            {allowlist.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {allowlist.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] text-xs font-medium"
                  >
                    {email}
                    <button
                      type="button"
                      disabled={policySaving}
                      onClick={() => handleRemoveAllowlistEmail(email)}
                      aria-label={`Remove ${email}`}
                      className="text-[#0a5a32] hover:text-red-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Trusted IPs Manager (30-Day Persistent Login + Trusted IP 2FA Bypass) */}
      <div className="sw-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#e1ebe4] pb-3">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[#112018]">Trusted IPs Manager</h3>
                {currentIp && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] text-[11px] font-mono font-semibold">
                    Current IP: {currentIp}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#52645a] mt-0.5">
                <strong>30-Day Persistent Login + Trusted IP 2FA Bypass:</strong> Once an admin verifies 2FA on an IP, repeat OTP/2FA is never asked from that Trusted IP; unrecognized IPs still require 2FA.
              </p>
            </div>
          </div>
          <button type="button" onClick={loadTrustedIps} className="sw-btn-secondary text-xs shrink-0">
            <RefreshCw className={`w-3.5 h-3.5 text-[#0a5a32] ${ipsLoading ? 'animate-spin' : ''}`} />
            Refresh IPs
          </button>
        </div>

        {ipsError ? (
          <div className="p-3.5 rounded-xl bg-[#fef6e7] border border-[#f2d49b] text-xs text-[#7a4f0c] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{ipsError}</span>
          </div>
        ) : ipsLoading ? (
          <div className="py-6 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-[#0a5a32]" />
          </div>
        ) : trustedIps.length === 0 ? (
          <p className="text-xs text-[#52645a] py-3">
            No trusted IP addresses recorded yet. Signing in with 2FA from a new network automatically registers that IP here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f6f8f6] border-b border-[#e1ebe4] text-[11px] font-semibold uppercase tracking-wider text-[#52645a]">
                  <th className="py-2.5 px-3">IP Address</th>
                  <th className="py-2.5 px-3">Admin / Label</th>
                  <th className="py-2.5 px-3">Verified At</th>
                  <th className="py-2.5 px-3">Last Seen</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1ebe4] text-xs">
                {trustedIps.map((row) => {
                  const isCurrent = Boolean(
                    row.is_current || row.isCurrent || (currentIp && row.ip_address === currentIp)
                  );
                  return (
                    <tr key={row.id} className="hover:bg-[#f6f8f6]/60">
                      <td className="py-3 px-3 font-mono font-semibold text-[#112018]">
                        <div className="flex items-center gap-2">
                          <span>{row.ip_address}</span>
                          {isCurrent && <StatusBadge tone="success" label="currentIp" dot />}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[#52645a]">
                        <div>{row.label || row.user_email || row.email || 'Verified Session'}</div>
                        {row.user_agent && (
                          <div className="text-[11px] text-[#6c7f74] truncate max-w-xs">{row.user_agent}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[#52645a]">
                        {formatDateTime(row.verified_at || row.created_at)}
                      </td>
                      <td className="py-3 px-3 text-[#52645a]">
                        {formatDateTime(row.last_used_at || row.updated_at || row.created_at)}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          disabled={revokingIpId === row.id}
                          onClick={() => handleRevokeIp(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 text-xs font-semibold disabled:opacity-50"
                        >
                          {revokingIpId === row.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          Revoke
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. Filterable Admin Audit Logs */}
      <div className="sw-card overflow-hidden">
        <div className="p-5 border-b border-[#e1ebe4] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center shrink-0">
              <ScrollText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#112018]">Admin &amp; MCP Audit Logs</h3>
              <p className="text-xs text-[#52645a]">
                Immutable security trail of admin logins, MFA changes, vault edits, API key usage, and MCP tool calls.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#52645a] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => {
                  setAuditSearch(e.target.value);
                  setAuditPage(1);
                }}
                placeholder="Search email or resource..."
                className="sw-input pl-8 pr-3 py-1.5 text-xs w-48"
              />
            </div>
            <select
              value={actorFilter}
              onChange={(e) => {
                setActorFilter(e.target.value);
                setAuditPage(1);
              }}
              className="sw-input px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="">All Actors</option>
              <option value="admin">Admin</option>
              <option value="mcp">MCP</option>
              <option value="api_key">API Key</option>
              <option value="system">System</option>
            </select>
            <input
              type="text"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setAuditPage(1);
              }}
              placeholder="Filter action (e.g. mfa)"
              className="sw-input px-2.5 py-1.5 text-xs w-40"
            />
            <button type="button" onClick={loadAuditLogs} className="sw-btn-secondary text-xs py-1.5 px-2.5">
              <RefreshCw className={`w-3.5 h-3.5 text-[#0a5a32] ${auditLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#f6f8f6] border-b border-[#e1ebe4] text-[11px] font-semibold uppercase tracking-wider text-[#52645a]">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Resource</th>
                <th className="py-3 px-4">IP Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1ebe4] text-xs">
              {auditLoading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#52645a]">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1 text-[#0a5a32]" />
                    Loading audit trail...
                  </td>
                </tr>
              ) : auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#52645a]">
                    No audit log entries match the current filters.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#f6f8f6]/70">
                    <td className="py-3 px-4 whitespace-nowrap text-[#52645a]">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge tone={actionBadgeTone(log.action)} label={log.action} />
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={actorBadgeTone(log.actor_type)} label={log.actor_type || 'admin'} />
                        <span className="font-medium text-[#112018] truncate max-w-[200px]">
                          {log.actor_email || '—'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#52645a]">
                      {log.resource_type || '—'}
                      {log.resource_id ? `:${String(log.resource_id).slice(0, 18)}` : ''}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#52645a]">
                      {log.ip_address || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 bg-[#f6f8f6] border-t border-[#e1ebe4] flex items-center justify-between text-xs text-[#52645a]">
          <span>
            Showing page <strong className="text-[#112018]">{auditPage}</strong> of{' '}
            <strong className="text-[#112018]">{totalAuditPages}</strong> ({auditTotal} events)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={auditPage <= 1 || auditLoading}
              onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
              className="sw-btn-secondary py-1 px-2 text-xs disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={auditPage >= totalAuditPages || auditLoading}
              onClick={() => setAuditPage((p) => Math.min(totalAuditPages, p + 1))}
              className="sw-btn-secondary py-1 px-2 text-xs disabled:opacity-40"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
