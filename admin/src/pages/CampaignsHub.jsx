import { useState, useEffect, useMemo, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { apiClient } from '../lib/apiClient';
import { sanitizeHtml } from '../lib/sanitize';
import PageHeader from '../components/ui/PageHeader';
import BreakdownStatCard from '../components/ui/BreakdownStatCard';
import StatusBadge from '../components/ui/StatusBadge';
import EmptyState from '../components/ui/EmptyState';
import SlideOverSheet from '../components/ui/SlideOverSheet';
import TagPicker from '../components/ui/TagPicker';
import {
  Megaphone,
  Plus,
  Send,
  Mail,
  MessageSquare,
  Users,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Eye,
} from 'lucide-react';

function getStatusTone(status) {
  if (status === 'Completed') return 'success';
  if (status === 'Sending' || status === 'Scheduled') return 'info';
  if (status === 'Failed') return 'danger';
  return 'neutral';
}

export default function CampaignsHub() {
  const [campaigns, setCampaigns] = useState([]);
  const [tags, setTags] = useState([]);
  const [waTemplates, setWaTemplates] = useState([]);
  const [emailTemplates, setEmailTemplates] = useState([]);
  const [tagContactCounts, setTagContactCounts] = useState({});
  const [totalReachableContacts, setTotalReachableContacts] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sendingId, setSendingId] = useState(null);

  // Builder drawer state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    name: '',
    channel: 'whatsapp',
    segment_tag_ids: [],
    template_id: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Campaigns
      let campaignRows = [];
      try {
        const res = await apiClient.get('/campaigns');
        campaignRows = res?.data || [];
      } catch (err) {
        if (err.status === 404 || err.status === 0) {
          const { data } = await supabase
            .from('broadcast_campaigns')
            .select('*')
            .order('created_at', { ascending: false });
          campaignRows = data || [];
        } else {
          throw err;
        }
      }
      setCampaigns(campaignRows);

      // 2. Tags + Templates + Contact Counts in parallel
      const [tagsRes, waRes, emailRes, contactsRes] = await Promise.allSettled([
        apiClient.get('/settings/tags').catch(async () => {
          const { data } = await supabase
            .from('customer_tags')
            .select('id, name, color')
            .order('name');
          return { data: data || [] };
        }),
        supabase.functions.invoke('whatsapp-templates', { method: 'GET' }),
        apiClient.get('/automations/config/templates', { channel: 'email' }).catch(async () => {
          const { data } = await supabase
            .from('email_templates')
            .select('*')
            .order('created_at', { ascending: false });
          return { data: data || [] };
        }),
        apiClient.get('/contacts').catch(() => null),
      ]);

      if (tagsRes.status === 'fulfilled') {
        setTags(tagsRes.value?.data || []);
      }

      if (waRes.status === 'fulfilled' && !waRes.value.error && waRes.value.data?.status === 'success') {
        setWaTemplates((waRes.value.data.data || []).filter((t) => t.status === 'APPROVED'));
      } else {
        // Fallback to whatsapp_templates table
        const { data: localWa } = await supabase
          .from('whatsapp_templates')
          .select('*')
          .order('created_at', { ascending: false });
        setWaTemplates(localWa || []);
      }

      if (emailRes.status === 'fulfilled') {
        setEmailTemplates(emailRes.value?.data || []);
      }

      // Compute tag -> unique contact count mapping
      if (contactsRes.status === 'fulfilled' && contactsRes.value?.data) {
        const list = contactsRes.value.data;
        setTotalReachableContacts(list.length);
        const map = {};
        for (const c of list) {
          for (const t of c.tags || []) {
            const tid = String(t.id);
            if (!map[tid]) map[tid] = new Set();
            map[tid].add(String(c.key || c.id || c.phone || c.email));
          }
        }
        setTagContactCounts(map);
      } else {
        // Fallback count from profiles + chats + entity_tag_assignments
        const [{ count: profCount }, { data: etRows }, { data: ctRows }] = await Promise.all([
          supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'Customer'),
          supabase.from('entity_tag_assignments').select('tag_id, entity_type, entity_id'),
          supabase.from('customer_tag_assignments').select('tag_id, customer_id'),
        ]);
        setTotalReachableContacts(profCount || 0);
        const map = {};
        for (const r of etRows || []) {
          const tid = String(r.tag_id);
          if (!map[tid]) map[tid] = new Set();
          map[tid].add(`${r.entity_type}:${r.entity_id}`);
        }
        for (const r of ctRows || []) {
          const tid = String(r.tag_id);
          if (!map[tid]) map[tid] = new Set();
          map[tid].add(`contact:${r.customer_id}`);
        }
        setTagContactCounts(map);
      }
    } catch (err) {
      console.error('Error loading campaigns:', err);
      toast.error(err.message || 'Failed to load broadcast campaigns');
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

  const tagMap = useMemo(() => {
    const map = new Map();
    for (const t of tags) map.set(String(t.id), t);
    return map;
  }, [tags]);

  const activeTemplatesList = form.channel === 'whatsapp' ? waTemplates : emailTemplates;

  const selectedTemplateObj = useMemo(
    () => activeTemplatesList.find((t) => String(t.id || t.name) === String(form.template_id)) || null,
    [activeTemplatesList, form.template_id]
  );

  // Live matching contact count based on selected segment tags
  const matchingRecipientCount = useMemo(() => {
    if (!form.segment_tag_ids || form.segment_tag_ids.length === 0) {
      return totalReachableContacts;
    }
    const unionSet = new Set();
    for (const tid of form.segment_tag_ids) {
      const set = tagContactCounts[String(tid)];
      if (set) {
        for (const member of set) unionSet.add(member);
      }
    }
    return unionSet.size;
  }, [form.segment_tag_ids, tagContactCounts, totalReachableContacts]);

  const stats = useMemo(() => {
    let completed = 0;
    let draft = 0;
    let active = 0;
    let totalRecipients = 0;
    let sentMessages = 0;
    let failedMessages = 0;

    for (const c of campaigns) {
      if (c.status === 'Completed') completed += 1;
      else if (c.status === 'Sending' || c.status === 'Scheduled') active += 1;
      else draft += 1;

      totalRecipients += Number(c.total_recipients || 0);
      sentMessages += Number(c.sent_count || 0);
      failedMessages += Number(c.failed_count || 0);
    }

    return {
      total: campaigns.length,
      completed,
      draft,
      active,
      totalRecipients,
      sentMessages,
      failedMessages,
    };
  }, [campaigns]);

  const resetForm = () => {
    setForm({
      name: '',
      channel: 'whatsapp',
      segment_tag_ids: [],
      template_id: '',
    });
  };

  const handleCreateCampaign = async (sendImmediately = false) => {
    if (!form.name.trim()) {
      toast.error('Please enter a campaign name.');
      return;
    }
    if (!selectedTemplateObj) {
      toast.error('Please select a template for this broadcast.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        channel: form.channel,
        segment_tag_ids: form.segment_tag_ids,
        template_id: String(selectedTemplateObj.id || selectedTemplateObj.name),
        template_name: selectedTemplateObj.name,
        total_recipients: matchingRecipientCount,
        status: 'Draft',
      };

      let created = null;
      try {
        const res = await apiClient.post('/campaigns', payload);
        created = res?.data;
      } catch (err) {
        if (err.status === 404 || err.status === 0) {
          const { data, error } = await supabase
            .from('broadcast_campaigns')
            .insert(payload)
            .select('*')
            .single();
          if (error) throw error;
          created = data;
        } else {
          throw err;
        }
      }

      if (sendImmediately && created?.id) {
        try {
          await apiClient.post(`/campaigns/${created.id}/send`, {});
          toast.success(`Campaign "${payload.name}" created and queued for broadcast!`);
        } catch (sendErr) {
          toast.error(
            sendErr.status === 404
              ? 'Campaign saved as Draft, but /api/campaigns/:id/send is not mounted on the backend yet.'
              : sendErr.message || 'Campaign saved as Draft, but broadcast send failed.'
          );
        }
      } else {
        toast.success(`Campaign "${payload.name}" saved as Draft.`);
      }

      setBuilderOpen(false);
      resetForm();
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to create campaign');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendNow = async (campaign) => {
    if (!window.confirm(`Send broadcast "${campaign.name}" now?`)) return;
    setSendingId(campaign.id);
    try {
      await apiClient.post(`/campaigns/${campaign.id}/send`, {});
      toast.success(`Broadcast started for "${campaign.name}"!`);
      await loadData();
    } catch (err) {
      toast.error(
        err.status === 404
          ? 'Broadcast send endpoint (/api/campaigns/:id/send) is not available on the backend yet.'
          : err.message || 'Failed to send campaign'
      );
    } finally {
      setSendingId(null);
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
      await loadData();
      return created;
    } catch (err) {
      toast.error(err.message || 'Failed to create tag');
      return null;
    }
  };

  const waPreviewText =
    selectedTemplateObj?.components?.find((c) => c.type === 'BODY')?.text ||
    selectedTemplateObj?.body_text ||
    '';

  const emailPreviewHtml = selectedTemplateObj?.body_html
    ? sanitizeHtml(selectedTemplateObj.body_html)
    : '';

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        icon={Megaphone}
        title="Broadcast Campaigns"
        subtitle="Send targeted WhatsApp and Email broadcasts segmented by customer tags."
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="sw-btn-secondary"
            >
              <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setBuilderOpen(true);
              }}
              className="sw-btn-primary"
            >
              <Plus className="w-4 h-4" />
              New Campaign
            </button>
          </div>
        }
      />

      {/* Stats Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <BreakdownStatCard
          title="Total Campaigns"
          value={stats.total}
          subtitle="WhatsApp & Email broadcasts"
          icon={Megaphone}
          defaultExpanded={false}
          segments={[
            { id: 'completed', label: 'Completed', value: stats.completed, color: '#0a5a32' },
            { id: 'active', label: 'Sending / Scheduled', value: stats.active, color: '#0284c7' },
            { id: 'draft', label: 'Drafts', value: stats.draft, color: '#e8a83a' },
          ]}
        />
        <BreakdownStatCard
          title="Recipients Reached"
          value={stats.totalRecipients}
          subtitle="Total audience targeted across campaigns"
          icon={Users}
          defaultExpanded={false}
          delta={{ value: `${totalReachableContacts} contacts in CRM`, tone: 'neutral' }}
        />
        <BreakdownStatCard
          title="Sent Messages"
          value={stats.sentMessages}
          subtitle="Broadcast deliveries attempted"
          icon={Send}
          defaultExpanded={false}
          segments={[
            { id: 'sent', label: 'Sent', value: stats.sentMessages, color: '#10b981' },
            { id: 'failed', label: 'Failed', value: stats.failedMessages, color: '#dc2626' },
          ]}
        />
      </div>

      {/* Campaign Table */}
      <div className="sw-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#f0f5f1] border-b border-[#e1ebe4] text-xs font-semibold uppercase tracking-wider text-[#52645a]">
                <th className="p-4">Campaign &amp; Template</th>
                <th className="p-4">Channel</th>
                <th className="p-4">Segment Tags</th>
                <th className="p-4">Delivery Progress</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1ebe4] text-sm">
              {loading ? (
                <tr>
                  <td colSpan="6" className="p-10 text-center text-[#52645a]">
                    <Loader2 className="w-6 h-6 animate-spin text-[#0a5a32] mx-auto mb-2" />
                    Loading campaigns...
                  </td>
                </tr>
              ) : campaigns.length === 0 ? (
                <tr>
                  <td colSpan="6" className="p-6">
                    <EmptyState
                      icon={Megaphone}
                      title="No broadcast campaigns yet"
                      description="Create your first segmented WhatsApp or Email broadcast campaign to engage Swadyum buyers."
                      action={
                        <button
                          type="button"
                          onClick={() => setBuilderOpen(true)}
                          className="sw-btn-primary"
                        >
                          <Plus className="w-4 h-4" />
                          Create First Campaign
                        </button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                campaigns.map((camp) => {
                  const total = Math.max(0, Number(camp.total_recipients || 0));
                  const sent = Math.max(0, Number(camp.sent_count || 0));
                  const failed = Math.max(0, Number(camp.failed_count || 0));
                  const sentPct = total > 0 ? Math.min(100, Math.round((sent / total) * 100)) : 0;
                  const failedPct =
                    total > 0 ? Math.min(100 - sentPct, Math.round((failed / total) * 100)) : 0;
                  const segTags = (camp.segment_tag_ids || [])
                    .map((tid) => tagMap.get(String(tid)))
                    .filter(Boolean);

                  return (
                    <tr key={camp.id} className="hover:bg-[#f6f8f6] transition-colors">
                      <td className="p-4">
                        <p className="font-bold text-[#112018]">{camp.name}</p>
                        <p className="text-xs text-[#52645a] mt-0.5">
                          Template: <span className="font-mono">{camp.template_name || camp.template_id || '—'}</span>
                          {' • '}
                          {new Date(camp.created_at).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </p>
                      </td>
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                            camp.channel === 'whatsapp'
                              ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                          }`}
                        >
                          {camp.channel === 'whatsapp' ? (
                            <MessageSquare className="w-3.5 h-3.5" />
                          ) : (
                            <Mail className="w-3.5 h-3.5" />
                          )}
                          {camp.channel === 'whatsapp' ? 'WhatsApp' : 'Email'}
                        </span>
                      </td>
                      <td className="p-4">
                        {segTags.length === 0 ? (
                          <span className="text-xs font-medium text-[#52645a]">All Contacts</span>
                        ) : (
                          <div className="flex flex-wrap gap-1 max-w-[220px]">
                            {segTags.map((t) => (
                              <span
                                key={t.id}
                                style={{
                                  borderColor: `${t.color || '#0a5a32'}44`,
                                  backgroundColor: `${t.color || '#0a5a32'}14`,
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border text-[#112018]"
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: t.color || '#0a5a32' }}
                                />
                                {t.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="p-4 min-w-[190px]">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-semibold text-[#112018]">
                            {sent}/{total} sent
                          </span>
                          {failed > 0 && (
                            <span className="text-red-600 font-semibold">{failed} failed</span>
                          )}
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#f0f5f1] overflow-hidden flex">
                          <div
                            className="h-full bg-[#0a5a32] transition-all"
                            style={{ width: `${sentPct}%` }}
                          />
                          <div
                            className="h-full bg-[#dc2626] transition-all"
                            style={{ width: `${failedPct}%` }}
                          />
                        </div>
                      </td>
                      <td className="p-4">
                        <StatusBadge tone={getStatusTone(camp.status)} label={camp.status} dot />
                      </td>
                      <td className="p-4 text-right">
                        <button
                          type="button"
                          disabled={
                            sendingId === camp.id ||
                            camp.status === 'Sending' ||
                            camp.status === 'Completed'
                          }
                          onClick={() => handleSendNow(camp)}
                          className="sw-btn-primary text-xs py-1.5 px-3 disabled:opacity-45"
                        >
                          {sendingId === camp.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          {camp.status === 'Completed' ? 'Sent' : 'Send Now'}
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

      {/* New Campaign Builder Drawer */}
      <SlideOverSheet
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        title="New Broadcast Campaign"
        subtitle="Target a segmented tag audience via approved WhatsApp or HTML Email templates."
        widthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              disabled={submitting}
              className="sw-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleCreateCampaign(false)}
              className="sw-btn-secondary text-xs"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleCreateCampaign(true)}
              className="sw-btn-primary text-xs"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Create &amp; Send
            </button>
          </>
        }
      >
        <div className="space-y-5">
          {/* Campaign Name */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#52645a] mb-1.5">
              Campaign Name
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Diwali Mango Pickle VIP Drop"
              className="sw-input w-full px-3.5 py-2"
            />
          </div>

          {/* Channel Selector */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#52645a] mb-1.5">
              Broadcast Channel
            </label>
            <div className="grid grid-cols-2 gap-3">
              {[
                {
                  id: 'whatsapp',
                  label: 'WhatsApp Template',
                  hint: 'Meta-approved broadcast',
                  icon: MessageSquare,
                },
                {
                  id: 'email',
                  label: 'Email Template',
                  hint: 'Rich HTML newsletter/promo',
                  icon: Mail,
                },
              ].map((ch) => {
                const Icon = ch.icon;
                const active = form.channel === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() =>
                      setForm((p) => ({ ...p, channel: ch.id, template_id: '' }))
                    }
                    className={`p-3.5 rounded-xl border text-left flex items-start gap-3 transition-all ${
                      active
                        ? 'bg-[#eaf3ee] border-[#0a5a32] ring-2 ring-[#0a5a32]/15'
                        : 'bg-white border-[#e1ebe4] hover:border-[#c8d8cd]'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-[#0a5a32] text-white'
                          : 'bg-[#f6f8f6] text-[#52645a] border border-[#e1ebe4]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-[#112018]">{ch.label}</p>
                      <p className="text-xs text-[#52645a]">{ch.hint}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Segment Tags + Live Contact Count */}
          <div className="sw-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-[#52645a]">
                Audience Segment Tags
              </label>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                <Users className="w-3.5 h-3.5" />
                {matchingRecipientCount} matching contact{matchingRecipientCount === 1 ? '' : 's'}
              </span>
            </div>
            <TagPicker
              availableTags={tags}
              selectedTagIds={form.segment_tag_ids}
              onChange={(ids) => setForm((p) => ({ ...p, segment_tag_ids: ids }))}
              onCreateTag={handleCreateTag}
              placeholder="Leave empty for all contacts, or pick tags…"
            />
            <p className="text-[11px] text-[#52645a]">
              {form.segment_tag_ids.length === 0
                ? 'Broadcasting to all reachable contacts in your CRM directory.'
                : 'Contacts matching any selected tag will receive this broadcast.'}
            </p>
          </div>

          {/* Template Selector */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#52645a] mb-1.5">
              Select {form.channel === 'whatsapp' ? 'Approved WhatsApp Template' : 'Email Template'}
            </label>
            <select
              value={form.template_id}
              onChange={(e) => setForm((p) => ({ ...p, template_id: e.target.value }))}
              className="sw-input w-full px-3.5 py-2"
            >
              <option value="">Choose a template...</option>
              {activeTemplatesList.map((t) => {
                const val = String(t.id || t.name);
                return (
                  <option key={val} value={val}>
                    {t.name}
                    {t.subject ? ` — ${t.subject}` : t.language ? ` (${t.language})` : ''}
                  </option>
                );
              })}
            </select>
            {activeTemplatesList.length === 0 && (
              <p className="text-xs text-amber-700 mt-1.5 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                No {form.channel === 'whatsapp' ? 'approved WhatsApp' : 'Email'} templates found.
              </p>
            )}
          </div>

          {/* Live Message Preview */}
          {selectedTemplateObj && (
            <div className="sw-card overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#e1ebe4] bg-[#f6f8f6] flex items-center justify-between text-xs font-bold text-[#112018]">
                <span className="inline-flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[#0a5a32]" />
                  Live Template Preview
                </span>
                <span className="text-[11px] text-[#0a5a32] inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                </span>
              </div>
              {form.channel === 'whatsapp' ? (
                <div className="p-4 bg-[#f0f5f1]">
                  <div className="max-w-sm bg-white border border-[#cbe0d3] rounded-2xl rounded-tl-sm p-3.5 shadow-xs space-y-2">
                    <p className="text-xs font-bold text-[#0a5a32]">{selectedTemplateObj.name}</p>
                    <p className="text-xs text-[#112018] whitespace-pre-wrap leading-relaxed">
                      {waPreviewText || 'No body text'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-white space-y-2">
                  <p className="text-xs text-[#52645a]">
                    <strong className="text-[#112018]">Subject:</strong> {selectedTemplateObj.subject}
                  </p>
                  <iframe
                    sandbox=""
                    title={selectedTemplateObj.name}
                    srcDoc={emailPreviewHtml}
                    className="w-full h-64 border border-[#e1ebe4] rounded-lg bg-white"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </SlideOverSheet>
    </div>
  );
}
