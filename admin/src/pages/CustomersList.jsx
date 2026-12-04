import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { apiClient } from '../lib/apiClient';
import PageHeader from '../components/ui/PageHeader';
import BreakdownStatCard from '../components/ui/BreakdownStatCard';
import StatusBadge from '../components/ui/StatusBadge';
import TagPicker from '../components/ui/TagPicker';
import EmptyState from '../components/ui/EmptyState';
import {
  Search,
  Users,
  ExternalLink,
  MessageSquare,
  Crown,
  IndianRupee,
  RefreshCw,
  Tag,
  CheckSquare,
  Square,
  Loader2,
} from 'lucide-react';

const SEGMENTS = [
  { id: 'all', label: 'All' },
  { id: 'vip', label: 'VIP' },
  { id: 'repeat', label: 'Repeat' },
  { id: 'guest', label: 'Guest Buyers' },
  { id: 'whatsapp', label: 'WhatsApp Leads' },
];

function normalizeDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function phoneTail(phone) {
  const d = normalizeDigits(phone);
  return d.length >= 10 ? d.slice(-10) : d;
}

function getSourceTone(source) {
  if (source === 'Registered') return 'brand';
  if (source === 'Guest Order') return 'info';
  return 'warning';
}

function isPaidOrder(o) {
  const s = String(o.status || '').toLowerCase();
  const ps = String(o.payment_status || '').toLowerCase();
  return ps === 'paid' || ['paid', 'confirmed', 'processing', 'shipped', 'delivered'].includes(s);
}

