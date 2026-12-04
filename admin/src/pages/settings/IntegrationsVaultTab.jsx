import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import {
  MessageSquare,
  Mail,
  Truck,
  CreditCard,
  ShieldCheck,
  Lock,
  Loader2,
  RefreshCw,
  Zap,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import StatusBadge from '../../components/ui/StatusBadge';

function SecretInput({ label, value, onChange, placeholder, savedLastFour, helper }) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label className="text-xs font-semibold text-[#112018]">{label}</label>
        {savedLastFour && !value && (
          <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
            <Lock className="w-3 h-3" />
            Saved (••••{savedLastFour})
          </span>
        )}
      </div>
      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={savedLastFour ? `••••${savedLastFour} (enter new value to rotate)` : placeholder}
          autoComplete="new-password"
          className="sw-input w-full pl-3 pr-10 py-2 font-mono text-xs"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#52645a] hover:text-[#112018] rounded"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {helper && <p className="text-[11px] text-[#52645a] mt-1">{helper}</p>}
    </div>
  );
}

function ConnectionBadge({ record }) {
  if (!record || !record.configured) {
    return <StatusBadge tone="neutral" label="Not Configured" dot />;
  }
  if (record.test_status === 'ok' || record.test_status === 'connected') {
    return <StatusBadge tone="success" label="Verified Live" dot />;
  }
  if (record.test_status === 'failed' || record.test_status === 'error') {
    return <StatusBadge tone="danger" label="Test Failed" dot />;
  }
  return <StatusBadge tone="warning" label="Saved (Untested)" dot />;
}

