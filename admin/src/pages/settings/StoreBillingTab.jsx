import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import {
  Store,
  ReceiptIndianRupee,
  Truck,
  Save,
  Loader2,
  RefreshCw,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import { supabase } from '../../lib/supabase';

const INDIAN_STATES = [
  'Andaman and Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

const DEFAULT_FORM = {
  store_name: 'Swadyum',
  tagline: 'Authentic Bihari Pickles',
  support_email: 'support@swadyum.store',
  support_phone: '+91 9999999999',
  business_state: 'Bihar',
  gstin: '',
  fssai_number: '',
  default_hsn: '20019000',
  gst_rate_percent: 12,
  free_shipping_threshold: 799,
  flat_shipping_fee: 50,
  cod_enabled: false,
  cod_fee: 0,
};

function formatINR(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

export default function StoreBillingTab() {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      let data = null;
      try {
        const res = await apiClient.get('/settings/store');
        data = res?.data || res;
      } catch {
        const { data: sbData, error } = await supabase
          .from('store_settings')
          .select('*')
          .eq('id', 'default')
          .single();
        if (error && error.code !== 'PGRST116') throw error;
        data = sbData;
      }

      if (data) {
        setForm({
          store_name: data.store_name ?? DEFAULT_FORM.store_name,
          tagline: data.tagline ?? DEFAULT_FORM.tagline,
          support_email: data.support_email ?? DEFAULT_FORM.support_email,
          support_phone: data.support_phone ?? DEFAULT_FORM.support_phone,
          business_state: data.business_state ?? DEFAULT_FORM.business_state,
          gstin: data.gstin ?? '',
          fssai_number: data.fssai_number ?? '',
          default_hsn: data.default_hsn ?? DEFAULT_FORM.default_hsn,
          gst_rate_percent: Number(data.gst_rate_percent ?? DEFAULT_FORM.gst_rate_percent),
          free_shipping_threshold: Number(
            data.free_shipping_threshold ?? DEFAULT_FORM.free_shipping_threshold
          ),
          flat_shipping_fee: Number(data.flat_shipping_fee ?? DEFAULT_FORM.flat_shipping_fee),
          cod_enabled: Boolean(data.cod_enabled),
          cod_fee: Number(data.cod_fee ?? 0),
        });
        setLastUpdated(data.updated_at || null);
      }
    } catch (err) {
      toast.error(err?.message || 'Failed to load store settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadSettings();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadSettings]);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.store_name.trim()) {
      toast.error('Store Name is required');
      return;
    }
    if (form.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i.test(form.gstin.trim())) {
      toast.error('Please enter a valid 15-character GSTIN or leave it blank.');
      return;
    }
    if (form.fssai_number && !/^\d{14}$/.test(form.fssai_number.trim())) {
      toast.error('FSSAI license number must be 14 digits.');
      return;
    }

    setSaving(true);
    const payload = {
      store_name: form.store_name.trim(),
      tagline: form.tagline.trim(),
      support_email: form.support_email.trim(),
      support_phone: form.support_phone.trim(),
      business_state: form.business_state,
      gstin: form.gstin.trim().toUpperCase(),
      fssai_number: form.fssai_number.trim(),
      default_hsn: form.default_hsn.trim() || '20019000',
      gst_rate_percent: Math.max(0, Math.min(28, Number(form.gst_rate_percent) || 0)),
      free_shipping_threshold: Math.max(0, Number(form.free_shipping_threshold) || 0),
      flat_shipping_fee: Math.max(0, Number(form.flat_shipping_fee) || 0),
      cod_enabled: Boolean(form.cod_enabled),
      cod_fee: form.cod_enabled ? Math.max(0, Number(form.cod_fee) || 0) : 0,
    };

    try {
      let updated = null;
      try {
        const res = await apiClient.put('/settings/store', payload);
        updated = res?.data || res;
      } catch (apiErr) {
        if (apiErr?.status && apiErr.status !== 404 && apiErr.status !== 0) {
          throw apiErr;
        }
        const { data: sbData, error } = await supabase
          .from('store_settings')
          .upsert({ id: 'default', ...payload, updated_at: new Date().toISOString() })
          .select()
          .single();
        if (error) throw error;
        updated = sbData;
      }
      setLastUpdated(updated?.updated_at || new Date().toISOString());
      toast.success('Store, GST & shipping settings saved.');
    } catch (err) {
      toast.error(err?.message || 'Failed to save store settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="sw-card p-12 flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#0a5a32]" />
      </div>
    );
  }

  const sampleSubtotal = 650;
  const gstRate = Number(form.gst_rate_percent) || 0;
  const halfRate = (gstRate / 2).toFixed(2).replace(/\.00$/, '');
  const sampleShipping =
    sampleSubtotal >= (Number(form.free_shipping_threshold) || 0)
      ? 0
      : Number(form.flat_shipping_fee) || 0;

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Header action strip */}
      <div className="sw-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#112018]">Store Profile, GST &amp; Shipping Rules</h2>
          <p className="text-xs text-[#52645a] mt-0.5">
            Controls storefront checkout calculations, GST invoice tax split (CGST+SGST vs IGST), and COD availability.
            {lastUpdated ? ` Last saved ${new Date(lastUpdated).toLocaleString('en-IN')}.` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button type="button" onClick={loadSettings} className="sw-btn-secondary">
            <RefreshCw className="w-4 h-4 text-[#0a5a32]" />
            Reload
          </button>
          <button type="submit" disabled={saving} className="sw-btn-primary">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Settings
          </button>
        </div>
      </div>

      {/* Store Identity */}
      <div className="sw-card p-5 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-[#e1ebe4] pb-3">
          <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center">
            <Store className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#112018]">Store Identity &amp; Support</h3>
            <p className="text-xs text-[#52645a]">Shown on invoices, order emails, and customer support footers.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Store Name</label>
            <input
              type="text"
              value={form.store_name}
              onChange={(e) => updateField('store_name', e.target.value)}
              className="sw-input w-full px-3 py-2"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Tagline</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => updateField('tagline', e.target.value)}
              placeholder="Authentic Bihari Pickles"
              className="sw-input w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Support Email</label>
            <input
              type="email"
              value={form.support_email}
              onChange={(e) => updateField('support_email', e.target.value)}
              placeholder="support@swadyum.store"
              className="sw-input w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Support Phone / WhatsApp</label>
            <input
              type="text"
              value={form.support_phone}
              onChange={(e) => updateField('support_phone', e.target.value)}
              placeholder="+91 98765 43210"
              className="sw-input w-full px-3 py-2"
            />
          </div>
        </div>
      </div>

      {/* GST & Compliance */}
      <div className="sw-card p-5 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-[#e1ebe4] pb-3">
          <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center">
            <ReceiptIndianRupee className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#112018]">Taxation, GST &amp; FSSAI Compliance</h3>
            <p className="text-xs text-[#52645a]">
              Orders within <strong>{form.business_state || 'Bihar'}</strong> split GST into CGST ({halfRate}%) + SGST ({halfRate}%). Other states use IGST ({gstRate}%).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Business State (Origin)</label>
            <select
              value={form.business_state}
              onChange={(e) => updateField('business_state', e.target.value)}
              className="sw-input w-full px-3 py-2 bg-white"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">GSTIN (15 characters)</label>
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => updateField('gstin', e.target.value.toUpperCase())}
              placeholder="10ABCDE1234F1Z5"
              maxLength={15}
              className="sw-input w-full px-3 py-2 font-mono uppercase"
            />
            <p className="text-[11px] text-[#52645a] mt-1">
              {form.gstin ? 'Tax Invoice mode enabled' : 'Leave blank for Bill of Supply mode'}
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">FSSAI License Number</label>
            <input
              type="text"
              value={form.fssai_number}
              onChange={(e) => updateField('fssai_number', e.target.value.replace(/\D/g, '').slice(0, 14))}
              placeholder="14-digit FSSAI number"
              maxLength={14}
              className="sw-input w-full px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">Default HSN Code</label>
            <input
              type="text"
              value={form.default_hsn}
              onChange={(e) => updateField('default_hsn', e.target.value)}
              placeholder="20019000"
              className="sw-input w-full px-3 py-2 font-mono"
            />
            <p className="text-[11px] text-[#52645a] mt-1">HSN 20019000 for preserved pickles &amp; chutneys.</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">GST Rate (%)</label>
            <input
              type="number"
              min="0"
              max="28"
              step="0.5"
              value={form.gst_rate_percent}
              onChange={(e) => updateField('gst_rate_percent', e.target.value)}
              className="sw-input w-full px-3 py-2"
            />
          </div>
        </div>
      </div>

      {/* Shipping & COD */}
      <div className="sw-card p-5 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-[#e1ebe4] pb-3">
          <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center">
            <Truck className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#112018]">Shipping Thresholds &amp; Cash on Delivery (COD)</h3>
            <p className="text-xs text-[#52645a]">Server-side checkout pricing reads these exact thresholds.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">
              Free Shipping Threshold (₹)
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#52645a]">₹</span>
              <input
                type="number"
                min="0"
                step="1"
                value={form.free_shipping_threshold}
                onChange={(e) => updateField('free_shipping_threshold', e.target.value)}
                className="sw-input w-full pl-7 pr-3 py-2"
              />
            </div>
            <p className="text-[11px] text-[#52645a] mt-1">
              Orders at or above {formatINR(form.free_shipping_threshold)} qualify for free shipping.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#112018] mb-1.5">
              Flat Shipping Fee (₹)
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#52645a]">₹</span>
              <input
                type="number"
                min="0"
                step="1"
                value={form.flat_shipping_fee}
                onChange={(e) => updateField('flat_shipping_fee', e.target.value)}
                className="sw-input w-full pl-7 pr-3 py-2"
              />
            </div>
            <p className="text-[11px] text-[#52645a] mt-1">
              Charged on orders below {formatINR(form.free_shipping_threshold)}.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[#e1ebe4] bg-[#f6f8f6] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <input
              id="cod-enabled-toggle"
              type="checkbox"
              checked={form.cod_enabled}
              onChange={(e) => updateField('cod_enabled', e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#c8d8cd] accent-[#0a5a32]"
            />
            <label htmlFor="cod-enabled-toggle" className="cursor-pointer">
              <span className="block text-sm font-semibold text-[#112018]">
                Enable Cash on Delivery (COD)
              </span>
              <span className="block text-xs text-[#52645a] mt-0.5">
                Allow customers to place COD orders at checkout with an optional COD handling fee.
              </span>
            </label>
          </div>

          <div className="sm:w-48">
            <label className="block text-xs font-semibold text-[#112018] mb-1">COD Fee (₹)</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#52645a]">₹</span>
              <input
                type="number"
                min="0"
                step="1"
                disabled={!form.cod_enabled}
                value={form.cod_enabled ? form.cod_fee : 0}
                onChange={(e) => updateField('cod_fee', e.target.value)}
                className="sw-input w-full pl-7 pr-3 py-2 disabled:opacity-50 disabled:bg-[#f0f5f1]"
              />
            </div>
          </div>
        </div>

        {/* Live Calculation Summary */}
        <div className="rounded-xl border border-[#cbe0d3] bg-[#eaf3ee]/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#0a5a32] font-semibold">
            <Info className="w-4 h-4 shrink-0" />
            <span>Checkout Preview (Sample ₹650 Cart)</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[#112018]">
            <span>
              Shipping: <strong>{sampleShipping === 0 ? 'FREE' : formatINR(sampleShipping)}</strong>
            </span>
            <span>
              COD: <strong>{form.cod_enabled ? `Enabled (${formatINR(form.cod_fee)} fee)` : 'Disabled'}</strong>
            </span>
            <span className="inline-flex items-center gap-1 text-[#0a5a32] font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              GST {gstRate}% ({form.business_state})
            </span>
            <span className="text-[#52645a] font-medium">
              30-Day Persistent Session · Trusted IP 2FA
            </span>
          </div>
        </div>
      </div>
    </form>
  );
}
