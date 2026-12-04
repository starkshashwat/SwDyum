import { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import {
  BellRing,
  MessageSquare,
  Mail,
  SlidersHorizontal,
  Play,
  RefreshCw,
  Loader2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  X,
  Save,
  Smartphone,
  Eye,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import { supabase } from '../../lib/supabase';
import StatusBadge from '../../components/ui/StatusBadge';

const MANDATORY_LIFECYCLE = [
  {
    key: 'order_placed',
    aliases: ['order_placed'],
    label: 'Order Placed',
    desc: 'Sent immediately when a customer places a new order.',
    badge: 'Checkout',
  },
  {
    key: 'payment_successful',
    aliases: ['payment_successful', 'payment_confirmed'],
    label: 'Payment Confirmed',
    desc: 'Sent when Razorpay verifies capture or COD confirmation succeeds.',
    badge: 'Payment',
  },
  {
    key: 'order_shipped',
    aliases: ['order_shipped'],
    label: 'Order Shipped (AWB)',
    desc: 'Triggered when Velocity assigns an AWB and shipment is dispatched.',
    badge: 'Shipping',
  },
  {
    key: 'out_for_delivery',
    aliases: ['out_for_delivery'],
    label: 'Out for Delivery',
    desc: 'Triggered by Velocity courier webhook when parcel is out for delivery.',
    badge: 'Shipping',
  },
  {
    key: 'order_delivered',
    aliases: ['order_delivered'],
    label: 'Delivered',
    desc: 'Confirms successful doorstep delivery to the customer.',
    badge: 'Delivery',
  },
  {
    key: 'order_cancelled',
    aliases: ['order_cancelled'],
    label: 'Order Cancelled',
    desc: 'Notifies customer when order is cancelled and stock is released.',
    badge: 'Order',
  },
  {
    key: 'payment_failed',
    aliases: ['payment_failed'],
    label: 'Payment Failed',
    desc: 'Helps recover failed checkout attempts with retry guidance.',
    badge: 'Payment',
  },
];

const SYSTEM_FIELDS = [
  { id: 'customer_name', label: 'Customer Name', sample: 'Ananya Sharma' },
  { id: 'order_id', label: 'Order Number (ID)', sample: 'SWD-2026-1042' },
  { id: 'order_total', label: 'Total Amount', sample: '₹1,148' },
  { id: 'payment_status', label: 'Payment Status', sample: 'Paid' },
  { id: 'shipping_status', label: 'Shipping Status', sample: 'Shipped' },
  { id: 'tracking_number', label: 'AWB / Tracking Number', sample: 'VEL982104512' },
  { id: 'tracking_link', label: 'Tracking URL', sample: 'https://track.swadyum.store/VEL982104512' },
  { id: 'courier_name', label: 'Courier Partner', sample: 'Delhivery Surface' },
  { id: 'estimated_delivery', label: 'Estimated Delivery Date', sample: '30 Nov 2026' },
  { id: 'product_names', label: 'Product Names', sample: 'Bihari Mango Pickle (500g)' },
  { id: 'support_phone', label: 'Support Phone', sample: '+91 9999999999' },
];

const SAMPLE_BY_FIELD = Object.fromEntries(SYSTEM_FIELDS.map((f) => [f.id, f.sample]));

function extractTemplateVariables(template) {
  if (!template) return [];
  const vars = [];
  const seen = new Set();

  if (Array.isArray(template.components)) {
    template.components.forEach((comp) => {
      const compType = (comp.type || 'body').toLowerCase();
      const matches = [...String(comp.text || '').matchAll(/\{\{(\d+)\}\}/g)];
      matches.forEach((m) => {
        const key = `${compType}:${m[1]}`;
        if (!seen.has(key)) {
          seen.add(key);
          vars.push({ type: compType, index: m[1] });
        }
      });
    });
  } else if (template.body_text) {
    const matches = [...String(template.body_text).matchAll(/\{\{(\d+)\}\}/g)];
    matches.forEach((m) => {
      const key = `body:${m[1]}`;
      if (!seen.has(key)) {
        seen.add(key);
        vars.push({ type: 'body', index: m[1] });
      }
    });
  }

  return vars.sort((a, b) => Number(a.index) - Number(b.index));
}

function resolveTemplatePreview(template, mappings = {}) {
  if (!template) return 'No WhatsApp template selected.';
  const parts = [];

  if (Array.isArray(template.components)) {
    template.components.forEach((comp) => {
      if (!comp.text) return;
      const compType = (comp.type || 'body').toLowerCase();
      const rendered = String(comp.text).replace(/\{\{(\d+)\}\}/g, (_, idx) => {
        const field = mappings?.[compType]?.[idx];
        return field ? SAMPLE_BY_FIELD[field] || `[${field}]` : `{{${idx}}}`;
      });
      parts.push({ label: comp.type, text: rendered });
    });
  } else if (template.body_text) {
    const rendered = String(template.body_text).replace(/\{\{(\d+)\}\}/g, (_, idx) => {
      const field = mappings?.body?.[idx];
      return field ? SAMPLE_BY_FIELD[field] || `[${field}]` : `{{${idx}}}`;
    });
    parts.push({ label: 'BODY', text: rendered });
  }

  return parts;
}

function formatTimestamp(ts) {
  if (!ts) return 'Never triggered';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Never triggered';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ToggleSwitch({ checked, disabled, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        checked ? 'bg-[#0a5a32]' : 'bg-[#cbd8cf]'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function VariableMapperModal({ alertRow, template, onClose, onSave }) {
  const vars = useMemo(() => extractTemplateVariables(template), [template]);
  const [mappings, setMappings] = useState(() => alertRow?.variable_mappings || {});
  const [saving, setSaving] = useState(false);

  const handleFieldChange = (compType, index, fieldId) => {
    setMappings((prev) => ({
      ...prev,
      [compType]: {
        ...(prev[compType] || {}),
        [index]: fieldId,
      },
    }));
  };

  const handleConfirm = async () => {
    setSaving(true);
    try {
      await onSave(alertRow, { variable_mappings: mappings });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const previewParts = resolveTemplatePreview(template, mappings);

  return (
    <div className="fixed inset-0 z-50 bg-[#112018]/45 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#e1ebe4] shadow-xl w-full max-w-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[#f6f8f6] border-b border-[#e1ebe4] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#112018]">
                Variable Mapper — {alertRow.displayLabel}
              </h3>
              <p className="text-xs text-[#52645a]">
                Template: <span className="font-mono font-semibold">{alertRow.template_name || 'None'}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#52645a] hover:bg-[#eaf3ee] hover:text-[#112018]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {!template ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Select an approved WhatsApp template first, or save template metadata to map variables.
            </div>
          ) : vars.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4] text-xs text-[#52645a]">
              This WhatsApp template does not contain any dynamic <code className="font-mono">{'{{1}}'}</code> variables.
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs font-semibold text-[#112018]">
                Map Template Placeholders to Live Order/Customer Fields
              </p>
              {vars.map((v) => (
                <div key={`${v.type}-${v.index}`} className="flex items-center gap-3">
                  <span className="w-24 shrink-0 text-center font-mono text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                    {v.type === 'header' ? 'HDR' : 'BDY'} {'{{'}
                    {v.index}
                    {'}}'}
                  </span>
                  <span className="text-xs text-[#52645a]">→</span>
                  <select
                    value={mappings?.[v.type]?.[v.index] || ''}
                    onChange={(e) => handleFieldChange(v.type, v.index, e.target.value)}
                    className="sw-input flex-1 px-3 py-2 text-xs bg-white"
                  >
                    <option value="">-- Select data field --</option>
                    {SYSTEM_FIELDS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label} (e.g. {f.sample})
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {Array.isArray(previewParts) && previewParts.length > 0 && (
            <div className="rounded-xl border border-[#d1e4d8] bg-[#eaf3ee]/50 p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0a5a32]">
                Sample Rendered WhatsApp Preview
              </p>
              {previewParts.map((part, idx) => (
                <div key={idx} className="text-xs text-[#112018] whitespace-pre-wrap">
                  <span className="font-mono text-[10px] uppercase text-[#52645a] mr-1.5">[{part.label}]</span>
                  {part.text}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-[#f6f8f6] border-t border-[#e1ebe4] flex justify-end gap-2.5">
          <button type="button" onClick={onClose} className="sw-btn-secondary">
            Cancel
          </button>
          <button type="button" onClick={handleConfirm} disabled={saving} className="sw-btn-primary">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Mapping
          </button>
        </div>
      </div>
    </div>
  );
}

function SendTestPreviewModal({ alertRow, waTemplate, emailTemplate, onClose }) {
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  const previewParts = resolveTemplatePreview(waTemplate, alertRow?.variable_mappings || {});

  const handleSendWhatsAppTest = async (e) => {
    e.preventDefault();
    if (!phone.trim()) {
      setResult({ ok: false, message: 'Enter a recipient WhatsApp phone number (with country code).' });
      return;
    }
    if (!alertRow?.template_name) {
      setResult({ ok: false, message: 'Select a WhatsApp template on this alert before sending a live test.' });
      return;
    }

    setSending(true);
    setResult(null);
    try {
      const components = [];
      const mappings = alertRow.variable_mappings || {};
      const vars = extractTemplateVariables(waTemplate);
      const byType = new Map();
      vars.forEach((v) => {
        if (!byType.has(v.type)) byType.set(v.type, []);
        const field = mappings?.[v.type]?.[v.index];
        byType.get(v.type).push({
          type: 'text',
          text: field && SAMPLE_BY_FIELD[field] ? SAMPLE_BY_FIELD[field] : `Sample_${v.index}`,
        });
      });
      byType.forEach((parameters, type) => {
        if (parameters.length > 0) components.push({ type, parameters });
      });

      const { data, error } = await supabase.functions.invoke('send-whatsapp-message', {
        body: {
          phone: phone.trim(),
          type: 'template',
          template: {
            name: alertRow.template_name,
            language: { code: waTemplate?.language || alertRow.template_language || 'en_US' },
            components: components.length > 0 ? components : undefined,
          },
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      setResult({ ok: true, message: `WhatsApp test sent to ${phone.trim()}.` });
      toast.success('Test WhatsApp notification dispatched.');
    } catch (err) {
      const msg = err?.message || 'Failed to send test WhatsApp message.';
      setResult({ ok: false, message: msg });
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#112018]/45 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#e1ebe4] shadow-xl w-full max-w-xl overflow-hidden">
        <div className="px-5 py-4 bg-[#f6f8f6] border-b border-[#e1ebe4] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center">
              <Eye className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#112018]">
                Test &amp; Preview — {alertRow.displayLabel}
              </h3>
              <p className="text-xs text-[#52645a]">Inspect rendered WhatsApp + Email payloads and send a test.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#52645a] hover:bg-[#eaf3ee] hover:text-[#112018]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* WhatsApp Preview */}
          <div className="rounded-xl border border-[#e1ebe4] p-4 space-y-2 bg-[#f6f8f6]">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0a5a32]">
                <MessageSquare className="w-3.5 h-3.5" />
                WhatsApp Template Preview
              </span>
              <StatusBadge
                tone={alertRow.is_enabled ? 'success' : 'neutral'}
                label={alertRow.is_enabled ? 'Enabled' : 'Disabled'}
              />
            </div>
            <p className="text-xs text-[#52645a]">
              Template: <span className="font-mono font-semibold text-[#112018]">{alertRow.template_name || 'None'}</span>
            </p>
            {Array.isArray(previewParts) && previewParts.length > 0 ? (
              <div className="bg-white border border-[#e1ebe4] rounded-lg p-3 space-y-1.5 text-xs text-[#112018]">
                {previewParts.map((part, i) => (
                  <p key={i} className="whitespace-pre-wrap">
                    <span className="font-mono text-[10px] text-[#52645a] mr-1">[{part.label}]</span>
                    {part.text}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#52645a] italic">
                {typeof previewParts === 'string' ? previewParts : 'Template body metadata unavailable.'}
              </p>
            )}
          </div>

          {/* Email Preview */}
          <div className="rounded-xl border border-[#e1ebe4] p-4 space-y-1.5 bg-[#f6f8f6]">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#112018]">
                <Mail className="w-3.5 h-3.5 text-[#0a5a32]" />
                Email Template Preview
              </span>
              <StatusBadge
                tone={alertRow.email_enabled ? 'success' : 'neutral'}
                label={alertRow.email_enabled ? 'Enabled' : 'Disabled'}
              />
            </div>
            {emailTemplate ? (
              <div className="text-xs text-[#52645a] space-y-1">
                <p>
                  Template: <strong className="text-[#112018]">{emailTemplate.name}</strong>
                </p>
                <p>
                  Subject: <span className="font-mono text-[#112018]">{emailTemplate.subject}</span>
                </p>
              </div>
            ) : (
              <p className="text-xs text-[#52645a] italic">No email template selected.</p>
            )}
          </div>

          {/* Live Test Form */}
          <form onSubmit={handleSendWhatsAppTest} className="space-y-3 pt-1">
            <label className="block text-xs font-semibold text-[#112018]">
              Send Live WhatsApp Test Message
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Smartphone className="w-4 h-4 text-[#52645a] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 9876543210"
                  className="sw-input w-full pl-9 pr-3 py-2 text-xs"
                />
              </div>
              <button type="submit" disabled={sending} className="sw-btn-primary shrink-0">
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                Send Test
              </button>
            </div>
            {result && (
              <div
                className={`p-3 rounded-xl text-xs border flex items-center gap-2 ${
                  result.ok
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                {result.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                <span>{result.message}</span>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

export default function MandatoryAlertsTab() {
  const [alerts, setAlerts] = useState([]);
  const [waTemplates, setWaTemplates] = useState([]);
  const [emailTemplates, setEmailTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [mappingAlert, setMappingAlert] = useState(null);
  const [testAlert, setTestAlert] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Alerts from Express settings controller
      let alertsData = [];
      try {
        const res = await apiClient.get('/settings/alerts');
        alertsData = res?.data || [];
      } catch {
        const { data, error } = await supabase
          .from('notification_settings')
          .select('*')
          .order('category')
          .order('event_type');
        if (error) throw error;
        alertsData = data || [];
      }
      setAlerts(alertsData);

      // 2. Approved WhatsApp templates (Edge function, fallback to whatsapp_templates table)
      let loadedWa = [];
      try {
        const { data: tmplRes, error: tmplErr } = await supabase.functions.invoke('whatsapp-templates', {
          method: 'GET',
        });
        if (!tmplErr && Array.isArray(tmplRes?.data)) {
          loadedWa = tmplRes.data.filter((t) => t.status === 'APPROVED');
        }
      } catch {
        // fallback below
      }
      if (loadedWa.length === 0) {
        const { data: dbWa } = await supabase
          .from('whatsapp_templates')
          .select('*')
          .order('name', { ascending: true });
        if (Array.isArray(dbWa)) {
          loadedWa = dbWa.map((t) => ({
            id: t.id,
            name: t.name,
            language: t.language || 'en_US',
            category: t.category || 'UTILITY',
            body_text: t.body_text,
          }));
        }
      }
      setWaTemplates(loadedWa);

      // 3. Email templates (Express automations endpoint, fallback to email_templates table)
      let loadedEmail = [];
      try {
        const emailRes = await apiClient.get('/automations/config/templates', { channel: 'email' });
        loadedEmail = emailRes?.data || [];
      } catch {
        const { data: dbEmail } = await supabase
          .from('email_templates')
          .select('id, name, subject, status')
          .order('name', { ascending: true });
        loadedEmail = dbEmail || [];
      }
      setEmailTemplates(loadedEmail);
    } catch (err) {
      toast.error(err?.message || 'Failed to load mandatory alert rules.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const updateAlertRow = async (alertRow, patch) => {
    setSavingId(alertRow.id);
    try {
      const res = await apiClient.put(`/settings/alerts/${alertRow.id}`, patch);
      const updated = res?.data || { ...alertRow, ...patch };
      setAlerts((prev) => prev.map((a) => (a.id === alertRow.id ? { ...a, ...updated } : a)));
      toast.success(`Updated ${alertRow.displayLabel || alertRow.event_type.replace(/_/g, ' ')}.`);
    } catch (err) {
      toast.error(err?.message || 'Failed to update alert configuration.');
    } finally {
      setSavingId(null);
    }
  };

  const { mandatoryRows, extraRows } = useMemo(() => {
    const byType = new Map(alerts.map((a) => [a.event_type, a]));
    const matchedIds = new Set();
    const mandatory = [];

    MANDATORY_LIFECYCLE.forEach((spec) => {
      const found = spec.aliases.map((k) => byType.get(k)).find(Boolean);
      if (found) {
        matchedIds.add(found.id);
        mandatory.push({
          ...found,
          displayLabel: spec.label,
          displayDesc: spec.desc,
          displayBadge: spec.badge,
        });
      }
    });

    const extra = alerts
      .filter((a) => !matchedIds.has(a.id))
      .map((a) => ({
        ...a,
        displayLabel: a.event_type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        displayDesc: `Event key: ${a.event_type} • Audience: ${a.audience || 'Customer'}`,
        displayBadge: a.category || 'System',
      }));

    return { mandatoryRows: mandatory, extraRows: extra };
  }, [alerts]);

  const displayedRows = showAllEvents ? [...mandatoryRows, ...extraRows] : mandatoryRows;

  const waByName = useMemo(() => new Map(waTemplates.map((t) => [t.name, t])), [waTemplates]);
  const emailById = useMemo(() => new Map(emailTemplates.map((t) => [t.id, t])), [emailTemplates]);

  if (loading) {
    return (
      <div className="sw-card p-12 flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#0a5a32]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="sw-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#112018]">Mandatory Transactional Alerts Matrix</h2>
            <p className="text-xs text-[#52645a] mt-0.5">
              Side-by-side WhatsApp &amp; Email dispatch rules for core order lifecycle events. Changes apply immediately.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {extraRows.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAllEvents((v) => !v)}
              className="sw-btn-secondary text-xs"
            >
              {showAllEvents ? `Core 7 Only (${mandatoryRows.length})` : `Show All System Events (${alerts.length})`}
            </button>
          )}
          <button type="button" onClick={loadData} className="sw-btn-secondary text-xs">
            <RefreshCw className="w-3.5 h-3.5 text-[#0a5a32]" />
            Refresh
          </button>
        </div>
      </div>

      {/* Matrix Cards */}
      {displayedRows.length === 0 ? (
        <div className="sw-card p-8 text-center text-sm text-[#52645a]">
          No notification settings rows found. Run migrations 015 and 027 to seed transactional events.
        </div>
      ) : (
        <div className="space-y-3">
          {displayedRows.map((row) => {
            const isSaving = savingId === row.id;
            const selectedEmail = emailById.get(row.email_template_id);
            const mappedCount = Object.values(row.variable_mappings || {}).reduce(
              (sum, grp) => sum + Object.values(grp || {}).filter(Boolean).length,
              0
            );

            return (
              <div
                key={row.id}
                className="sw-card p-4 lg:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
              >
                {/* Event Meta (4 cols) */}
                <div className="lg:col-span-4 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[#112018]">{row.displayLabel}</h3>
                    <StatusBadge tone="brand" label={row.displayBadge} />
                  </div>
                  <p className="text-xs text-[#52645a] leading-relaxed">{row.displayDesc}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#52645a]">
                      <Clock className="w-3 h-3 text-[#0a5a32]" />
                      {formatTimestamp(row.last_triggered_at)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTestAlert(row)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0a5a32] hover:underline"
                    >
                      <Play className="w-3 h-3" />
                      Send Test Preview
                    </button>
                  </div>
                </div>

                {/* WhatsApp Channel (4 cols) */}
                <div className="lg:col-span-4 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#112018]">
                      <MessageSquare className="w-3.5 h-3.5 text-[#0a5a32]" />
                      WhatsApp
                    </span>
                    <div className="flex items-center gap-2">
                      {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0a5a32]" />}
                      <ToggleSwitch
                        checked={Boolean(row.is_enabled)}
                        disabled={isSaving}
                        label={`Toggle WhatsApp for ${row.displayLabel}`}
                        onChange={(nextVal) => {
                          if (nextVal && !row.template_name) {
                            toast.error('Select a WhatsApp template before enabling this alert.');
                            return;
                          }
                          updateAlertRow(row, { is_enabled: nextVal });
                        }}
                      />
                    </div>
                  </div>

                  <select
                    value={row.template_name || ''}
                    disabled={isSaving}
                    onChange={(e) => {
                      const nextName = e.target.value || null;
                      const tmpl = waByName.get(nextName);
                      updateAlertRow(row, {
                        template_name: nextName,
                        template_language: tmpl?.language || row.template_language || 'en_US',
                      });
                    }}
                    className="sw-input w-full px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="">-- Select Approved WA Template --</option>
                    {row.template_name && !waByName.has(row.template_name) && (
                      <option value={row.template_name}>{row.template_name} (saved)</option>
                    )}
                    {waTemplates.map((t) => (
                      <option key={t.id || t.name} value={t.name}>
                        {t.name} ({t.language || 'en_US'})
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMappingAlert(row)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0a5a32] hover:text-[#084727] bg-white border border-[#cbe0d3] px-2.5 py-1 rounded-lg transition-colors"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Variable Mapper ({mappedCount})
                    </button>
                    <span className="text-[11px] font-mono text-[#52645a]">
                      {row.template_language || 'en_US'}
                    </span>
                  </div>
                </div>

                {/* Email Channel (4 cols) */}
                <div className="lg:col-span-4 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#112018]">
                      <Mail className="w-3.5 h-3.5 text-[#e8a83a]" />
                      Email
                    </span>
                    <ToggleSwitch
                      checked={Boolean(row.email_enabled)}
                      disabled={isSaving}
                      label={`Toggle Email for ${row.displayLabel}`}
                      onChange={(nextVal) => {
                        if (nextVal && !row.email_template_id) {
                          toast.error('Select an Email template before enabling Email alerts.');
                          return;
                        }
                        updateAlertRow(row, { email_enabled: nextVal });
                      }}
                    />
                  </div>

                  <select
                    value={row.email_template_id || ''}
                    disabled={isSaving}
                    onChange={(e) => {
                      updateAlertRow(row, {
                        email_template_id: e.target.value || null,
                      });
                    }}
                    className="sw-input w-full px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="">-- Select Email Template --</option>
                    {emailTemplates.map((et) => (
                      <option key={et.id} value={et.id}>
                        {et.name} {et.subject ? `— ${et.subject}` : ''}
                      </option>
                    ))}
                  </select>

                  <p className="text-[11px] text-[#52645a] truncate">
                    {selectedEmail
                      ? `Subject: ${selectedEmail.subject || selectedEmail.name}`
                      : 'Dispatched via active Vault email provider (Brevo / Resend / SMTP)'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mappingAlert && (
        <VariableMapperModal
          alertRow={mappingAlert}
          template={waByName.get(mappingAlert.template_name)}
          onClose={() => setMappingAlert(null)}
          onSave={updateAlertRow}
        />
      )}

      {testAlert && (
        <SendTestPreviewModal
          alertRow={testAlert}
          waTemplate={waByName.get(testAlert.template_name)}
          emailTemplate={emailById.get(testAlert.email_template_id)}
          onClose={() => setTestAlert(null)}
        />
      )}
    </div>
  );
}