export default function IntegrationsVaultTab() {
  const [loading, setLoading] = useState(true);
  const [vaultError, setVaultError] = useState('');
  const [records, setRecords] = useState({});
  const [savingKey, setSavingKey] = useState('');
  const [testingKey, setTestingKey] = useState('');

  // WhatsApp Cloud API form
  const [waForm, setWaForm] = useState({
    phone_number_id: '',
    waba_id: '',
    access_token: '',
    app_secret: '',
  });

  // Email Provider form
  const [emailProvider, setEmailProvider] = useState('email_brevo');
  const [emailForm, setEmailForm] = useState({
    from_name: 'Swadyum',
    from_email: 'orders@swadyum.store',
    reply_to: 'support@swadyum.store',
    api_key: '',
    smtp_host: '',
    smtp_port: '587',
    smtp_user: '',
    smtp_pass: '',
    smtp_secure: false,
  });

  // Velocity form
  const [velocityForm, setVelocityForm] = useState({
    username: '',
    password: '',
    base_url: 'https://shazam.velocity.in/custom/api/v1',
  });

  // Razorpay form
  const [razorpayForm, setRazorpayForm] = useState({
    key_id: '',
    key_secret: '',
    webhook_secret: '',
  });

  const loadVault = useCallback(async () => {
    setLoading(true);
    setVaultError('');
    try {
      const res = await apiClient.get('/settings/vault');
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      const map = {};
      for (const item of list) {
        map[item.provider] = {
          ...item,
          configured: Boolean(item.key_last_four || item.has_secrets || Object.keys(item.config_json || {}).length),
        };
      }
      setRecords(map);

      // Hydrate non-secret config fields only (secrets are NEVER returned by backend)
      if (map.whatsapp?.config_json) {
        setWaForm((prev) => ({
          ...prev,
          phone_number_id: map.whatsapp.config_json.phone_number_id || '',
          waba_id: map.whatsapp.config_json.waba_id || '',
          access_token: '',
          app_secret: '',
        }));
      }

      const activeEmail =
        ['email_brevo', 'email_resend', 'email_smtp'].find((p) => map[p]?.is_active) ||
        ['email_brevo', 'email_resend', 'email_smtp'].find((p) => map[p]?.configured) ||
        'email_brevo';
      setEmailProvider(activeEmail);
      const emailCfg = map[activeEmail]?.config_json || {};
      setEmailForm((prev) => ({
        ...prev,
        from_name: emailCfg.from_name || 'Swadyum',
        from_email: emailCfg.from_email || 'orders@swadyum.store',
        reply_to: emailCfg.reply_to || 'support@swadyum.store',
        smtp_host: emailCfg.smtp_host || '',
        smtp_port: String(emailCfg.smtp_port || '587'),
        smtp_user: emailCfg.smtp_user || '',
        smtp_secure: Boolean(emailCfg.smtp_secure),
        api_key: '',
        smtp_pass: '',
      }));

      if (map.velocity?.config_json) {
        setVelocityForm((prev) => ({
          ...prev,
          username: map.velocity.config_json.username || '',
          base_url: map.velocity.config_json.base_url || prev.base_url,
          password: '',
        }));
      }

      if (map.razorpay?.config_json) {
        setRazorpayForm((prev) => ({
          ...prev,
          key_id: map.razorpay.config_json.key_id || '',
          key_secret: '',
          webhook_secret: '',
        }));
      }
    } catch (err) {
      setVaultError(
        err?.status === 404
          ? 'Encrypted vault endpoint (/api/settings/vault) is not mounted on the backend yet.'
          : err?.message || 'Unable to load integration vault status.'
      );
      // Fallback status check for legacy Velocity endpoint
      try {
        const velStatus = await apiClient.get('/admin/shipping/credentials/status');
        if (velStatus?.data && velStatus.data.status !== 'not_configured') {
          setRecords((prev) => ({
            ...prev,
            velocity: {
              provider: 'velocity',
              configured: true,
              key_last_four: velStatus.data.key_last_four,
              test_status: velStatus.data.test_status,
              last_tested_at: velStatus.data.last_tested_at,
            },
          }));
        }
      } catch {
        // ignore
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadVault();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadVault]);

  const handleEmailProviderSwitch = (nextProvider) => {
    setEmailProvider(nextProvider);
    const cfg = records[nextProvider]?.config_json || {};
    setEmailForm((prev) => ({
      ...prev,
      from_name: cfg.from_name || prev.from_name || 'Swadyum',
      from_email: cfg.from_email || prev.from_email || 'orders@swadyum.store',
      reply_to: cfg.reply_to || prev.reply_to || 'support@swadyum.store',
      smtp_host: cfg.smtp_host || '',
      smtp_port: String(cfg.smtp_port || '587'),
      smtp_user: cfg.smtp_user || '',
      smtp_secure: Boolean(cfg.smtp_secure),
      api_key: '',
      smtp_pass: '',
    }));
  };

  const saveProvider = async (provider, configJson, secretsObj) => {
    setSavingKey(provider);
    try {
      // Strip empty secret strings so partial updates don't overwrite stored secrets with blanks
      const cleanSecrets = {};
      Object.entries(secretsObj || {}).forEach(([k, v]) => {
        if (typeof v === 'string' && v.trim()) {
          cleanSecrets[k] = v.trim();
        }
      });

      const res = await apiClient.put(`/settings/vault/${provider}`, {
        is_active: true,
        config_json: configJson,
        secrets: cleanSecrets,
      });
      const updated = res?.data || res;
      setRecords((prev) => ({
        ...prev,
        [provider]: {
          ...updated,
          provider,
          configured: true,
        },
      }));

      // Clear secret inputs after save — never retain raw secrets in React state
      if (provider === 'whatsapp') {
        setWaForm((p) => ({ ...p, access_token: '', app_secret: '' }));
      } else if (provider.startsWith('email_')) {
        setEmailForm((p) => ({ ...p, api_key: '', smtp_pass: '' }));
      } else if (provider === 'velocity') {
        setVelocityForm((p) => ({ ...p, password: '' }));
      } else if (provider === 'razorpay') {
        setRazorpayForm((p) => ({ ...p, key_secret: '', webhook_secret: '' }));
      }

      toast.success(`Encrypted ${provider.replace('_', ' ')} credentials saved.`);
    } catch (err) {
      if (provider === 'velocity' && err?.status === 404 && secretsObj?.password) {
        try {
          await apiClient.post('/admin/shipping/credentials', {
            username: configJson.username,
            password: secretsObj.password,
          });
          setVelocityForm((p) => ({ ...p, password: '' }));
          toast.success('Velocity credentials saved via shipping controller.');
          loadVault();
          return;
        } catch (velErr) {
          toast.error(velErr?.message || 'Failed to save Velocity credentials');
          return;
        }
      }
      toast.error(err?.message || `Failed to save ${provider} credentials`);
    } finally {
      setSavingKey('');
    }
  };

  const testProvider = async (provider) => {
    setTestingKey(provider);
    try {
      let res;
      try {
        res = await apiClient.post(`/settings/vault/${provider}/test`, {});
      } catch (err) {
        if (provider === 'velocity' && err?.status === 404) {
          res = await apiClient.post('/admin/shipping/test-connection', {});
        } else {
          throw err;
        }
      }

      const ok = res?.ok !== false && res?.success !== false && res?.status !== 'failed';
      setRecords((prev) => ({
        ...prev,
        [provider]: {
          ...(prev[provider] || { provider, configured: true }),
          test_status: ok ? 'ok' : 'failed',
          last_tested_at: new Date().toISOString(),
        },
      }));
      if (ok) {
        toast.success(res?.message || `${provider.replace('_', ' ')} connection verified!`);
      } else {
        toast.error(res?.message || `${provider} connection test failed.`);
      }
    } catch (err) {
      setRecords((prev) => ({
        ...prev,
        [provider]: {
          ...(prev[provider] || { provider }),
          test_status: 'failed',
          last_tested_at: new Date().toISOString(),
        },
      }));
      toast.error(err?.message || `Connection test failed for ${provider}`);
    } finally {
      setTestingKey('');
    }
  };

  if (loading) {
    return (
      <div className="sw-card p-12 flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#0a5a32]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Security Intro Banner */}
      <div className="sw-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#112018]">AES-256 Encrypted API Vault</h2>
            <p className="text-xs text-[#52645a] mt-0.5">
              Secrets are encrypted server-side before storage and masked (<code className="font-mono">••••1234</code>). They are never sent back to the browser.
            </p>
          </div>
        </div>
        <button type="button" onClick={loadVault} className="sw-btn-secondary shrink-0">
          <RefreshCw className="w-4 h-4 text-[#0a5a32]" />
          Refresh Status
        </button>
      </div>

      {vaultError && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <p className="font-semibold">Backend Vault Notice</p>
            <p className="mt-0.5">{vaultError}</p>
          </div>
        </div>
      )}

      {/* 1. WhatsApp Cloud API */}
      <div className="sw-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e1ebe4] pb-3.5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#112018]">Meta WhatsApp Cloud API</h3>
              <p className="text-xs text-[#52645a]">Powers inbox messaging, order alerts, and approved template broadcasts.</p>
            </div>
          </div>
          <ConnectionBadge record={records.whatsapp} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Phone Number ID</label>
            <input
              type="text"
              value={waForm.phone_number_id}
              onChange={(e) => setWaForm((p) => ({ ...p, phone_number_id: e.target.value }))}
              placeholder="e.g. 109283746512345"
              className="sw-input w-full px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">WABA Business Account ID</label>
            <input
              type="text"
              value={waForm.waba_id}
              onChange={(e) => setWaForm((p) => ({ ...p, waba_id: e.target.value }))}
              placeholder="e.g. 209384756102938"
              className="sw-input w-full px-3 py-2 font-mono text-xs"
            />
          </div>
          <SecretInput
            label="System User Access Token"
            value={waForm.access_token}
            onChange={(val) => setWaForm((p) => ({ ...p, access_token: val }))}
            placeholder="EAAG..."
            savedLastFour={records.whatsapp?.key_last_four}
            helper="Permanent Meta System User token with whatsapp_business_messaging permission."
          />
          <SecretInput
            label="Meta App Secret"
            value={waForm.app_secret}
            onChange={(val) => setWaForm((p) => ({ ...p, app_secret: val }))}
            placeholder="32-char hex app secret"
            savedLastFour={records.whatsapp?.config_json?.has_app_secret ? '••••' : null}
            helper="Used to verify X-Hub-Signature-256 on incoming webhooks."
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e1ebe4]">
          <span className="text-[11px] text-[#52645a]">
            {records.whatsapp?.last_tested_at
              ? `Last tested ${new Date(records.whatsapp.last_tested_at).toLocaleString('en-IN')}`
              : 'Never tested'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => testProvider('whatsapp')}
              disabled={testingKey === 'whatsapp'}
              className="sw-btn-secondary"
            >
              {testingKey === 'whatsapp' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 text-[#e8a83a]" />}
              Test Live Connection
            </button>
            <button
              type="button"
              onClick={() =>
                saveProvider(
                  'whatsapp',
                  {
                    phone_number_id: waForm.phone_number_id.trim(),
                    waba_id: waForm.waba_id.trim(),
                  },
                  {
                    access_token: waForm.access_token,
                    app_secret: waForm.app_secret,
                  }
                )
              }
              disabled={savingKey === 'whatsapp'}
              className="sw-btn-primary"
            >
              {savingKey === 'whatsapp' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              Save Encrypted
            </button>
          </div>
        </div>
      </div>

      {/* 2. Email Provider (Brevo / Resend / Custom SMTP) */}
      <div className="sw-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e1ebe4] pb-3.5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#112018]">Transactional Email Provider</h3>
              <p className="text-xs text-[#52645a]">Used for order confirmations, GST invoices, and workflow email steps.</p>
            </div>
          </div>
          <ConnectionBadge record={records[emailProvider]} />
        </div>

        {/* Provider Selector Pills */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'email_brevo', label: 'Brevo (Sendinblue)' },
            { id: 'email_resend', label: 'Resend' },
            { id: 'email_smtp', label: 'Custom SMTP' },
          ].map((opt) => {
            const active = emailProvider === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleEmailProviderSwitch(opt.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-all inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#0a5a32] text-white border-[#0a5a32] shadow-sm'
                    : 'bg-[#f6f8f6] text-[#52645a] border-[#e1ebe4] hover:text-[#112018]'
                }`}
              >
                {active && <CheckCircle2 className="w-3.5 h-3.5" />}
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Sender Name</label>
            <input
              type="text"
              value={emailForm.from_name}
              onChange={(e) => setEmailForm((p) => ({ ...p, from_name: e.target.value }))}
              placeholder="Swadyum"
              className="sw-input w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">From Email</label>
            <input
              type="email"
              value={emailForm.from_email}
              onChange={(e) => setEmailForm((p) => ({ ...p, from_email: e.target.value }))}
              placeholder="orders@swadyum.store"
              className="sw-input w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Reply-To Email</label>
            <input
              type="email"
              value={emailForm.reply_to}
              onChange={(e) => setEmailForm((p) => ({ ...p, reply_to: e.target.value }))}
              placeholder="support@swadyum.store"
              className="sw-input w-full px-3 py-2"
            />
          </div>
        </div>

        {emailProvider === 'email_smtp' ? (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#112018] mb-1.5">SMTP Host</label>
              <input
                type="text"
                value={emailForm.smtp_host}
                onChange={(e) => setEmailForm((p) => ({ ...p, smtp_host: e.target.value }))}
                placeholder="smtp.hostinger.com"
                className="sw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#112018] mb-1.5">SMTP Port</label>
              <input
                type="number"
                value={emailForm.smtp_port}
                onChange={(e) => setEmailForm((p) => ({ ...p, smtp_port: e.target.value }))}
                placeholder="587"
                className="sw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#112018]">
                <input
                  type="checkbox"
                  checked={emailForm.smtp_secure}
                  onChange={(e) => setEmailForm((p) => ({ ...p, smtp_secure: e.target.checked }))}
                  className="h-4 w-4 rounded border-[#c8d8cd] accent-[#0a5a32]"
                />
                Use TLS / SSL (465)
              </label>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#112018] mb-1.5">SMTP Username</label>
              <input
                type="text"
                value={emailForm.smtp_user}
                onChange={(e) => setEmailForm((p) => ({ ...p, smtp_user: e.target.value }))}
                placeholder="orders@swadyum.store"
                className="sw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="md:col-span-2">
              <SecretInput
                label="SMTP Password"
                value={emailForm.smtp_pass}
                onChange={(val) => setEmailForm((p) => ({ ...p, smtp_pass: val }))}
                placeholder="SMTP app password"
                savedLastFour={records.email_smtp?.key_last_four}
              />
            </div>
          </div>
        ) : (
          <SecretInput
            label={emailProvider === 'email_brevo' ? 'Brevo API Key (xkeysib-...)' : 'Resend API Key (re_...)'}
            value={emailForm.api_key}
            onChange={(val) => setEmailForm((p) => ({ ...p, api_key: val }))}
            placeholder={emailProvider === 'email_brevo' ? 'xkeysib-...' : 're_...'}
            savedLastFour={records[emailProvider]?.key_last_four}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e1ebe4]">
          <span className="text-[11px] text-[#52645a]">
            {records[emailProvider]?.last_tested_at
              ? `Last tested ${new Date(records[emailProvider].last_tested_at).toLocaleString('en-IN')}`
              : 'Never tested'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => testProvider(emailProvider)}
              disabled={testingKey === emailProvider}
              className="sw-btn-secondary"
            >
              {testingKey === emailProvider ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 text-[#e8a83a]" />}
              Test Live Connection
            </button>
            <button
              type="button"
              onClick={() =>
                saveProvider(
                  emailProvider,
                  {
                    from_name: emailForm.from_name.trim(),
                    from_email: emailForm.from_email.trim(),
                    reply_to: emailForm.reply_to.trim(),
                    ...(emailProvider === 'email_smtp'
                      ? {
                          smtp_host: emailForm.smtp_host.trim(),
                          smtp_port: Number(emailForm.smtp_port) || 587,
                          smtp_user: emailForm.smtp_user.trim(),
                          smtp_secure: Boolean(emailForm.smtp_secure),
                        }
                      : {}),
                  },
                  emailProvider === 'email_smtp'
                    ? { smtp_pass: emailForm.smtp_pass }
                    : { api_key: emailForm.api_key }
                )
              }
              disabled={savingKey === emailProvider}
              className="sw-btn-primary"
            >
              {savingKey === emailProvider ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              Save Encrypted
            </button>
          </div>
        </div>
      </div>

      {/* 3. Velocity Shipping */}
      <div className="sw-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e1ebe4] pb-3.5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#112018]">Shiprocket / Velocity Shipping</h3>
              <p className="text-xs text-[#52645a]">1-click forward AWB generation, reverse pickups, and tracking webhooks.</p>
            </div>
          </div>
          <ConnectionBadge record={records.velocity} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">API Username / Email</label>
            <input
              type="text"
              value={velocityForm.username}
              onChange={(e) => setVelocityForm((p) => ({ ...p, username: e.target.value }))}
              placeholder="ops@swadyum.store"
              className="sw-input w-full px-3 py-2"
            />
          </div>
          <SecretInput
            label="API Password / Token"
            value={velocityForm.password}
            onChange={(val) => setVelocityForm((p) => ({ ...p, password: val }))}
            placeholder="Velocity password"
            savedLastFour={records.velocity?.key_last_four}
          />
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Base API URL</label>
            <input
              type="url"
              value={velocityForm.base_url}
              onChange={(e) => setVelocityForm((p) => ({ ...p, base_url: e.target.value }))}
              className="sw-input w-full px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e1ebe4]">
          <span className="text-[11px] text-[#52645a]">
            {records.velocity?.last_tested_at
              ? `Last tested ${new Date(records.velocity.last_tested_at).toLocaleString('en-IN')}`
              : 'Never tested'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => testProvider('velocity')}
              disabled={testingKey === 'velocity'}
              className="sw-btn-secondary"
            >
              {testingKey === 'velocity' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 text-[#e8a83a]" />}
              Test Live Connection
            </button>
            <button
              type="button"
              onClick={() =>
                saveProvider(
                  'velocity',
                  {
                    username: velocityForm.username.trim(),
                    base_url: velocityForm.base_url.trim(),
                  },
                  {
                    password: velocityForm.password,
                  }
                )
              }
              disabled={savingKey === 'velocity'}
              className="sw-btn-primary"
            >
              {savingKey === 'velocity' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              Save Encrypted
            </button>
          </div>
        </div>
      </div>

      {/* 4. Razorpay Payment Gateway */}
      <div className="sw-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e1ebe4] pb-3.5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#112018]">Razorpay Payment Gateway</h3>
              <p className="text-xs text-[#52645a]">UPI, Cards &amp; Netbanking checkout keys and webhook signature secret.</p>
            </div>
          </div>
          <ConnectionBadge record={records.razorpay} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Razorpay Key ID</label>
            <input
              type="text"
              value={razorpayForm.key_id}
              onChange={(e) => setRazorpayForm((p) => ({ ...p, key_id: e.target.value }))}
              placeholder="rzp_live_..."
              className="sw-input w-full px-3 py-2 font-mono text-xs"
            />
          </div>
          <SecretInput
            label="Razorpay Key Secret"
            value={razorpayForm.key_secret}
            onChange={(val) => setRazorpayForm((p) => ({ ...p, key_secret: val }))}
            placeholder="Razorpay secret key"
            savedLastFour={records.razorpay?.key_last_four}
          />
          <SecretInput
            label="Webhook Secret"
            value={razorpayForm.webhook_secret}
            onChange={(val) => setRazorpayForm((p) => ({ ...p, webhook_secret: val }))}
            placeholder="whsec_..."
            savedLastFour={records.razorpay?.config_json?.has_webhook_secret ? '••••' : null}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e1ebe4]">
          <span className="text-[11px] text-[#52645a]">
            {records.razorpay?.last_tested_at
              ? `Last tested ${new Date(records.razorpay.last_tested_at).toLocaleString('en-IN')}`
              : 'Never tested'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => testProvider('razorpay')}
              disabled={testingKey === 'razorpay'}
              className="sw-btn-secondary"
            >
              {testingKey === 'razorpay' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 text-[#e8a83a]" />}
              Test Live Connection
            </button>
            <button
              type="button"
              onClick={() =>
                saveProvider(
                  'razorpay',
                  { key_id: razorpayForm.key_id.trim() },
                  {
                    key_secret: razorpayForm.key_secret,
                    webhook_secret: razorpayForm.webhook_secret,
                  }
                )
              }
              disabled={savingKey === 'razorpay'}
              className="sw-btn-primary"
            >
              {savingKey === 'razorpay' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              Save Encrypted
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
