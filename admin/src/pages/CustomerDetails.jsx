import { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { toast } from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { apiClient } from '../lib/apiClient';
import { sanitizeHtml } from '../lib/sanitize';
import TagPicker from '../components/ui/TagPicker';
import StatusBadge from '../components/ui/StatusBadge';
import {
  ArrowLeft,
  ShoppingBag,
  MapPin,
  Tag,
  Heart,
  MessageSquare,
  Mail,
  Zap,
  Truck,
  Phone,
  Loader2,
  X,
  Clock,
  AlertCircle,
} from 'lucide-react';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function phoneTail(phone) {
  const d = normalizeDigits(phone);
  return d.length >= 10 ? d.slice(-10) : d;
}

export default function CustomerDetails() {
  const { id } = useParams();
  const decodedKey = decodeURIComponent(id || '');
  const navigate = useNavigate();

  const [customer, setCustomer] = useState(null);
  const [orders, setOrders] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [couponsUsed, setCouponsUsed] = useState([]);
  const [favouriteProducts, setFavouriteProducts] = useState([]);
  const [whatsappMessages, setWhatsappMessages] = useState([]);
  const [emailLogs, setEmailLogs] = useState([]);
  const [automationRuns, setAutomationRuns] = useState([]);
  const [availableTags, setAvailableTags] = useState([]);
  const [assignedTagIds, setAssignedTagIds] = useState([]);
  const [chatId, setChatId] = useState(null);

  const [timelineFilter, setTimelineFilter] = useState('all'); // 'all' | 'whatsapp' | 'email'
  const [previewEmail, setPreviewEmail] = useState(null);
  const [savingTags, setSavingTags] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadTagsCatalog = useCallback(async () => {
    try {
      const res = await apiClient.get('/settings/tags');
      setAvailableTags(res?.data || []);
      return res?.data || [];
    } catch {
      try {
        const { data } = await supabase
          .from('customer_tags')
          .select('id, name, color, description, category')
          .order('name', { ascending: true });
        setAvailableTags(data || []);
        return data || [];
      } catch {
        return [];
      }
    }
  }, []);

  const loadViaSupabaseFallback = useCallback(async (key) => {
    let profile = null;
    let resolvedPhone = '';
    let resolvedEmail = '';

    if (UUID_REGEX.test(key)) {
      const { data } = await supabase.from('profiles').select('*').eq('id', key).maybeSingle();
      profile = data || null;
    } else if (key.startsWith('phone:')) {
      resolvedPhone = key.slice(6);
      const tail = phoneTail(resolvedPhone);
      if (tail) {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .ilike('phone', `%${tail}%`)
          .limit(1)
          .maybeSingle();
        profile = data || null;
      }
    } else if (key.startsWith('email:')) {
      resolvedEmail = key.slice(6).toLowerCase();
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .ilike('email', resolvedEmail)
        .limit(1)
        .maybeSingle();
      profile = data || null;
    }

    const profileId = profile?.id || null;
    if (profile?.phone) resolvedPhone = profile.phone;
    if (profile?.email) resolvedEmail = profile.email;

    // Fetch Orders
    let customerOrders;
    if (profileId) {
      const { data } = await supabase
        .from('orders')
        .select('*')
        .eq('customer_id', profileId)
        .order('created_at', { ascending: false });
      customerOrders = data || [];
    } else {
      const { data } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(120);
      const tail = phoneTail(resolvedPhone);
      customerOrders = (data || []).filter((o) => {
        const ship = o.shipping_details || {};
        const oPhone = phoneTail(ship.phone || ship.mobile || ship.contact);
        const oEmail = String(ship.email || '').trim().toLowerCase();
        return (tail && oPhone === tail) || (resolvedEmail && oEmail === resolvedEmail);
      });
    }

    // Fetch WhatsApp Chat + Messages
    let chatRow = null;
    if (profileId) {
      const { data } = await supabase
        .from('whatsapp_chats')
        .select('*')
        .eq('customer_id', profileId)
        .limit(1)
        .maybeSingle();
      chatRow = data || null;
    }
    if (!chatRow && resolvedPhone) {
      const tail = phoneTail(resolvedPhone);
      if (tail) {
        const { data } = await supabase
          .from('whatsapp_chats')
          .select('*')
          .ilike('phone', `%${tail}%`)
          .limit(1)
          .maybeSingle();
        chatRow = data || null;
      }
    }

    let waMsgs = [];
    if (chatRow?.id) {
      const { data } = await supabase
        .from('whatsapp_messages')
        .select('*')
        .eq('chat_id', chatRow.id)
        .order('created_at', { ascending: false })
        .limit(100);
      waMsgs = data || [];
    }

    // Fetch Email / Communication Logs & Automation Runs & Addresses & Coupons
    let commRows = [];
    let runsRows = [];
    let addrRows = [];
    let couponRows = [];

    if (profileId) {
      const [commRes, runsRes, addrRes, couponRes] = await Promise.all([
        supabase
          .from('communication_logs')
          .select('*')
          .eq('customer_id', profileId)
          .order('sent_at', { ascending: false })
          .limit(100),
        supabase
          .from('automation_runs')
          .select('*, automations(id, name, trigger_event)')
          .eq('customer_id', profileId)
          .order('started_at', { ascending: false })
          .limit(30),
        supabase.from('addresses').select('*').eq('customer_id', profileId),
        supabase
          .from('coupon_usage')
          .select('*, coupons(code, discount_type, discount_value)')
          .eq('customer_id', profileId)
          .order('used_at', { ascending: false }),
      ]);
      commRows = commRes.data || [];
      runsRows = runsRes.data || [];
      addrRows = addrRes.data || [];
      couponRows = couponRes.data || [];
    }

    // Favourite Products
    const orderIds = customerOrders.map((o) => o.id);
    let favs = [];
    if (orderIds.length > 0) {
      const { data: items } = await supabase
        .from('order_items')
        .select('product_name, quantity')
        .in('order_id', orderIds);
      const map = {};
      for (const item of items || []) {
        map[item.product_name] = (map[item.product_name] || 0) + (item.quantity || 0);
      }
      favs = Object.entries(map)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, quantity]) => ({ name, quantity }));
    }

    // Tags
    const tagSet = new Set();
    const entityIds = [key, profileId].filter(Boolean).map(String);
    try {
      const { data: etRows } = await supabase
        .from('entity_tag_assignments')
        .select('tag_id')
        .eq('entity_type', 'contact')
        .in('entity_id', entityIds);
      for (const r of etRows || []) tagSet.add(String(r.tag_id));

      if (chatRow?.id) {
        const { data: chatTagRows } = await supabase
          .from('entity_tag_assignments')
          .select('tag_id')
          .eq('entity_type', 'chat')
          .eq('entity_id', String(chatRow.id));
        for (const r of chatTagRows || []) tagSet.add(String(r.tag_id));
      }
    } catch {
      // Optional
    }
    if (profileId) {
      try {
        const { data: ctRows } = await supabase
          .from('customer_tag_assignments')
          .select('tag_id')
          .eq('customer_id', profileId);
        for (const r of ctRows || []) tagSet.add(String(r.tag_id));
      } catch {
        // Optional
      }
    }

    const firstOrderWithShip = customerOrders.find((o) => o.shipping_details);
    const ship = firstOrderWithShip?.shipping_details || {};

    const synthesized = profile
      ? { ...profile, source: 'Registered' }
      : {
          id: null,
          name:
            chatRow?.display_name ||
            ship.name ||
            ship.full_name ||
            resolvedEmail ||
            resolvedPhone ||
            'Contact',
          email: resolvedEmail || chatRow?.email || ship.email || '',
          phone: resolvedPhone || chatRow?.phone || ship.phone || '',
          created_at:
            chatRow?.created_at ||
            customerOrders[customerOrders.length - 1]?.created_at ||
            null,
          source: customerOrders.length > 0 ? 'Guest Order' : 'WhatsApp',
        };

    return {
      customer: synthesized,
      orders: customerOrders,
      addresses: addrRows,
      couponsUsed: couponRows,
      favouriteProducts: favs,
      whatsappMessages: waMsgs,
      emailLogs: commRows.filter((r) => String(r.channel || '').toLowerCase() === 'email'),
      automationRuns: runsRows,
      assignedTagIds: Array.from(tagSet),
      chatId: chatRow?.id || null,
    };
  }, []);

  const loadDossier = useCallback(async () => {
    setLoading(true);
    try {
      await loadTagsCatalog();
      try {
        const res = await apiClient.get(`/contacts/${encodeURIComponent(decodedKey)}`);
        const d = res?.data || res;
        if (d && (d.customer || d.profile || d.contact)) {
          const c = d.customer || d.profile || d.contact;
          setCustomer({ ...c, source: d.source || c.source || (c.id ? 'Registered' : 'Guest Order') });
          setOrders(d.orders || []);
          setAddresses(d.addresses || []);
          setCouponsUsed(d.couponsUsed || d.coupons_used || []);
          setFavouriteProducts(d.favouriteProducts || d.favourite_products || []);
          setWhatsappMessages(d.whatsappMessages || d.whatsapp_messages || []);
          setEmailLogs(d.emailLogs || d.communication_logs || []);
          setAutomationRuns(d.automationRuns || d.automation_runs || []);
          setAssignedTagIds((d.tags || []).map((t) => String(t.id || t)));
          setChatId(d.chat_id || d.chat?.id || null);
          setLoading(false);
          return;
        }
      } catch (err) {
        if (err.status !== 404 && err.status !== 0) {
          throw err;
        }
      }

      const fallback = await loadViaSupabaseFallback(decodedKey);
      setCustomer(fallback.customer);
      setOrders(fallback.orders);
      setAddresses(fallback.addresses);
      setCouponsUsed(fallback.couponsUsed);
      setFavouriteProducts(fallback.favouriteProducts);
      setWhatsappMessages(fallback.whatsappMessages);
      setEmailLogs(fallback.emailLogs);
      setAutomationRuns(fallback.automationRuns);
      setAssignedTagIds(fallback.assignedTagIds);
      setChatId(fallback.chatId);
    } catch (err) {
      console.error('Error loading contact dossier:', err);
      toast.error(err.message || 'Failed to load contact dossier');
    } finally {
      setLoading(false);
    }
  }, [decodedKey, loadTagsCatalog, loadViaSupabaseFallback]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadDossier();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadDossier]);

  const stats = useMemo(() => {
    const paidOrders = orders.filter(
      (o) =>
        o.payment_status === 'Paid' ||
        ['Paid', 'Confirmed', 'Processing', 'Shipped', 'Delivered'].includes(o.status)
    );
    const totalSpend = paidOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
    const avgOrderValue = paidOrders.length > 0 ? totalSpend / paidOrders.length : 0;
    const cancelledOrders = orders.filter((o) => (o.order_status || o.status) === 'Cancelled');
    const refundedOrders = orders.filter((o) => (o.order_status || o.status) === 'Refunded');
    const firstOrder = orders.length > 0 ? orders[orders.length - 1] : null;
    const lastOrder = orders.length > 0 ? orders[0] : null;

    return {
      totalOrders: orders.length,
      totalSpend,
      avgOrderValue,
      firstOrderDate: firstOrder?.created_at,
      lastOrderDate: lastOrder?.created_at,
      cancellations: cancelledOrders.length,
      refunds: refundedOrders.length,
    };
  }, [orders]);

  const timeline = useMemo(() => {
    const waItems =
      timelineFilter === 'email'
        ? []
        : whatsappMessages.map((m) => ({
            id: `wa-${m.id}`,
            channel: 'whatsapp',
            ts: m.created_at,
            direction: m.direction,
            text: m.caption || m.message || m.message_body || `[${m.message_type || 'message'}]`,
            status: m.status,
          }));
    const emItems =
      timelineFilter === 'whatsapp'
        ? []
        : emailLogs.map((e) => ({
            id: `em-${e.id}`,
            channel: 'email',
            ts: e.sent_at || e.created_at,
            subject: e.subject || e.template_name || 'Email Notification',
            status: e.status || 'Sent',
            html: e.body_html || e.html_content || e.metadata?.html || '',
            text: e.body_text || e.message || e.error_message || '',
          }));
    return [...waItems, ...emItems].sort((a, b) => new Date(b.ts) - new Date(a.ts));
  }, [whatsappMessages, emailLogs, timelineFilter]);

  const handleTagChange = async (nextIds) => {
    if (savingTags) return;
    const prevSet = new Set(assignedTagIds.map(String));
    const nextSet = new Set(nextIds.map(String));
    const added = nextIds.filter((tid) => !prevSet.has(String(tid)));
    const removed = assignedTagIds.filter((tid) => !nextSet.has(String(tid)));

    setAssignedTagIds(nextIds.map(String));
    setSavingTags(true);

    try {
      for (const tagId of added) {
        try {
          await apiClient.post(`/contacts/${encodeURIComponent(decodedKey)}/tags`, { tag_id: tagId });
        } catch (err) {
          if (err.status === 404) {
            await supabase.from('entity_tag_assignments').upsert(
              { tag_id: tagId, entity_type: 'contact', entity_id: decodedKey, source: 'manual' },
              { onConflict: 'tag_id,entity_type,entity_id' }
            );
            if (chatId) {
              await supabase.from('entity_tag_assignments').upsert(
                { tag_id: tagId, entity_type: 'chat', entity_id: String(chatId), source: 'manual' },
                { onConflict: 'tag_id,entity_type,entity_id' }
              );
            }
          } else {
            throw err;
          }
        }
      }

      for (const tagId of removed) {
        try {
          await apiClient.delete(`/contacts/${encodeURIComponent(decodedKey)}/tags/${tagId}`);
        } catch (err) {
          if (err.status === 404) {
            await supabase
              .from('entity_tag_assignments')
              .delete()
              .eq('entity_type', 'contact')
              .eq('entity_id', decodedKey)
              .eq('tag_id', tagId);
            if (customer?.id) {
              await supabase
                .from('customer_tag_assignments')
                .delete()
                .eq('customer_id', customer.id)
                .eq('tag_id', tagId);
            }
          } else {
            throw err;
          }
        }
      }
    } catch (err) {
      toast.error(err.message || 'Failed to update tags');
      setAssignedTagIds(Array.from(prevSet));
    } finally {
      setSavingTags(false);
    }
  };

  const handleCreateTag = async (name, color) => {
    try {
      let created = null;
      try {
        const res = await apiClient.post('/settings/tags', { name, color, category: 'general' });
        created = res?.data;
      } catch (err) {
        if (err.status === 404) {
          const { data, error } = await supabase
            .from('customer_tags')
            .insert({ name, color, category: 'general' })
            .select('*')
            .single();
          if (error) throw error;
          created = data;
        } else {
          throw err;
        }
      }
      await loadTagsCatalog();
      toast.success(`Created tag "${name}"`);
      return created;
    } catch (err) {
      toast.error(err.message || 'Failed to create tag');
      return null;
    }
  };

  if (loading) {
    return (
      <div className="p-12 flex flex-col items-center justify-center text-[#52645a]">
        <Loader2 className="w-7 h-7 animate-spin text-[#0a5a32] mb-2" />
        <p className="text-sm font-medium">Loading 360° Contact Dossier...</p>
      </div>
    );
  }

  if (!customer) {
    return <div className="p-8 text-center text-[#52645a]">Contact not found.</div>;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/customers')}
            className="p-2 rounded-lg border border-[#e1ebe4] bg-white text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-[#112018] truncate">{customer.name}</h1>
              <StatusBadge
                tone={
                  customer.source === 'Registered'
                    ? 'brand'
                    : customer.source === 'Guest Order'
                    ? 'info'
                    : 'warning'
                }
                label={customer.source || 'Contact'}
                dot
              />
            </div>
            <p className="text-sm text-[#52645a] flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
              {customer.phone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5" /> {customer.phone}
                </span>
              )}
              {customer.email && (
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5" /> {customer.email}
                </span>
              )}
            </p>
          </div>
        </div>

        {customer.phone && (
          <button
            type="button"
            onClick={() => navigate(`/inbox?phone=${encodeURIComponent(customer.phone)}`)}
            className="sw-btn-primary shrink-0"
          >
            <MessageSquare className="w-4 h-4" />
            Open in Inbox
          </button>
        )}
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Total Orders', value: stats.totalOrders },
          { label: 'Lifetime Value', value: `₹${Number(stats.totalSpend || 0).toLocaleString('en-IN')}` },
          { label: 'Avg Order Value', value: `₹${Math.round(stats.avgOrderValue || 0).toLocaleString('en-IN')}` },
          { label: 'Cancellations', value: stats.cancellations || 0 },
          { label: 'Refunds', value: stats.refunds || 0 },
          { label: 'Coupons Used', value: couponsUsed.length },
        ].map((s, i) => (
          <div key={i} className="sw-card p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#52645a]">{s.label}</p>
            <p className="text-xl font-bold text-[#112018] mt-1">{s.value}</p>
          </div>
        ))}
      </div>

      {/* Tags & Lifecycle Dates */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 sw-card p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 w-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#52645a] flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-[#0a5a32]" /> Assigned Tags
              </span>
              {savingTags && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0a5a32]" />}
            </div>
            <TagPicker
              availableTags={availableTags}
              selectedTagIds={assignedTagIds}
              onChange={handleTagChange}
              onCreateTag={handleCreateTag}
              placeholder="Assign tag…"
            />
          </div>
        </div>

        <div className="sw-card p-4 flex flex-col justify-center gap-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-[#52645a]">First Order:</span>
            <span className="font-semibold text-[#112018]">
              {stats.firstOrderDate ? format(new Date(stats.firstOrderDate), 'dd MMM yyyy') : 'N/A'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#52645a]">Last Order:</span>
            <span className="font-semibold text-[#112018]">
              {stats.lastOrderDate ? format(new Date(stats.lastOrderDate), 'dd MMM yyyy') : 'N/A'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#52645a]">Member Since:</span>
            <span className="font-semibold text-[#112018]">
              {customer.created_at ? format(new Date(customer.created_at), 'dd MMM yyyy') : 'N/A'}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Order History + Omnichannel Timeline */}
        <div className="lg:col-span-2 space-y-6">
          {/* Order History */}
          <div className="sw-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#e1ebe4] flex items-center gap-2 bg-[#f6f8f6]">
              <ShoppingBag className="w-5 h-5 text-[#0a5a32]" />
              <h2 className="font-bold text-[#112018]">Order History ({orders.length})</h2>
            </div>
            <div className="divide-y divide-[#e1ebe4]">
              {orders.length === 0 ? (
                <div className="p-6 text-center text-[#52645a] text-sm">No orders yet.</div>
              ) : (
                orders.map((order) => (
                  <div
                    key={order.id}
                    className="p-4 hover:bg-[#f6f8f6] cursor-pointer flex items-center justify-between gap-4 transition-colors"
                    onClick={() => navigate(`/orders/${order.id}`)}
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-semibold text-[#112018] truncate">
                        {order.id}
                      </p>
                      <p className="text-xs text-[#52645a] mt-0.5">
                        {format(new Date(order.created_at), 'dd MMM yyyy, hh:mm a')}
                      </p>
                      {order.tracking_number && (
                        <p className="inline-flex items-center gap-1 text-[11px] font-mono text-[#0369a1] mt-1">
                          <Truck className="w-3 h-3" /> AWB: {order.tracking_number}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-bold text-[#112018]">
                        ₹{Number(order.total || 0).toLocaleString('en-IN')}
                      </p>
                      <StatusBadge
                        tone={
                          (order.order_status || order.status) === 'Delivered'
                            ? 'brand'
                            : (order.order_status || order.status) === 'Cancelled'
                            ? 'danger'
                            : 'info'
                        }
                        label={order.order_status || order.status}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Omnichannel WhatsApp + Email Activity Timeline */}
          <div className="sw-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#e1ebe4] flex flex-wrap items-center justify-between gap-3 bg-[#f6f8f6]">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[#0a5a32]" />
                <h2 className="font-bold text-[#112018]">
                  WhatsApp &amp; Email Activity ({timeline.length})
                </h2>
              </div>
              <div className="inline-flex items-center gap-1 bg-white p-1 rounded-lg border border-[#e1ebe4]">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'whatsapp', label: 'WhatsApp' },
                  { id: 'email', label: 'Email' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTimelineFilter(t.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                      timelineFilter === t.id
                        ? 'bg-[#0a5a32] text-white'
                        : 'text-[#52645a] hover:text-[#112018]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[#e1ebe4] max-h-[420px] overflow-y-auto">
              {timeline.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#52645a]">
                  No WhatsApp or Email communication recorded yet.
                </div>
              ) : (
                timeline.map((item) => (
                  <div key={item.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${
                          item.channel === 'whatsapp'
                            ? 'bg-[#eaf3ee] border-[#cbe0d3] text-[#0a5a32]'
                            : 'bg-sky-50 border-sky-200 text-sky-700'
                        }`}
                      >
                        {item.channel === 'whatsapp' ? (
                          <MessageSquare className="w-4 h-4" />
                        ) : (
                          <Mail className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[#112018]">
                            {item.channel === 'whatsapp'
                              ? item.direction === 'inbound'
                                ? 'WhatsApp Inbound'
                                : 'WhatsApp Outbound'
                              : item.subject}
                          </span>
                          <StatusBadge
                            tone={
                              item.status === 'failed' || item.status === 'Failed'
                                ? 'danger'
                                : item.status === 'read' || item.status === 'Read'
                                ? 'info'
                                : 'brand'
                            }
                            label={item.status || 'Sent'}
                          />
                        </div>
                        <p className="text-xs text-[#52645a] mt-1 line-clamp-2 whitespace-pre-wrap">
                          {item.text || '—'}
                        </p>
                        {item.html && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewEmail({
                                subject: item.subject,
                                html: sanitizeHtml(item.html),
                              })
                            }
                            className="text-[11px] font-semibold text-[#0a5a32] hover:underline mt-1"
                          >
                            View Email HTML
                          </button>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] text-[#52645a] whitespace-nowrap shrink-0">
                      {item.ts ? format(new Date(item.ts), 'dd MMM, hh:mm a') : '—'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Sidebar */}
        <div className="space-y-6">
          {/* Active Automation Runs */}
          <div className="sw-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#e1ebe4] flex items-center gap-2 bg-[#f6f8f6]">
              <Zap className="w-5 h-5 text-[#0a5a32]" />
              <h2 className="font-bold text-[#112018]">
                Automation Runs ({automationRuns.length})
              </h2>
            </div>
            <div className="p-4 space-y-2.5 max-h-72 overflow-y-auto">
              {automationRuns.length === 0 ? (
                <p className="text-sm text-[#52645a]">No workflow runs for this contact.</p>
              ) : (
                automationRuns.map((run) => (
                  <div
                    key={run.id}
                    className="p-3 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#112018] truncate">
                        {run.automations?.name || `Workflow #${String(run.automation_id).slice(0, 6)}`}
                      </span>
                      <StatusBadge
                        tone={
                          run.status === 'completed'
                            ? 'success'
                            : run.status === 'running' || run.status === 'waiting'
                            ? 'info'
                            : 'danger'
                        }
                        label={run.status}
                        dot
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#52645a]">
                      <span className="font-mono">Step {run.current_step_order || 1}</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {run.started_at ? format(new Date(run.started_at), 'dd MMM, HH:mm') : '—'}
                      </span>
                    </div>
                    {run.error_message && (
                      <p className="text-[11px] text-red-700 flex items-center gap-1 font-mono">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        {run.error_message}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Favourite Products */}
          <div className="sw-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#e1ebe4] flex items-center gap-2 bg-[#f6f8f6]">
              <Heart className="w-5 h-5 text-[#0a5a32]" />
              <h2 className="font-bold text-[#112018]">Favourite Products</h2>
            </div>
            <div className="p-4 space-y-3">
              {favouriteProducts.length === 0 ? (
                <p className="text-sm text-[#52645a]">No data yet.</p>
              ) : (
                favouriteProducts.map((p, i) => (
                  <div key={i} className="flex justify-between text-sm">
                    <span className="text-[#112018]">{p.name}</span>
                    <span className="font-semibold text-[#0a5a32]">{p.quantity} units</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Coupons Used */}
          <div className="sw-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#e1ebe4] flex items-center gap-2 bg-[#f6f8f6]">
              <Tag className="w-5 h-5 text-[#0a5a32]" />
              <h2 className="font-bold text-[#112018]">Coupons Used ({couponsUsed.length})</h2>
            </div>
            <div className="p-4 space-y-3">
              {couponsUsed.length === 0 ? (
                <p className="text-sm text-[#52645a]">No coupons used.</p>
              ) : (
                couponsUsed.map((c, i) => (
                  <div key={i} className="flex justify-between text-sm">
                    <span className="font-mono font-semibold text-[#112018]">
                      {c.coupons?.code || 'Unknown'}
                    </span>
                    <span className="font-semibold text-[#0a5a32]">−₹{c.discount_amount}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Saved Addresses */}
          <div className="sw-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#e1ebe4] flex items-center gap-2 bg-[#f6f8f6]">
              <MapPin className="w-5 h-5 text-[#0a5a32]" />
              <h2 className="font-bold text-[#112018]">Addresses ({addresses.length})</h2>
            </div>
            <div className="p-4 space-y-3">
              {addresses.length === 0 ? (
                <p className="text-sm text-[#52645a]">No saved addresses.</p>
              ) : (
                addresses.map((addr, i) => (
                  <div
                    key={i}
                    className="text-sm text-[#52645a] p-3 bg-[#f6f8f6] border border-[#e1ebe4] rounded-xl"
                  >
                    <p className="font-semibold text-[#112018]">
                      {addr.full_name}{' '}
                      {addr.is_default && (
                        <span className="text-[11px] bg-[#0a5a32] text-white px-2 py-0.5 rounded-full ml-1">
                          Default
                        </span>
                      )}
                    </p>
                    <p>{[addr.house_number, addr.street, addr.area].filter(Boolean).join(', ')}</p>
                    <p>{[addr.city, addr.state, addr.pin_code].filter(Boolean).join(', ')}</p>
                    <p className="text-[#52645a]/80 text-xs mt-1">{addr.phone}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sandboxed Email HTML Modal */}
      {previewEmail && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setPreviewEmail(null)}
        >
          <div
            className="bg-white rounded-xl border border-[#e1ebe4] shadow-xl w-full max-w-2xl h-[75vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[#e1ebe4] flex items-center justify-between bg-[#f6f8f6]">
              <h3 className="font-bold text-sm text-[#112018] truncate">{previewEmail.subject}</h3>
              <button
                type="button"
                onClick={() => setPreviewEmail(null)}
                className="text-[#52645a] hover:text-[#112018]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <iframe
              sandbox=""
              title={previewEmail.subject}
              srcDoc={previewEmail.html}
              className="flex-1 w-full bg-white border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
