import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  Tag,
  X,
  Loader2,
  Save,
  Search,
  Sparkles,
  TrendingUp,
  CheckCircle2,
  Ticket,
  Truck,
  UserCheck,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { apiClient, ApiError } from '../lib/apiClient';
import { supabase } from '../lib/supabase';
import PageHeader from '../components/ui/PageHeader';
import StatCard from '../components/ui/StatCard';

const EMPTY_FORM = {
  code: '',
  description: '',
  discount_type: 'percentage',
  discount_value: '',
  max_discount: '',
  min_cart_value: '0',
  usage_limit: '',
  per_user_limit: '',
  expiry_date: '',
  first_order_only: false,
  free_shipping: false,
  show_on_checkout: false,
  is_active: true,
};

const shouldFallback = (err) =>
  !err || (err instanceof ApiError && (err.status === 0 || err.status >= 500 || err.status === 404));

const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const fromLocalInput = (val) => (val ? new Date(val).toISOString() : null);

function normalizeCoupon(c) {
  return {
    ...c,
    min_cart_value: c.min_cart_value ?? c.min_order_value ?? 0,
    usage_limit: c.usage_limit ?? c.max_uses ?? null,
    times_used: c.times_used ?? c.used_count ?? 0,
    max_discount: c.max_discount ?? null,
    first_order_only: Boolean(c.first_order_only),
    per_user_limit: c.per_user_limit ?? null,
    free_shipping: Boolean(c.free_shipping),
    show_on_checkout: Boolean(c.show_on_checkout),
  };
}