export default function CustomersList() {
  const [contacts, setContacts] = useState([]);
  const [availableTags, setAvailableTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeSegment, setActiveSegment] = useState('all');
  const [selectedTagFilter, setSelectedTagFilter] = useState('');

  // Bulk selection & tagging
  const [selectedKeys, setSelectedKeys] = useState([]);
  const [bulkTagIds, setBulkTagIds] = useState([]);
  const [applyingBulkTags, setApplyingBulkTags] = useState(false);

  const navigate = useNavigate();

  const loadTags = useCallback(async () => {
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
        setAvailableTags([]);
        return [];
      }
    }
  }, []);

  const loadViaSupabaseFallback = useCallback(async (tagsList) => {
    const [
      { data: profiles },
      { data: orders },
      { data: chats },
      entityTagsRes,
      custTagsRes,
    ] = await Promise.all([
      supabase.from('profiles').select('*').eq('role', 'Customer').order('created_at', { ascending: false }),
      supabase
        .from('orders')
        .select('id, customer_id, total, status, payment_status, created_at, shipping_details')
        .order('created_at', { ascending: false }),
      supabase
        .from('whatsapp_chats')
        .select('id, customer_id, phone, email, display_name, tags, last_message_at, created_at')
        .order('last_message_at', { ascending: false }),
      supabase.from('entity_tag_assignments').select('entity_type, entity_id, tag_id'),
      supabase.from('customer_tag_assignments').select('customer_id, tag_id'),
    ]);

    const tagById = new Map((tagsList || []).map((t) => [String(t.id), t]));
    const tagByName = new Map((tagsList || []).map((t) => [String(t.name).toLowerCase(), t]));

    const entityTagMap = new Map();
    const pushEntityTag = (key, tag) => {
      if (!key || !tag) return;
      if (!entityTagMap.has(key)) entityTagMap.set(key, new Map());
      entityTagMap.get(key).set(String(tag.id), tag);
    };

    for (const row of entityTagsRes?.data || []) {
      const tag = tagById.get(String(row.tag_id));
      if (tag) pushEntityTag(`${row.entity_type}:${row.entity_id}`, tag);
    }
    for (const row of custTagsRes?.data || []) {
      const tag = tagById.get(String(row.tag_id));
      if (tag) pushEntityTag(`contact:${row.customer_id}`, tag);
    }

    const byKey = new Map();
    const phoneIndex = new Map();
    const emailIndex = new Map();

    const mergeTagsInto = (contact, tagMap) => {
      if (!tagMap) return;
      const existing = new Map((contact.tags || []).map((t) => [String(t.id), t]));
      for (const t of tagMap.values()) existing.set(String(t.id), t);
      contact.tags = Array.from(existing.values());
    };

    // 1. Registered profiles
    for (const p of profiles || []) {
      const key = p.id;
      const record = {
        key,
        id: p.id,
        name: p.name || p.email || p.phone || 'Customer',
        email: p.email || '',
        phone: p.phone || '',
        source: 'Registered',
        ltv: 0,
        orderCount: 0,
        lastOrderAt: null,
        whatsappOptIn: Boolean(p.whatsapp_opt_in),
        chatId: null,
        tags: [],
        createdAt: p.created_at,
      };
      mergeTagsInto(record, entityTagMap.get(`contact:${p.id}`));
      byKey.set(key, record);
      const pt = phoneTail(p.phone);
      if (pt) phoneIndex.set(pt, key);
      if (p.email) emailIndex.set(String(p.email).toLowerCase(), key);
    }

    // 2. Orders (attribute to profile or create Guest Order contact)
    for (const o of orders || []) {
      const ship = o.shipping_details || {};
      const shipEmail = String(ship.email || '').trim().toLowerCase();
      const shipPhone = ship.phone || ship.mobile || ship.contact || '';
      const pt = phoneTail(shipPhone);

      let matchedKey =
        (o.customer_id && byKey.has(o.customer_id) ? o.customer_id : null) ||
        (pt && phoneIndex.get(pt)) ||
        (shipEmail && emailIndex.get(shipEmail));

      if (!matchedKey) {
        matchedKey = pt ? `phone:${normalizeDigits(shipPhone)}` : shipEmail ? `email:${shipEmail}` : `order:${o.id}`;
        const guest = {
          key: matchedKey,
          id: null,
          name: ship.name || ship.full_name || shipEmail || shipPhone || 'Guest Buyer',
          email: shipEmail,
          phone: shipPhone,
          source: 'Guest Order',
          ltv: 0,
          orderCount: 0,
          lastOrderAt: null,
          whatsappOptIn: false,
          chatId: null,
          tags: [],
          createdAt: o.created_at,
        };
        mergeTagsInto(guest, entityTagMap.get(`contact:${matchedKey}`));
        byKey.set(matchedKey, guest);
        if (pt) phoneIndex.set(pt, matchedKey);
        if (shipEmail) emailIndex.set(shipEmail, matchedKey);
      }

      const rec = byKey.get(matchedKey);
      rec.orderCount += 1;
      if (isPaidOrder(o)) {
        rec.ltv += Number(o.total || 0);
      }
      if (!rec.lastOrderAt || new Date(o.created_at) > new Date(rec.lastOrderAt)) {
        rec.lastOrderAt = o.created_at;
      }
    }

    // 3. WhatsApp Chats (enrich existing or create WhatsApp Lead)
    for (const c of chats || []) {
      const pt = phoneTail(c.phone);
      const em = String(c.email || '').trim().toLowerCase();
      let matchedKey =
        (c.customer_id && byKey.has(c.customer_id) ? c.customer_id : null) ||
        (pt && phoneIndex.get(pt)) ||
        (em && emailIndex.get(em));

      if (!matchedKey) {
        matchedKey = pt ? `phone:${normalizeDigits(c.phone)}` : `chat:${c.id}`;
        const lead = {
          key: matchedKey,
          id: null,
          name: c.display_name || c.phone || 'WhatsApp Lead',
          email: em,
          phone: c.phone || '',
          source: 'WhatsApp',
          ltv: 0,
          orderCount: 0,
          lastOrderAt: null,
          whatsappOptIn: true,
          chatId: c.id,
          tags: [],
          createdAt: c.last_message_at || c.created_at,
        };
        byKey.set(matchedKey, lead);
        if (pt) phoneIndex.set(pt, matchedKey);
        if (em) emailIndex.set(em, matchedKey);
      }

      const rec = byKey.get(matchedKey);
      rec.chatId = c.id;
      if (!rec.phone && c.phone) rec.phone = c.phone;
      if (!rec.email && c.email) rec.email = c.email;
      mergeTagsInto(rec, entityTagMap.get(`chat:${c.id}`));
      mergeTagsInto(rec, entityTagMap.get(`contact:${matchedKey}`));
      for (const tagName of c.tags || []) {
        const t = tagByName.get(String(tagName).toLowerCase());
        if (t && !rec.tags.some((existing) => String(existing.id) === String(t.id))) {
          rec.tags.push(t);
        }
      }
    }

    return Array.from(byKey.values()).sort((a, b) => {
      if (b.ltv !== a.ltv) return b.ltv - a.ltv;
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
  }, []);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const tagsList = await loadTags();
      try {
        const res = await apiClient.get('/contacts');
        const rows = (res?.data || []).map((c) => ({
          key: c.key || c.id || (c.phone ? `phone:${normalizeDigits(c.phone)}` : `email:${c.email}`),
          id: c.id || c.profile_id || null,
          name: c.name || c.display_name || c.email || c.phone || 'Contact',
          email: c.email || '',
          phone: c.phone || '',
          source: c.source || (c.id ? 'Registered' : c.order_count > 0 ? 'Guest Order' : 'WhatsApp'),
          ltv: Number(c.ltv ?? c.total_spend ?? 0),
          orderCount: Number(c.order_count ?? c.total_orders ?? 0),
          lastOrderAt: c.last_order_at || null,
          whatsappOptIn: Boolean(c.whatsapp_opt_in),
          chatId: c.chat_id || null,
          tags: Array.isArray(c.tags) ? c.tags : [],
          createdAt: c.created_at || c.last_order_at || null,
        }));
        setContacts(rows);
      } catch (err) {
        if (err.status === 404 || err.status === 0) {
          const fallbackRows = await loadViaSupabaseFallback(tagsList);
          setContacts(fallbackRows);
        } else {
          throw err;
        }
      }
    } catch (err) {
      console.error('Error loading contacts:', err);
      toast.error(err.message || 'Failed to load contacts');
    } finally {
      setLoading(false);
    }
  }, [loadTags, loadViaSupabaseFallback]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadContacts();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadContacts]);

  const segmentCounts = useMemo(() => {
    let vip = 0;
    let repeat = 0;
    let guest = 0;
    let whatsapp = 0;
    let totalLtv = 0;
    let registered = 0;

    for (const c of contacts) {
      totalLtv += Number(c.ltv || 0);
      if (c.source === 'Registered') registered += 1;
      if (c.source === 'Guest Order') guest += 1;
      if (c.source === 'WhatsApp') whatsapp += 1;
      const isVip =
        Number(c.ltv || 0) >= 2000 ||
        (c.tags || []).some((t) => String(t.name || '').toLowerCase() === 'vip');
      if (isVip) vip += 1;
      if ((c.orderCount || 0) >= 2) repeat += 1;
    }

    return {
      all: contacts.length,
      vip,
      repeat,
      guest,
      whatsapp,
      registered,
      totalLtv,
    };
  }, [contacts]);

  const filteredContacts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return contacts.filter((c) => {
      if (activeSegment === 'vip') {
        const isVip =
          Number(c.ltv || 0) >= 2000 ||
          (c.tags || []).some((t) => String(t.name || '').toLowerCase() === 'vip');
        if (!isVip) return false;
      } else if (activeSegment === 'repeat') {
        if ((c.orderCount || 0) < 2) return false;
      } else if (activeSegment === 'guest') {
        if (c.source !== 'Guest Order') return false;
      } else if (activeSegment === 'whatsapp') {
        if (c.source !== 'WhatsApp' && !c.chatId) return false;
      }

      if (selectedTagFilter) {
        const hasTag = (c.tags || []).some((t) => String(t.id) === String(selectedTagFilter));
        if (!hasTag) return false;
      }

      if (term) {
        const tagNames = (c.tags || []).map((t) => t.name || '').join(' ').toLowerCase();
        const match =
          (c.name || '').toLowerCase().includes(term) ||
          (c.email || '').toLowerCase().includes(term) ||
          (c.phone || '').toLowerCase().includes(term) ||
          tagNames.includes(term);
        if (!match) return false;
      }

      return true;
    });
  }, [contacts, activeSegment, selectedTagFilter, searchTerm]);

  const allVisibleSelected =
    filteredContacts.length > 0 &&
    filteredContacts.every((c) => selectedKeys.includes(c.key));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(filteredContacts.map((c) => c.key));
    }
  };

  const toggleSelectRow = (key) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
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
      await loadTags();
      toast.success(`Created tag "${name}"`);
      return created;
    } catch (err) {
      toast.error(err.message || 'Failed to create tag');
      return null;
    }
  };

  const handleApplyBulkTags = async () => {
    if (selectedKeys.length === 0 || bulkTagIds.length === 0) return;
    setApplyingBulkTags(true);
    try {
      let usedApi = false;
      try {
        await apiClient.post('/contacts/bulk-tags', {
          contact_keys: selectedKeys,
          tag_ids: bulkTagIds,
        });
        usedApi = true;
      } catch (err) {
        if (err.status !== 404) throw err;
      }

      if (!usedApi) {
        const rows = [];
        for (const key of selectedKeys) {
          const contact = contacts.find((c) => c.key === key);
          for (const tagId of bulkTagIds) {
            rows.push({
              tag_id: tagId,
              entity_type: 'contact',
              entity_id: String(key),
              source: 'manual',
            });
            if (contact?.chatId) {
              rows.push({
                tag_id: tagId,
                entity_type: 'chat',
                entity_id: String(contact.chatId),
                source: 'manual',
              });
            }
          }
        }
        if (rows.length > 0) {
          const { error } = await supabase
            .from('entity_tag_assignments')
            .upsert(rows, { onConflict: 'tag_id,entity_type,entity_id' });
          if (error) throw error;
        }
      }

      toast.success(`Tagged ${selectedKeys.length} contact(s)`);
      setSelectedKeys([]);
      setBulkTagIds([]);
      await loadContacts();
    } catch (err) {
      toast.error(err.message || 'Failed to apply tags');
    } finally {
      setApplyingBulkTags(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        title="Contacts & CRM Directory"
        subtitle="Unified database of registered shoppers, guest buyers, and WhatsApp leads."
        icon={Users}
        actions={
          <button
            type="button"
            onClick={loadContacts}
            disabled={loading}
            className="sw-btn-secondary"
          >
            <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {/* Breakdown Metrics Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <BreakdownStatCard
          title="Total Unified Contacts"
          value={segmentCounts.all}
          subtitle="Across Storefront & WhatsApp"
          icon={Users}
          segments={[
            {
              id: 'reg',
              label: 'Registered',
              value: segmentCounts.registered,
              color: '#0a5a32',
              onClick: () => setActiveSegment('all'),
            },
            {
              id: 'guest',
              label: 'Guest Buyers',
              value: segmentCounts.guest,
              color: '#0284c7',
              onClick: () => setActiveSegment('guest'),
            },
            {
              id: 'wa',
              label: 'WhatsApp Leads',
              value: segmentCounts.whatsapp,
              color: '#e8a83a',
              onClick: () => setActiveSegment('whatsapp'),
            },
          ]}
        />
        <BreakdownStatCard
          title="VIP & Repeat Segments"
          value={segmentCounts.vip + segmentCounts.repeat}
          subtitle="High-retention pickle lovers"
          icon={Crown}
          segments={[
            {
              id: 'vip',
              label: 'VIP (₹2,000+ or tagged)',
              value: segmentCounts.vip,
              color: '#7c3aed',
              onClick: () => setActiveSegment('vip'),
            },
            {
              id: 'repeat',
              label: 'Repeat (2+ orders)',
              value: segmentCounts.repeat,
              color: '#10b981',
              onClick: () => setActiveSegment('repeat'),
            },
          ]}
        />
        <BreakdownStatCard
          title="Cumulative Lifetime Value"
          value={segmentCounts.totalLtv}
          formatCurrency
          subtitle="Paid order revenue across directory"
          icon={IndianRupee}
          delta={{ value: `${contacts.filter((c) => c.orderCount > 0).length} buyers`, tone: 'positive' }}
        />
      </div>

      {/* Filters & Bulk Tag Bar */}
      <div className="sw-card p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Segment Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {SEGMENTS.map((seg) => {
              const active = activeSegment === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => setActiveSegment(seg.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-[#0a5a32] text-white border-[#0a5a32]'
                      : 'bg-[#f6f8f6] text-[#52645a] border-[#e1ebe4] hover:text-[#112018]'
                  }`}
                >
                  {seg.label} ({segmentCounts[seg.id] ?? 0})
                </button>
              );
            })}
          </div>

          {/* Search */}
          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#52645a]" />
            <input
              type="text"
              placeholder="Search name, email, phone, or tag..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="sw-input w-full pl-9 pr-4 py-1.5"
            />
          </div>
        </div>

        {/* Colored Tag Filter Pills */}
        {availableTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#e1ebe4]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#52645a] flex items-center gap-1 mr-1">
              <Tag className="w-3 h-3" /> Tags:
            </span>
            <button
              type="button"
              onClick={() => setSelectedTagFilter('')}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                !selectedTagFilter
                  ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#c8d8cd]'
                  : 'bg-white text-[#52645a] border-[#e1ebe4]'
              }`}
            >
              All Tags
            </button>
            {availableTags.map((tag) => {
              const active = String(selectedTagFilter) === String(tag.id);
              const color = tag.color || '#0a5a32';
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => setSelectedTagFilter(active ? '' : String(tag.id))}
                  style={{
                    borderColor: active ? color : `${color}44`,
                    backgroundColor: active ? `${color}22` : '#ffffff',
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border text-[#112018] transition-colors"
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                  {tag.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Bulk Tag Action Bar */}
        {selectedKeys.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#eaf3ee] border border-[#cbe0d3]">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0a5a32]">
              <CheckSquare className="w-4 h-4" />
              <span>{selectedKeys.length} contact(s) selected</span>
              <button
                type="button"
                onClick={() => setSelectedKeys([])}
                className="underline font-semibold ml-1 text-[#52645a] hover:text-[#112018]"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <TagPicker
                availableTags={availableTags}
                selectedTagIds={bulkTagIds}
                onChange={setBulkTagIds}
                onCreateTag={handleCreateTag}
                compact
                placeholder="Pick tags to apply…"
              />
              <button
                type="button"
                disabled={applyingBulkTags || bulkTagIds.length === 0}
                onClick={handleApplyBulkTags}
                className="sw-btn-primary text-xs py-1.5 px-3"
              >
                {applyingBulkTags ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Tag className="w-3.5 h-3.5" />
                )}
                Apply Tags
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Contacts Table */}
      <div className="sw-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#f0f5f1] border-b border-[#e1ebe4] text-xs font-semibold uppercase tracking-wider text-[#52645a]">
                <th className="p-3.5 w-10">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    aria-label="Select all contacts"
                    className="text-[#52645a] hover:text-[#0a5a32]"
                  >
                    {allVisibleSelected ? (
                      <CheckSquare className="w-4 h-4 text-[#0a5a32]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th className="p-3.5">Contact</th>
                <th className="p-3.5">Source</th>
                <th className="p-3.5">Tags</th>
                <th className="p-3.5 text-right">Orders</th>
                <th className="p-3.5 text-right">LTV</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1ebe4] text-sm">
              {loading ? (
                <tr>
                  <td colSpan="7" className="p-10 text-center text-[#52645a]">
                    <Loader2 className="w-6 h-6 animate-spin text-[#0a5a32] mx-auto mb-2" />
                    Loading CRM contacts...
                  </td>
                </tr>
              ) : filteredContacts.length === 0 ? (
                <tr>
                  <td colSpan="7" className="p-6">
                    <EmptyState
                      icon={Users}
                      title="No contacts match these filters"
                      description="Try clearing the segment pill, tag filter, or search term."
                    />
                  </td>
                </tr>
              ) : (
                filteredContacts.map((c) => {
                  const isChecked = selectedKeys.includes(c.key);
                  return (
                    <tr
                      key={c.key}
                      className={`hover:bg-[#f6f8f6] transition-colors ${
                        isChecked ? 'bg-[#eaf3ee]/40' : ''
                      }`}
                    >
                      <td className="p-3.5">
                        <button
                          type="button"
                          onClick={() => toggleSelectRow(c.key)}
                          aria-label={`Select ${c.name}`}
                          className="text-[#52645a] hover:text-[#0a5a32]"
                        >
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-[#0a5a32]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td
                        className="p-3.5 cursor-pointer"
                        onClick={() => navigate(`/customers/${encodeURIComponent(c.key)}`)}
                      >
                        <p className="font-semibold text-[#112018] hover:text-[#0a5a32]">
                          {c.name}
                        </p>
                        <p className="text-xs text-[#52645a]">
                          {[c.phone, c.email].filter(Boolean).join(' • ') || 'No phone/email'}
                        </p>
                      </td>
                      <td className="p-3.5">
                        <StatusBadge tone={getSourceTone(c.source)} label={c.source} dot />
                      </td>
                      <td className="p-3.5">
                        <div className="flex flex-wrap gap-1 max-w-[240px]">
                          {(c.tags || []).length === 0 ? (
                            <span className="text-xs text-[#52645a]/60">—</span>
                          ) : (
                            c.tags.slice(0, 4).map((tag) => (
                              <span
                                key={tag.id}
                                style={{
                                  borderColor: `${tag.color || '#0a5a32'}44`,
                                  backgroundColor: `${tag.color || '#0a5a32'}14`,
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border text-[#112018]"
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: tag.color || '#0a5a32' }}
                                />
                                {tag.name}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="p-3.5 text-right font-semibold text-[#112018]">
                        {c.orderCount}
                      </td>
                      <td className="p-3.5 text-right font-bold text-[#0a5a32]">
                        ₹{Number(c.ltv || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {c.phone && (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/inbox?phone=${encodeURIComponent(c.phone)}`)
                              }
                              className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors"
                              title="Message in Inbox"
                            >
                              <MessageSquare className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => navigate(`/customers/${encodeURIComponent(c.key)}`)}
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors"
                            title="Open 360° Contact Dossier"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
