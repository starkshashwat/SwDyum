import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { supabase } from '../../lib/supabase';
import { apiClient } from '../../lib/apiClient';
import TagPicker from '../../components/ui/TagPicker';
import StatusBadge from '../../components/ui/StatusBadge';
import {
  User,
  Phone,
  Mail,
  ShoppingBag,
  Truck,
  Tag,
  Plus,
  MessageSquare,
  Loader2,
  Save,
  FileText,
  Ticket,
  Zap,
  ExternalLink,
  X,
  IndianRupee,
  CheckCircle2,
} from 'lucide-react';

function isSessionOpen(chat) {
  if (!chat?.last_inbound_at) return false;
  const diff = Date.now() - new Date(chat.last_inbound_at).getTime();
  return diff >= 0 && diff < 24 * 60 * 60 * 1000;
}

function buildManualEventId(wfId, customerId) {
  return `manual_${wfId}_${customerId}_${Date.now()}`;
}

function getOrderTone(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'delivered') return 'brand';
  if (s === 'shipped' || s === 'out for delivery') return 'info';
  if (s === 'cancelled' || s === 'refunded' || s === 'failed') return 'danger';
  if (s === 'pending') return 'warning';
  return 'success';
}

export default function CustomerContext({
  activeChat,
  contactInfo,
  availableTags = [],
  onRefreshTags,
  onUpdateChat,
  onSendWhatsAppText,
  onSendEmail,
  onTriggerTemplate,
  sending = false,
}) {
  const [notes, setNotes] = useState([]);
  const [newNote, setNewNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [updatingChat, setUpdatingChat] = useState(false);

  // Chat controls
  const [status, setStatus] = useState('New');
  const [priority, setPriority] = useState('Normal');

  // Assigned tag IDs for this chat
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [savingTags, setSavingTags] = useState(false);

  // Quick Action modals/drawers
  const [couponPickerOpen, setCouponPickerOpen] = useState(false);
  const [coupons, setCoupons] = useState([]);
  const [loadingCoupons, setLoadingCoupons] = useState(false);
  const [workflowPickerOpen, setWorkflowPickerOpen] = useState(false);
  const [workflows, setWorkflows] = useState([]);
  const [loadingWorkflows, setLoadingWorkflows] = useState(false);
  const [actionBusy, setActionBusy] = useState('');

  // Recent shipments / AWB map
  const [shipmentsByOrder, setShipmentsByOrder] = useState({});

  const activeChatId = activeChat?.id;
  const orders = useMemo(() => contactInfo?.orders || [], [contactInfo?.orders]);

  const fetchChatTags = useCallback(async (chat) => {
    if (!chat?.id) return;
    try {
      const { data, error } = await supabase
        .from('entity_tag_assignments')
        .select('tag_id')
        .eq('entity_type', 'chat')
        .eq('entity_id', String(chat.id));

      if (!error && data) {
        setSelectedTagIds(data.map((r) => String(r.tag_id)));
        return;
      }
    } catch {
      // fallback below
    }

    // Fallback: match chat.tags names against availableTags
    const names = new Set((chat.tags || []).map((n) => String(n).toLowerCase()));
    const matched = availableTags
      .filter((t) => names.has(String(t.name).toLowerCase()))
      .map((t) => String(t.id));
    setSelectedTagIds(matched);
  }, [availableTags]);

  const fetchNotes = useCallback(async (chatId) => {
    if (!chatId) return;
    try {
      const { data } = await supabase
        .from('whatsapp_notes')
        .select('*, created_by(name)')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: false });
      setNotes(data || []);
    } catch (err) {
      console.error('Error fetching notes:', err);
    }
  }, []);

  useEffect(() => {
    if (!activeChatId || !activeChat) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setStatus(activeChat.status || 'New');
      setPriority(activeChat.priority || 'Normal');
      setCouponPickerOpen(false);
      setWorkflowPickerOpen(false);
      fetchNotes(activeChatId);
      fetchChatTags(activeChat);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChatId]);

  // Fetch shipments AWB details for recent orders
  useEffect(() => {
    const orderIds = orders.slice(0, 5).map((o) => o.id);
    if (orderIds.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase
          .from('shipments')
          .select('order_id, awb_number, courier_name, status')
          .in('order_id', orderIds);
        if (cancelled || !data) return;
        const map = {};
        for (const s of data) {
          if (!map[s.order_id]) map[s.order_id] = s;
        }
        setShipmentsByOrder(map);
      } catch {
        // Optional shipments table
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orders]);

  const handleTagChange = async (nextIds) => {
    if (!activeChat?.id || savingTags) return;
    const prevSet = new Set(selectedTagIds.map(String));
    const nextSet = new Set(nextIds.map(String));
    const added = nextIds.filter((id) => !prevSet.has(String(id)));
    const removed = selectedTagIds.filter((id) => !nextSet.has(String(id)));

    setSelectedTagIds(nextIds.map(String));
    setSavingTags(true);

    try {
      for (const tagId of added) {
        try {
          await apiClient.post(`/contacts/chat/${activeChat.id}/tags`, { tag_id: tagId });
        } catch (err) {
          if (err.status === 404) {
            await supabase.from('entity_tag_assignments').upsert(
              { tag_id: tagId, entity_type: 'chat', entity_id: String(activeChat.id), source: 'manual' },
              { onConflict: 'tag_id,entity_type,entity_id' }
            );
          } else {
            throw err;
          }
        }
      }
      for (const tagId of removed) {
        try {
          await apiClient.delete(`/contacts/chat/${activeChat.id}/tags/${tagId}`);
        } catch (err) {
          if (err.status === 404) {
            await supabase
              .from('entity_tag_assignments')
              .delete()
              .eq('entity_type', 'chat')
              .eq('entity_id', String(activeChat.id))
              .eq('tag_id', tagId);
          } else {
            throw err;
          }
        }
      }

      const resolvedTags = availableTags.filter((t) => nextSet.has(String(t.id)));
      const tagNames = resolvedTags.map((t) => t.name);
      await supabase.from('whatsapp_chats').update({ tags: tagNames }).eq('id', activeChat.id);
      onUpdateChat?.(activeChat.id, { tags: tagNames, resolvedTags });
    } catch (err) {
      toast.error(err.message || 'Failed to update chat tags');
      setSelectedTagIds(Array.from(prevSet));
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
      await onRefreshTags?.();
      toast.success(`Created tag "${name}"`);
      return created;
    } catch (err) {
      toast.error(err.message || 'Failed to create tag');
      return null;
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim() || !activeChat?.id) return;
    setSavingNote(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from('whatsapp_notes')
        .insert({
          chat_id: activeChat.id,
          body: newNote.trim(),
          created_by: userData?.user?.id || null,
        })
        .select('*, created_by(name)')
        .single();
      if (error) throw error;
      setNotes((prev) => [data, ...prev]);
      setNewNote('');
      toast.success('Internal note added');
    } catch (err) {
      toast.error('Failed to add note: ' + err.message);
    } finally {
      setSavingNote(false);
    }
  };

  const handleUpdateChatProps = async () => {
    if (!activeChat?.id) return;
    setUpdatingChat(true);
    try {
      const updates = { status, priority };
      const { error } = await supabase
        .from('whatsapp_chats')
        .update(updates)
        .eq('id', activeChat.id);
      if (error) throw error;
      onUpdateChat?.(activeChat.id, updates);
      toast.success('Chat properties saved');
    } catch (err) {
      toast.error('Failed to update chat: ' + err.message);
    } finally {
      setUpdatingChat(false);
    }
  };

  // 1-Click Action: Send Latest Invoice
  const handleSendLatestInvoice = async () => {
    const latest = orders[0];
    if (!latest) {
      toast.error('No orders found for this contact');
      return;
    }
    setActionBusy('invoice');
    try {
      const { data: inv } = await supabase
        .from('invoices')
        .select('invoice_number, total_amount, order_id')
        .eq('order_id', latest.id)
        .maybeSingle();

      const invLabel = inv?.invoice_number || `INV-${String(latest.id).slice(0, 8).toUpperCase()}`;
      const amount = Number(inv?.total_amount ?? latest.total ?? 0).toLocaleString('en-IN');
      const link = `https://swadyum.store/orders/${latest.id}`;
      const msg = `Namaste ${contactInfo?.contactName || 'Customer'}! Here is your Swadyum invoice (${invLabel}) for ₹${amount}: ${link}`;

      if (isSessionOpen(activeChat)) {
        await onSendWhatsAppText?.(msg);
      } else if (contactInfo?.contactEmail) {
        await onSendEmail?.({
          to: contactInfo.contactEmail,
          subject: `Your Swadyum Tax Invoice (${invLabel})`,
          text: msg,
          html: `<p>${msg}</p>`,
        });
      } else {
        toast('24h WhatsApp session expired — pick an approved template to send.', { icon: 'ℹ️' });
        onTriggerTemplate?.();
      }
    } catch (err) {
      toast.error(err.message || 'Could not send invoice');
    } finally {
      setActionBusy('');
    }
  };

  // 1-Click Action: Send Tracking Link
  const handleSendTrackingLink = async () => {
    const trackedOrder = orders.find((o) => o.tracking_number || shipmentsByOrder[o.id]?.awb_number) || orders[0];
    if (!trackedOrder) {
      toast.error('No orders found for this contact');
      return;
    }
    const awb = trackedOrder.tracking_number || shipmentsByOrder[trackedOrder.id]?.awb_number;
    const trackUrl = awb
      ? `https://swadyum.store/track?awb=${encodeURIComponent(awb)}`
      : `https://swadyum.store/orders/${trackedOrder.id}`;
    const msg = awb
      ? `Namaste ${contactInfo?.contactName || 'Customer'}! Track your Swadyum pickle order (AWB: ${awb}) live here: ${trackUrl}`
      : `Namaste ${contactInfo?.contactName || 'Customer'}! Check your Swadyum order status here: ${trackUrl}`;

    setActionBusy('tracking');
    try {
      if (isSessionOpen(activeChat)) {
        await onSendWhatsAppText?.(msg);
      } else {
        toast('24h WhatsApp window closed — opening approved templates.', { icon: 'ℹ️' });
        onTriggerTemplate?.();
      }
    } finally {
      setActionBusy('');
    }
  };

  // 1-Click Action: Open Coupon Picker
  const openCouponPicker = async () => {
    setCouponPickerOpen((v) => !v);
    setWorkflowPickerOpen(false);
    if (coupons.length > 0) return;
    setLoadingCoupons(true);
    try {
      const { data } = await supabase
        .from('coupons')
        .select('id, code, discount_type, discount_value, is_active')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(12);
      setCoupons(data || []);
    } catch {
      setCoupons([]);
    } finally {
      setLoadingCoupons(false);
    }
  };

  const dispatchCoupon = async (coupon) => {
    const offLabel =
      coupon.discount_type === 'percentage'
        ? `${coupon.discount_value}% OFF`
        : `₹${coupon.discount_value} OFF`;
    const msg = `Namaste ${contactInfo?.contactName || 'Customer'}! Enjoy ${offLabel} on authentic Bihari pickles at swadyum.store with code *${coupon.code}*.`;
    setActionBusy('coupon');
    try {
      if (isSessionOpen(activeChat)) {
        await onSendWhatsAppText?.(msg);
        setCouponPickerOpen(false);
      } else if (contactInfo?.contactEmail) {
        const ok = await onSendEmail?.({
          to: contactInfo.contactEmail,
          subject: `A special Swadyum treat for you: ${coupon.code} (${offLabel})`,
          text: msg,
          html: `<p>${msg}</p>`,
        });
        if (ok) setCouponPickerOpen(false);
      } else {
        toast('24h window closed & no email on file — send an approved template.', { icon: 'ℹ️' });
        onTriggerTemplate?.();
      }
    } finally {
      setActionBusy('');
    }
  };

  // 1-Click Action: Open Workflow Picker
  const openWorkflowPicker = async () => {
    setWorkflowPickerOpen((v) => !v);
    setCouponPickerOpen(false);
    if (workflows.length > 0) return;
    setLoadingWorkflows(true);
    try {
      const res = await apiClient.get('/automations');
      setWorkflows((res?.data || []).filter((w) => w.status === 'Active'));
    } catch {
      const { data } = await supabase
        .from('automations')
        .select('id, name, trigger_event, status')
        .eq('status', 'Active');
      setWorkflows(data || []);
    } finally {
      setLoadingWorkflows(false);
    }
  };

  const enrollInWorkflow = async (wf) => {
    const customerId = contactInfo?.profile?.id || activeChat?.customer_id;
    if (!customerId) {
      toast.error('Only registered contacts with a customer profile can be enrolled in workflows yet.');
      return;
    }
    setActionBusy('workflow');
    try {
      await apiClient.post('/automations/events', {
        event_id: buildManualEventId(wf.id, customerId),
        event_name: wf.trigger_event,
        customer_id: customerId,
        payload: { source: 'inbox_quick_action', chat_id: activeChat.id, phone: activeChat.phone },
      });
      toast.success(`Enrolled in "${wf.name}"`);
      setWorkflowPickerOpen(false);
    } catch (err) {
      toast.error(err.message || 'Failed to enroll in workflow');
    } finally {
      setActionBusy('');
    }
  };

  if (!activeChat) {
    return (
      <aside className="hidden xl:flex w-[320px] shrink-0 bg-[#f6f8f6] border-l border-[#e1ebe4] items-center justify-center p-6 text-center text-xs text-[#52645a]">
        Select a conversation to view 360° CRM context, tags, orders, and 1-click actions.
      </aside>
    );
  }

  const displayName = contactInfo?.contactName || activeChat.display_name || activeChat.phone;
  const displayEmail = contactInfo?.contactEmail || activeChat.email || '';
  const contactKey = contactInfo?.contactKey || '';
  const ltv = Number(contactInfo?.ltv || 0);
  const totalOrders = Number(contactInfo?.totalOrders || 0);

  return (
    <aside className="w-[320px] xl:w-[350px] shrink-0 bg-[#f6f8f6] border-l border-[#e1ebe4] flex flex-col h-full overflow-y-auto">
      {/* Sticky Header */}
      <div className="px-4 py-3 border-b border-[#e1ebe4] bg-white sticky top-0 z-10 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[#112018]">360° CRM Context</h2>
          <p className="text-[11px] text-[#52645a]">Contact profile, orders & quick actions</p>
        </div>
        {contactKey && (
          <Link
            to={`/customers/${encodeURIComponent(contactKey)}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0a5a32] hover:underline"
          >
            Dossier <ExternalLink className="w-3 h-3" />
          </Link>
        )}
      </div>

      <div className="p-3.5 space-y-3.5">
        {/* Contact Snapshot + LTV */}
        <div className="sw-card p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#eaf3ee] border border-[#c8d8cd] text-[#0a5a32] flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#112018] truncate">{displayName}</p>
                <p className="text-xs text-[#52645a] flex items-center gap-1">
                  <Phone className="w-3 h-3 shrink-0" />
                  <span className="truncate">{activeChat.phone}</span>
                </p>
              </div>
            </div>
            <StatusBadge
              tone={
                contactInfo?.source === 'Registered'
                  ? 'brand'
                  : contactInfo?.source === 'Guest Order'
                  ? 'info'
                  : 'neutral'
              }
              label={contactInfo?.source || 'WhatsApp'}
            />
          </div>

          {displayEmail && (
            <p className="text-xs text-[#52645a] flex items-center gap-1.5 truncate">
              <Mail className="w-3.5 h-3.5 shrink-0 text-[#0a5a32]" />
              <span className="truncate">{displayEmail}</span>
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#e1ebe4]">
            <div className="bg-[#f6f8f6] rounded-lg px-2.5 py-2 border border-[#e1ebe4]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#52645a] flex items-center gap-1">
                <IndianRupee className="w-3 h-3 text-[#0a5a32]" /> Lifetime Value
              </p>
              <p className="text-sm font-bold text-[#112018] mt-0.5">
                ₹{ltv.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="bg-[#f6f8f6] rounded-lg px-2.5 py-2 border border-[#e1ebe4]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#52645a] flex items-center gap-1">
                <ShoppingBag className="w-3 h-3 text-[#0a5a32]" /> Total Orders
              </p>
              <p className="text-sm font-bold text-[#112018] mt-0.5">{totalOrders}</p>
            </div>
          </div>
        </div>

        {/* 1-Click Quick Actions */}
        <div className="sw-card p-3.5 space-y-2.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#52645a] flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-[#0a5a32]" /> 1-Click Quick Actions
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={sending || actionBusy === 'invoice' || orders.length === 0}
              onClick={handleSendLatestInvoice}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-[#e1ebe4] bg-[#f6f8f6] hover:bg-[#eaf3ee] hover:border-[#c8d8cd] text-xs font-semibold text-[#112018] transition-colors disabled:opacity-50"
            >
              {actionBusy === 'invoice' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0a5a32]" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-[#0a5a32]" />
              )}
              <span>Latest Invoice</span>
            </button>

            <button
              type="button"
              disabled={sending || actionBusy === 'tracking' || orders.length === 0}
              onClick={handleSendTrackingLink}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-[#e1ebe4] bg-[#f6f8f6] hover:bg-[#eaf3ee] hover:border-[#c8d8cd] text-xs font-semibold text-[#112018] transition-colors disabled:opacity-50"
            >
              {actionBusy === 'tracking' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0a5a32]" />
              ) : (
                <Truck className="w-3.5 h-3.5 text-[#0a5a32]" />
              )}
              <span>Tracking Link</span>
            </button>

            <button
              type="button"
              disabled={sending}
              onClick={openCouponPicker}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                couponPickerOpen
                  ? 'bg-[#eaf3ee] border-[#0a5a32] text-[#0a5a32]'
                  : 'border-[#e1ebe4] bg-[#f6f8f6] hover:bg-[#eaf3ee] text-[#112018]'
              }`}
            >
              <Ticket className="w-3.5 h-3.5 text-[#0a5a32]" />
              <span>Send Coupon</span>
            </button>

            <button
              type="button"
              disabled={sending}
              onClick={openWorkflowPicker}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                workflowPickerOpen
                  ? 'bg-[#eaf3ee] border-[#0a5a32] text-[#0a5a32]'
                  : 'border-[#e1ebe4] bg-[#f6f8f6] hover:bg-[#eaf3ee] text-[#112018]'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-[#0a5a32]" />
              <span>Enroll Flow</span>
            </button>
          </div>

          {couponPickerOpen && (
            <div className="p-2.5 rounded-xl bg-[#f6f8f6] border border-[#c8d8cd] space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#112018]">
                <span>Pick Active Coupon</span>
                <button type="button" onClick={() => setCouponPickerOpen(false)}>
                  <X className="w-3.5 h-3.5 text-[#52645a]" />
                </button>
              </div>
              {loadingCoupons ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#0a5a32] mx-auto my-2" />
              ) : coupons.length === 0 ? (
                <p className="text-[11px] text-[#52645a]">No active coupons found.</p>
              ) : (
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {coupons.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={actionBusy === 'coupon'}
                      onClick={() => dispatchCoupon(c)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white hover:bg-[#eaf3ee] border border-[#e1ebe4] text-xs"
                    >
                      <span className="font-mono font-bold text-[#0a5a32]">{c.code}</span>
                      <span className="text-[#52645a]">
                        {c.discount_type === 'percentage' ? `${c.discount_value}%` : `₹${c.discount_value}`}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {workflowPickerOpen && (
            <div className="p-2.5 rounded-xl bg-[#f6f8f6] border border-[#c8d8cd] space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#112018]">
                <span>Enroll in Active Workflow</span>
                <button type="button" onClick={() => setWorkflowPickerOpen(false)}>
                  <X className="w-3.5 h-3.5 text-[#52645a]" />
                </button>
              </div>
              {loadingWorkflows ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#0a5a32] mx-auto my-2" />
              ) : workflows.length === 0 ? (
                <p className="text-[11px] text-[#52645a]">No active workflows found.</p>
              ) : (
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {workflows.map((wf) => (
                    <button
                      key={wf.id}
                      type="button"
                      disabled={actionBusy === 'workflow'}
                      onClick={() => enrollInWorkflow(wf)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white hover:bg-[#eaf3ee] border border-[#e1ebe4] text-xs text-left"
                    >
                      <span className="font-semibold text-[#112018] truncate">{wf.name}</span>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0a5a32] shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Colored TagPicker */}
        <div className="sw-card p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#52645a] flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-[#0a5a32]" /> Contact & Chat Tags
            </h3>
            {savingTags && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0a5a32]" />}
          </div>
          <TagPicker
            availableTags={availableTags}
            selectedTagIds={selectedTagIds}
            onChange={handleTagChange}
            onCreateTag={handleCreateTag}
            compact
            placeholder="Assign tag…"
          />
        </div>

        {/* Recent Orders with AWB Status */}
        <div className="sw-card p-3.5 space-y-2.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#52645a] flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5 text-[#0a5a32]" /> Recent Orders ({orders.length})
          </h3>
          {orders.length === 0 ? (
            <p className="text-xs text-[#52645a] italic">No orders linked to this contact yet.</p>
          ) : (
            <div className="space-y-2">
              {orders.slice(0, 5).map((order) => {
                const shipment = shipmentsByOrder[order.id];
                const awb = order.tracking_number || shipment?.awb_number;
                return (
                  <Link
                    key={order.id}
                    to={`/orders/${order.id}`}
                    className="block p-2.5 rounded-xl bg-[#f6f8f6] hover:bg-[#eaf3ee]/70 border border-[#e1ebe4] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#112018]">
                        #{String(order.id).slice(0, 8).toUpperCase()}
                      </span>
                      <span className="text-xs font-bold text-[#112018]">
                        ₹{Number(order.total || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1.5">
                      <StatusBadge tone={getOrderTone(order.status)} label={order.status} />
                      <span className="text-[10px] text-[#52645a]">
                        {new Date(order.created_at).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </span>
                    </div>
                    {awb && (
                      <div className="mt-1.5 pt-1.5 border-t border-[#e1ebe4] flex items-center justify-between text-[11px] text-[#0369a1]">
                        <span className="inline-flex items-center gap-1 font-mono truncate">
                          <Truck className="w-3 h-3 shrink-0" />
                          {awb}
                        </span>
                        {shipment?.status && (
                          <span className="text-[10px] font-semibold uppercase">
                            {shipment.status}
                          </span>
                        )}
                      </div>
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Chat Properties */}
        <div className="sw-card p-3.5 space-y-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#52645a]">
            Conversation Controls
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-[#52645a] mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="sw-input w-full px-2.5 py-1.5 text-xs"
              >
                <option value="New">New</option>
                <option value="Open">Open</option>
                <option value="Waiting Customer">Waiting Customer</option>
                <option value="Resolved">Resolved</option>
                <option value="Spam">Spam</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52645a] mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="sw-input w-full px-2.5 py-1.5 text-xs"
              >
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
          </div>
          <button
            type="button"
            onClick={handleUpdateChatProps}
            disabled={updatingChat}
            className="sw-btn-secondary w-full text-xs py-1.5"
          >
            {updatingChat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Status & Priority
          </button>
        </div>

        {/* Internal Notes */}
        <div className="sw-card p-3.5 space-y-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#52645a] flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-[#0a5a32]" /> Internal Team Notes
          </h3>
          <form onSubmit={handleAddNote} className="space-y-2">
            <textarea
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Add a private note for teammates..."
              rows={2}
              className="sw-input w-full px-2.5 py-2 text-xs resize-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingNote || !newNote.trim()}
                className="sw-btn-primary text-xs py-1 px-3"
              >
                {savingNote ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                Add Note
              </button>
            </div>
          </form>

          <div className="space-y-2 max-h-52 overflow-y-auto">
            {notes.length === 0 ? (
              <p className="text-xs text-[#52645a] text-center italic py-2">No internal notes yet.</p>
            ) : (
              notes.map((note) => (
                <div
                  key={note.id}
                  className="bg-[#fef6e7] p-2.5 rounded-lg border border-[#fde68a] space-y-1"
                >
                  <p className="text-xs text-[#112018] whitespace-pre-wrap">{note.body}</p>
                  <div className="flex justify-between items-center text-[10px] text-[#7a4f0c]">
                    <span className="font-semibold">{note.created_by?.name || 'Admin'}</span>
                    <span>{new Date(note.created_at).toLocaleString()}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