export default function CouponsList() {
  const [coupons, setCoupons] = useState([]);
  const [revenueDriven, setRevenueDriven] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const fetchCoupons = useCallback(async (searchText = '', showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      let rows = [];
      try {
        const res = await apiClient.get('/coupons', {
          limit: 100,
          ...(searchText.trim() ? { search: searchText.trim() } : {}),
        });
        rows = res?.data || [];
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        let query = supabase.from('coupons').select('*').order('created_at', { ascending: false }).limit(100);
        if (searchText.trim()) query = query.ilike('code', `%${searchText.trim()}%`);
        const { data, error: sbErr } = await query;
        if (sbErr) throw sbErr;
        rows = data || [];
      }

      setCoupons(rows.map(normalizeCoupon));

      // Compute Revenue Driven from coupon_usage -> orders or discounted paid orders
      try {
        const { data: usageRows, error: usageErr } = await supabase
          .from('coupon_usage')
          .select('order_id, orders(total, status, payment_status)')
          .limit(500);
        if (!usageErr && Array.isArray(usageRows) && usageRows.length > 0) {
          const rev = usageRows.reduce((sum, u) => {
            const ord = u.orders;
            if (!ord) return sum;
            const paid = ord.payment_status === 'Paid' || ['Paid', 'Confirmed', 'Processing', 'Shipped', 'Delivered'].includes(ord.status);
            return paid ? sum + (Number(ord.total) || 0) : sum;
          }, 0);
          setRevenueDriven(rev);
        } else {
          // Fallback: check orders with discount > 0
          const { data: discOrders } = await supabase
            .from('orders')
            .select('total, discount, status, payment_status')
            .gt('discount', 0)
            .limit(500);
          const rev = (discOrders || []).reduce((sum, ord) => {
            const paid = ord.payment_status === 'Paid' || ['Paid', 'Confirmed', 'Processing', 'Shipped', 'Delivered'].includes(ord.status);
            return paid ? sum + (Number(ord.total) || 0) : sum;
          }, 0);
          setRevenueDriven(rev);
        }
      } catch {
        // Non-fatal analytics query
      }
    } catch (err) {
      const msg = err?.message || 'Failed to load coupons.';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchCoupons('', false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchCoupons]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (coupon) => {
    const c = normalizeCoupon(coupon);
    setEditingId(c.id);
    setForm({
      code: c.code || '',
      description: c.description || '',
      discount_type: c.discount_type || 'percentage',
      discount_value: c.discount_value ?? '',
      max_discount: c.max_discount ?? '',
      min_cart_value: c.min_cart_value ?? '0',
      usage_limit: c.usage_limit ?? '',
      per_user_limit: c.per_user_limit ?? '',
      expiry_date: toLocalInput(c.expiry_date),
      first_order_only: c.first_order_only,
      free_shipping: c.free_shipping,
      show_on_checkout: c.show_on_checkout,
      is_active: c.is_active ?? true,
    });
    setModalOpen(true);
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
      ...(name === 'code' && { code: value.toUpperCase() }),
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');

    const minCart = Math.max(0, Number(form.min_cart_value) || 0);
    const usageLim = form.usage_limit === '' ? null : Math.max(1, parseInt(form.usage_limit, 10));
    const maxDisc = form.max_discount === '' ? null : Math.max(0, Number(form.max_discount));
    const perUser = form.per_user_limit === '' ? null : Math.max(1, parseInt(form.per_user_limit, 10));

    // Legacy backend validator fields + full migration 027 smart fields
    const baseApiPayload = {
      code: form.code.trim().toUpperCase(),
      description: form.description?.trim() || undefined,
      discount_type: form.discount_type,
      discount_value: Number(form.discount_value) || 0,
      min_order_value: minCart,
      max_uses: usageLim,
      expiry_date: fromLocalInput(form.expiry_date),
      is_active: Boolean(form.is_active),
    };

    const smartFields = {
      min_cart_value: minCart,
      usage_limit: usageLim,
      max_discount: form.discount_type === 'percentage' ? maxDisc : null,
      first_order_only: Boolean(form.first_order_only),
      per_user_limit: perUser,
      free_shipping: Boolean(form.free_shipping),
      show_on_checkout: Boolean(form.show_on_checkout),
    };

    try {
      let savedRow = null;

      try {
        if (editingId) {
          const res = await apiClient.put(`/coupons/${editingId}`, { ...baseApiPayload, ...smartFields });
          savedRow = res?.data;
        } else {
          const res = await apiClient.post('/coupons', { ...baseApiPayload, ...smartFields });
          savedRow = res?.data;
        }

        // If backend Zod schema stripped the smart fields, sync them via Supabase
        if (savedRow?.id) {
          const { data: synced, error: syncErr } = await supabase
            .from('coupons')
            .update(smartFields)
            .eq('id', savedRow.id)
            .select()
            .single();
          if (!syncErr && synced) savedRow = synced;
        }
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const fullDbPayload = {
          code: baseApiPayload.code,
          description: form.description?.trim() || null,
          discount_type: baseApiPayload.discount_type,
          discount_value: baseApiPayload.discount_value,
          expiry_date: baseApiPayload.expiry_date,
          is_active: baseApiPayload.is_active,
          ...smartFields,
        };
        if (editingId) {
          const { data, error: sbErr } = await supabase
            .from('coupons')
            .update(fullDbPayload)
            .eq('id', editingId)
            .select()
            .single();
          if (sbErr) throw sbErr;
          savedRow = data;
        } else {
          const { data, error: sbErr } = await supabase
            .from('coupons')
            .insert(fullDbPayload)
            .select()
            .single();
          if (sbErr) throw sbErr;
          savedRow = data;
        }
      }

      const normalized = normalizeCoupon(savedRow);
      if (editingId) {
        setCoupons((prev) => prev.map((c) => (c.id === editingId ? normalized : c)));
        toast.success(`Updated coupon ${normalized.code}`);
      } else {
        setCoupons((prev) => [normalized, ...prev]);
        toast.success(`Created coupon ${normalized.code}`);
      }
      setModalOpen(false);
    } catch (err) {
      const msg = err?.message || 'Failed to save coupon.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id, code) => {
    if (!window.confirm(`Delete coupon "${code}"? This cannot be undone.`)) return;
    try {
      try {
        await apiClient.delete(`/coupons/${id}`);
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const { error: sbErr } = await supabase.from('coupons').delete().eq('id', id);
        if (sbErr) throw sbErr;
      }
      setCoupons((prev) => prev.filter((c) => c.id !== id));
      toast.success(`Deleted ${code}`);
    } catch (err) {
      toast.error(`Error deleting coupon: ${err.message || 'Unknown error'}`);
    }
  };

  const toggleStatus = async (id, currentStatus) => {
    const next = !currentStatus;
    try {
      try {
        await apiClient.patch(`/coupons/${id}`, { is_active: next });
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const { error: sbErr } = await supabase.from('coupons').update({ is_active: next }).eq('id', id);
        if (sbErr) throw sbErr;
      }
      setCoupons((prev) => prev.map((c) => (c.id === id ? { ...c, is_active: next } : c)));
      toast.success(next ? 'Coupon activated' : 'Coupon paused');
    } catch (err) {
      toast.error(`Error updating coupon: ${err.message || 'Unknown error'}`);
    }
  };

  const analytics = useMemo(() => {
    const active = coupons.filter((c) => c.is_active && (!c.expiry_date || new Date(c.expiry_date) > new Date())).length;
    const redemptions = coupons.reduce((sum, c) => sum + (Number(c.times_used) || 0), 0);
    const checkoutTrayCount = coupons.filter((c) => c.is_active && c.show_on_checkout).length;
    return { active, redemptions, checkoutTrayCount };
  }, [coupons]);

  const filteredCoupons = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return coupons;
    return coupons.filter(
      (c) =>
        (c.code || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
    );
  }, [coupons, search]);

  const fmtExpiry = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'No expiry');

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Smart Coupons & Offers"
        subtitle="Manage promo codes, checkout offer tray, first-order rules & free shipping."
        icon={Tag}
        actions={
          <>
            <button
              type="button"
              onClick={() => fetchCoupons(search, true)}
              className="sw-btn-secondary px-3"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 text-[#52645a] ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button type="button" onClick={openCreate} className="sw-btn-primary">
              <Plus className="w-4 h-4" /> Create Coupon
            </button>
          </>
        }
      />

      {/* Analytics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Active Coupons"
          value={analytics.active}
          subtext={`${coupons.length} total created`}
          icon={CheckCircle2}
          tone="brand"
        />
        <StatCard
          label="Total Redemptions"
          value={analytics.redemptions.toLocaleString('en-IN')}
          subtext="Across all promo codes"
          icon={Ticket}
          tone="info"
        />
        <StatCard
          label="Revenue Driven"
          value={`₹${revenueDriven.toLocaleString('en-IN')}`}
          subtext="Paid orders with coupon"
          icon={TrendingUp}
          tone="brand"
        />
        <StatCard
          label="Checkout Tray"
          value={analytics.checkoutTrayCount}
          subtext="Visible 1-click offers"
          icon={Sparkles}
          tone="amber"
        />
      </div>

      {/* Search */}
      <div className="flex gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#52645a]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && fetchCoupons(search)}
            placeholder="Search by code or description..."
            className="sw-input w-full pl-9 pr-3 py-2"
          />
        </div>
        <button type="button" onClick={() => fetchCoupons(search)} className="sw-btn-secondary">
          Refresh
        </button>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-xl text-sm border border-red-200">{error}</div>
      )}

      <div className="sw-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[920px]">
            <thead>
              <tr className="bg-[#f6f8f6] border-b border-[#e1ebe4] text-xs font-semibold uppercase tracking-wider text-[#52645a]">
                <th className="p-4">Code & Rules</th>
                <th className="p-4">Discount</th>
                <th className="p-4">Min Cart</th>
                <th className="p-4">Redemptions</th>
                <th className="p-4">Expiry</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1ebe4] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-[#52645a]">
                    Loading coupons...
                  </td>
                </tr>
              ) : filteredCoupons.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-[#52645a]">
                    <Tag className="w-8 h-8 mx-auto mb-2 text-[#52645a]/40" />
                    No coupons found. Click &ldquo;Create Coupon&rdquo; to add one.
                  </td>
                </tr>
              ) : (
                filteredCoupons.map((coupon) => {
                  const isExpired = coupon.expiry_date && new Date(coupon.expiry_date) < new Date();
                  return (
                    <tr key={coupon.id} className="hover:bg-[#f6f8f6]/70 transition-colors">
                      <td className="p-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-[#112018] bg-[#f6f8f6] px-2.5 py-0.5 rounded-md border border-[#e1ebe4]">
                            {coupon.code}
                          </span>
                          {coupon.show_on_checkout && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-[#fef6e7] text-amber-800 border border-amber-200">
                              <Sparkles className="w-2.5 h-2.5" /> Checkout Tray
                            </span>
                          )}
                          {coupon.first_order_only && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                              <UserCheck className="w-2.5 h-2.5" /> 1st Order
                            </span>
                          )}
                          {coupon.free_shipping && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                              <Truck className="w-2.5 h-2.5" /> Free Ship
                            </span>
                          )}
                        </div>
                        {coupon.description && (
                          <div className="text-xs text-[#52645a] mt-1">{coupon.description}</div>
                        )}
                      </td>

                      <td className="p-4">
                        <div className="font-bold text-[#112018]">
                          {coupon.discount_type === 'percentage'
                            ? `${Number(coupon.discount_value)}% OFF`
                            : `₹${Number(coupon.discount_value).toLocaleString('en-IN')} OFF`}
                        </div>
                        {coupon.discount_type === 'percentage' && coupon.max_discount != null && (
                          <div className="text-[11px] text-[#52645a]">
                            Cap: ₹{Number(coupon.max_discount).toLocaleString('en-IN')}
                          </div>
                        )}
                      </td>

                      <td className="p-4 text-[#52645a] font-medium">
                        ₹{Number(coupon.min_cart_value || 0).toLocaleString('en-IN')}
                      </td>

                      <td className="p-4">
                        <div className="font-semibold text-[#112018]">
                          {coupon.times_used || 0}
                          {coupon.usage_limit != null ? ` / ${coupon.usage_limit}` : ' / ∞'}
                        </div>
                        {coupon.per_user_limit != null && (
                          <div className="text-[11px] text-[#52645a]">Max {coupon.per_user_limit}/user</div>
                        )}
                      </td>

                      <td className="p-4 text-xs">
                        <span className={isExpired ? 'text-red-600 font-semibold' : 'text-[#52645a]'}>
                          {fmtExpiry(coupon.expiry_date)}
                          {isExpired && ' (Expired)'}
                        </span>
                      </td>

                      <td className="p-4">
                        <button
                          type="button"
                          onClick={() => toggleStatus(coupon.id, coupon.is_active)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-full border transition-colors ${
                            coupon.is_active
                              ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3] hover:bg-[#dcece3]'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {coupon.is_active ? 'Active' : 'Inactive'}
                        </button>
                      </td>

                      <td className="p-4 text-right space-x-1">
                        <button
                          type="button"
                          onClick={() => openEdit(coupon)}
                          className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors inline-flex"
                          title="Edit coupon"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(coupon.id, coupon.code)}
                          className="p-2 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors inline-flex"
                          title="Delete coupon"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#112018]/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl border border-[#e1ebe4] shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b border-[#e1ebe4] bg-[#f6f8f6]">
              <div>
                <h2 className="text-lg font-bold text-[#112018]">
                  {editingId ? 'Edit Smart Coupon' : 'Create Smart Coupon'}
                </h2>
                <p className="text-xs text-[#52645a]">Validated server-side at checkout; shown on storefront if toggled.</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#52645a] hover:text-[#112018] rounded-full hover:bg-[#e1ebe4]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Promo Code *</label>
                  <input
                    type="text"
                    name="code"
                    required
                    value={form.code}
                    onChange={handleChange}
                    className="sw-input w-full px-3 py-2 font-mono uppercase font-bold"
                    placeholder="e.g. ACHAAR20"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Expiry Date</label>
                  <input
                    type="datetime-local"
                    name="expiry_date"
                    value={form.expiry_date}
                    onChange={handleChange}
                    className="sw-input w-full px-3 py-2"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-[#112018]">Customer-Facing Description</label>
                <input
                  type="text"
                  name="description"
                  value={form.description}
                  onChange={handleChange}
                  placeholder="e.g. Flat 20% off on orders above ₹799 (up to ₹200)"
                  className="sw-input w-full px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Discount Type *</label>
                  <select name="discount_type" value={form.discount_type} onChange={handleChange} className="sw-input w-full px-3 py-2">
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount (₹)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">
                    Discount Value * {form.discount_type === 'percentage' ? '(%)' : '(₹)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    name="discount_value"
                    required
                    value={form.discount_value}
                    onChange={handleChange}
                    className="sw-input w-full px-3 py-2 font-bold"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Max Discount Cap (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    name="max_discount"
                    disabled={form.discount_type !== 'percentage'}
                    value={form.max_discount}
                    onChange={handleChange}
                    placeholder={form.discount_type === 'percentage' ? 'e.g. 200' : 'N/A for fixed'}
                    className="sw-input w-full px-3 py-2 disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Min Cart Value (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    name="min_cart_value"
                    value={form.min_cart_value}
                    onChange={handleChange}
                    className="sw-input w-full px-3 py-2"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Total Usage Limit</label>
                  <input
                    type="number"
                    min="1"
                    name="usage_limit"
                    value={form.usage_limit}
                    onChange={handleChange}
                    placeholder="Unlimited"
                    className="sw-input w-full px-3 py-2"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Per-User Limit</label>
                  <input
                    type="number"
                    min="1"
                    name="per_user_limit"
                    value={form.per_user_limit}
                    onChange={handleChange}
                    placeholder="Unlimited"
                    className="sw-input w-full px-3 py-2"
                  />
                </div>
              </div>

              {/* Smart Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <label className="flex items-start gap-3 p-3 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/50 cursor-pointer hover:border-[#0a5a32]">
                  <input
                    type="checkbox"
                    name="show_on_checkout"
                    checked={form.show_on_checkout}
                    onChange={handleChange}
                    className="mt-0.5 h-4 w-4 rounded accent-[#0a5a32]"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#112018] block">Show on Checkout Tray</span>
                    <span className="text-xs text-[#52645a]">Displays as a 1-click offer in Cart Drawer</span>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/50 cursor-pointer hover:border-[#0a5a32]">
                  <input
                    type="checkbox"
                    name="first_order_only"
                    checked={form.first_order_only}
                    onChange={handleChange}
                    className="mt-0.5 h-4 w-4 rounded accent-[#0a5a32]"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#112018] block">First Order Only</span>
                    <span className="text-xs text-[#52645a]">Restricts code to new customers</span>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/50 cursor-pointer hover:border-[#0a5a32]">
                  <input
                    type="checkbox"
                    name="free_shipping"
                    checked={form.free_shipping}
                    onChange={handleChange}
                    className="mt-0.5 h-4 w-4 rounded accent-[#0a5a32]"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#112018] block">Free Shipping</span>
                    <span className="text-xs text-[#52645a]">Waives flat shipping fee when applied</span>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/50 cursor-pointer hover:border-[#0a5a32]">
                  <input
                    type="checkbox"
                    name="is_active"
                    checked={form.is_active}
                    onChange={handleChange}
                    className="mt-0.5 h-4 w-4 rounded accent-[#0a5a32]"
                  />
                  <div>
                    <span className="text-sm font-bold text-[#112018] block">Coupon Active</span>
                    <span className="text-xs text-[#52645a]">Enable immediate redemption</span>
                  </div>
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-[#e1ebe4]">
                <button type="button" onClick={() => setModalOpen(false)} className="sw-btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="sw-btn-primary">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {editingId ? 'Save Changes' : 'Create Coupon'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
