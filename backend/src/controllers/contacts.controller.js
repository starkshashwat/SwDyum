// ============================================================================
// controllers/contacts.controller.js
// ----------------------------------------------------------------------------
// Unified 360-degree Contact CRM controller.
// Merges `profiles`, `orders` (registered & guest), `whatsapp_chats`,
// `customer_tag_assignments`, and `entity_tag_assignments` by normalized
// 10-digit phone (falling back to lowercase email or profile ID).
// ============================================================================

import { z } from 'zod';
import { supabaseAdmin } from '../config/supabaseClient.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { logAdminAudit } from '../middleware/auditLogger.js';

const LTV_STATUSES = new Set(['Paid', 'Processing', 'Shipped', 'Delivered']);
const VALID_ENTITY_TYPES = new Set(['contact', 'order', 'chat']);

export const addEntityTagSchema = z.object({
    tagId: z.string().uuid('tagId must be a valid UUID.'),
});

export function normalizePhone10(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

function isVipContact(contact) {
    const hasVipTag = (contact.tags || []).some((t) => String(t.name || '').toLowerCase().includes('vip'));
    return contact.ltv >= 2000 || contact.totalOrders >= 3 || hasVipTag;
}

/**
 * Fetches and merges all contact sources into a deduplicated directory.
 * Exported so Campaigns can reuse identical contact + tag resolution.
 */
export async function buildMergedContacts() {
    const [
        { data: profiles, error: profErr },
        { data: orders, error: ordErr },
        { data: chats, error: chatErr },
        { data: tags, error: tagErr },
        { data: custTagRows },
        entityTagResult,
    ] = await Promise.all([
        supabaseAdmin
            .from('profiles')
            .select('id, name, email, phone, role, whatsapp_opt_in, address, city, state, zip, created_at'),
        supabaseAdmin
            .from('orders')
            .select('id, customer_id, total, status, payment_status, payment_method, shipping_address, customer_email, customer_phone, created_at')
            .order('created_at', { ascending: false }),
        supabaseAdmin
            .from('whatsapp_chats')
            .select('id, customer_id, phone, display_name, email, last_message, last_message_at, last_inbound_at, unread_count, status, created_at'),
        supabaseAdmin.from('customer_tags').select('id, name, color, category'),
        supabaseAdmin.from('customer_tag_assignments').select('customer_id, tag_id, source'),
        supabaseAdmin.from('entity_tag_assignments').select('tag_id, entity_type, entity_id, source'),
    ]);

    if (profErr) throw profErr;
    if (ordErr) throw ordErr;
    if (chatErr) throw chatErr;
    if (tagErr) throw tagErr;

    const entityTagRows = entityTagResult?.error ? [] : entityTagResult?.data || [];
    const tagById = new Map((tags || []).map((t) => [t.id, t]));

    const contacts = [];
    const byPhone = new Map();
    const byEmail = new Map();
    const byProfileId = new Map();
    const byChatId = new Map();
    const byKey = new Map();

    const indexContact = (c) => {
        if (c.phone) byPhone.set(c.phone, c);
        if (c.email) byEmail.set(c.email, c);
        if (c.id) byProfileId.set(c.id, c);
        if (c.chatId) byChatId.set(c.chatId, c);
        c.key = c.phone || c.email || c.id || c.chatId;
        if (c.key) byKey.set(c.key, c);
    };

    const mergeInto = (target, source) => {
        if (!target || !source || target === source) return target;
        target.id = target.id || source.id;
        target.chatId = target.chatId || source.chatId;
        target.name = target.name || source.name;
        target.phone = target.phone || source.phone;
        target.email = target.email || source.email;
        target.totalOrders += source.totalOrders;
        target.ltv += source.ltv;
        if (source.lastOrderAt && (!target.lastOrderAt || source.lastOrderAt > target.lastOrderAt)) {
            target.lastOrderAt = source.lastOrderAt;
        }
        if (source.lastMessageAt && (!target.lastMessageAt || source.lastMessageAt > target.lastMessageAt)) {
            target.lastMessageAt = source.lastMessageAt;
        }
        target.unreadCount = Math.max(target.unreadCount, source.unreadCount);
        target._orders.push(...source._orders);
        target._hasProfile = target._hasProfile || source._hasProfile;
        target._hasOrder = target._hasOrder || source._hasOrder;
        target._hasChat = target._hasChat || source._hasChat;
        target._createdAt = target._createdAt || source._createdAt;
        source._merged = true;
        indexContact(target);
        return target;
    };

    const resolveContact = ({ profileId = null, phone = '', email = '', name = '' }) => {
        const phone10 = normalizePhone10(phone);
        const emailNorm = normalizeEmail(email);

        const candidates = [
            phone10 ? byPhone.get(phone10) : null,
            emailNorm ? byEmail.get(emailNorm) : null,
            profileId ? byProfileId.get(profileId) : null,
        ].filter((c) => c && !c._merged);

        let contact = candidates[0] || null;
        for (let i = 1; i < candidates.length; i++) {
            if (candidates[i] !== contact) {
                contact = mergeInto(contact, candidates[i]);
            }
        }

        if (!contact) {
            contact = {
                key: phone10 || emailNorm || profileId || null,
                id: profileId || null,
                chatId: null,
                name: name || null,
                phone: phone10 || null,
                email: emailNorm || null,
                totalOrders: 0,
                ltv: 0,
                lastOrderAt: null,
                lastMessageAt: null,
                unreadCount: 0,
                sourceBadges: [],
                tags: [],
                _orders: [],
                _hasProfile: false,
                _hasOrder: false,
                _hasChat: false,
                _createdAt: null,
                _merged: false,
            };
            contacts.push(contact);
        } else {
            if (!contact.id && profileId) contact.id = profileId;
            if (!contact.phone && phone10) contact.phone = phone10;
            if (!contact.email && emailNorm) contact.email = emailNorm;
            if (!contact.name && name) contact.name = name;
        }

        indexContact(contact);
        return contact;
    };

    // 1. Registered profiles
    for (const p of profiles || []) {
        const c = resolveContact({
            profileId: p.id,
            phone: p.phone,
            email: p.email,
            name: p.name,
        });
        c._hasProfile = true;
        c._profile = p;
        c._createdAt = p.created_at || c._createdAt;
    }

    // 2. WhatsApp chats
    for (const ch of chats || []) {
        const c = resolveContact({
            profileId: ch.customer_id,
            phone: ch.phone,
            email: ch.email,
            name: ch.display_name,
        });
        c._hasChat = true;
        c.chatId = c.chatId || ch.id;
        c.unreadCount = Math.max(c.unreadCount, Number(ch.unread_count || 0));
        if (ch.last_message_at && (!c.lastMessageAt || ch.last_message_at > c.lastMessageAt)) {
            c.lastMessageAt = ch.last_message_at;
        }
        if (!c._createdAt && ch.created_at) c._createdAt = ch.created_at;
        indexContact(c);
    }

    // 3. Orders (registered + guest)
    for (const ord of orders || []) {
        const addr = ord.shipping_address && typeof ord.shipping_address === 'object' ? ord.shipping_address : {};
        const phone = ord.customer_phone || addr.phone || '';
        const email = ord.customer_email || '';
        const name = addr.name || '';

        const c = resolveContact({
            profileId: ord.customer_id,
            phone,
            email,
            name,
        });
        c._hasOrder = true;
        c._orders.push(ord);
        c.totalOrders += 1;
        if (LTV_STATUSES.has(ord.status)) {
            c.ltv += Number(ord.total || 0);
        }
        if (ord.created_at && (!c.lastOrderAt || ord.created_at > c.lastOrderAt)) {
            c.lastOrderAt = ord.created_at;
        }
        if (!c._createdAt && ord.created_at) c._createdAt = ord.created_at;
    }

    // Index customer_tag_assignments & entity_tag_assignments for fast attachment
    const customerTagsMap = new Map();
    for (const row of custTagRows || []) {
        const tag = tagById.get(row.tag_id);
        if (!tag) continue;
        if (!customerTagsMap.has(row.customer_id)) customerTagsMap.set(row.customer_id, []);
        customerTagsMap.get(row.customer_id).push(tag);
    }

    const contactEntityTagsMap = new Map();
    const chatEntityTagsMap = new Map();
    for (const row of entityTagRows) {
        const tag = tagById.get(row.tag_id);
        if (!tag) continue;
        if (row.entity_type === 'contact') {
            if (!contactEntityTagsMap.has(row.entity_id)) contactEntityTagsMap.set(row.entity_id, []);
            contactEntityTagsMap.get(row.entity_id).push(tag);
        } else if (row.entity_type === 'chat') {
            if (!chatEntityTagsMap.has(row.entity_id)) chatEntityTagsMap.set(row.entity_id, []);
            chatEntityTagsMap.get(row.entity_id).push(tag);
        }
    }

    const finalContacts = [];
    const finalByKey = new Map();
    const finalByPhone = new Map();
    const finalByEmail = new Map();
    const finalByProfileId = new Map();
    const finalByChatId = new Map();

    for (const c of contacts) {
        if (c._merged) continue;

        const badges = [];
        if (c._hasProfile) badges.push('Registered');
        if (c._hasOrder) badges.push('Order');
        if (c._hasChat) badges.push('WhatsApp');
        c.sourceBadges = badges;
        c.ltv = Math.round(c.ltv * 100) / 100;
        c.name = c.name || c.email || c.phone || 'Unknown Contact';

        // Deduplicate tags across customer_tag_assignments & entity_tag_assignments
        const tagMap = new Map();
        const addTag = (t) => {
            if (t && !tagMap.has(t.id)) {
                tagMap.set(t.id, { id: t.id, name: t.name, color: t.color, category: t.category });
            }
        };

        if (c.id && customerTagsMap.has(c.id)) {
            customerTagsMap.get(c.id).forEach(addTag);
        }
        const contactKeysToCheck = [c.key, c.phone, c.email, c.id].filter(Boolean);
        for (const k of contactKeysToCheck) {
            if (contactEntityTagsMap.has(k)) {
                contactEntityTagsMap.get(k).forEach(addTag);
            }
        }
        if (c.chatId && chatEntityTagsMap.has(c.chatId)) {
            chatEntityTagsMap.get(c.chatId).forEach(addTag);
        }
        c.tags = Array.from(tagMap.values());

        c.key = c.phone || c.email || c.id || c.chatId;
        finalContacts.push(c);
        if (c.key) finalByKey.set(c.key, c);
        if (c.phone) finalByPhone.set(c.phone, c);
        if (c.email) finalByEmail.set(c.email, c);
        if (c.id) finalByProfileId.set(c.id, c);
        if (c.chatId) finalByChatId.set(c.chatId, c);
    }

    finalContacts.sort((a, b) => {
        const aTime = a.lastOrderAt || a.lastMessageAt || a._createdAt || '';
        const bTime = b.lastOrderAt || b.lastMessageAt || b._createdAt || '';
        return bTime.localeCompare(aTime);
    });

    return {
        contacts: finalContacts,
        lookups: {
            byKey: finalByKey,
            byPhone: finalByPhone,
            byEmail: finalByEmail,
            byProfileId: finalByProfileId,
            byChatId: finalByChatId,
        },
    };
}

function serializeContact(c) {
    return {
        key: c.key,
        id: c.id,
        chatId: c.chatId,
        name: c.name,
        phone: c.phone,
        email: c.email,
        totalOrders: c.totalOrders,
        ltv: c.ltv,
        lastOrderAt: c.lastOrderAt,
        lastMessageAt: c.lastMessageAt,
        unreadCount: c.unreadCount,
        sourceBadges: c.sourceBadges,
        tags: c.tags,
    };
}

/**
 * GET /api/contacts
 * Query: ?search=&tagId=&segment=all|vip|repeat|guest|whatsapp_only
 */
export const listContacts = asyncHandler(async (req, res) => {
    const { search, tagId, segment = 'all' } = req.query;
    const { contacts } = await buildMergedContacts();

    const summary = {
        total: contacts.length,
        registered: contacts.filter((c) => Boolean(c.id)).length,
        guests: contacts.filter((c) => !c.id && c.totalOrders > 0).length,
        whatsappOnly: contacts.filter((c) => Boolean(c.chatId) && !c.id && c.totalOrders === 0).length,
        repeat: contacts.filter((c) => c.totalOrders >= 2).length,
        vip: contacts.filter(isVipContact).length,
        totalLtv: Math.round(contacts.reduce((sum, c) => sum + c.ltv, 0) * 100) / 100,
    };

    let filtered = contacts;

    if (segment && segment !== 'all') {
        filtered = filtered.filter((c) => {
            if (segment === 'vip') return isVipContact(c);
            if (segment === 'repeat') return c.totalOrders >= 2;
            if (segment === 'guest') return !c.id && c.totalOrders > 0;
            if (segment === 'whatsapp_only') return Boolean(c.chatId) && !c.id && c.totalOrders === 0;
            return true;
        });
    }

    if (tagId) {
        filtered = filtered.filter((c) => c.tags.some((t) => t.id === tagId));
    }

    if (search && String(search).trim()) {
        const q = String(search).trim().toLowerCase();
        const qDigits = normalizePhone10(q);
        filtered = filtered.filter((c) => {
            return (
                String(c.name || '').toLowerCase().includes(q) ||
                String(c.email || '').toLowerCase().includes(q) ||
                String(c.phone || '').toLowerCase().includes(q) ||
                (qDigits && String(c.phone || '').includes(qDigits)) ||
                String(c.key || '').toLowerCase().includes(q)
            );
        });
    }

    res.json({
        data: filtered.map(serializeContact),
        summary,
    });
});

/**
 * GET /api/contacts/:key
 * Returns full 360-degree contact dossier.
 */
export const getContactDossier = asyncHandler(async (req, res) => {
    const rawKey = decodeURIComponent(req.params.key || '').trim();
    const { lookups } = await buildMergedContacts();

    const phoneKey = normalizePhone10(rawKey);
    const emailKey = normalizeEmail(rawKey);
    const matched =
        lookups.byKey.get(rawKey) ||
        (phoneKey ? lookups.byPhone.get(phoneKey) : null) ||
        (emailKey ? lookups.byEmail.get(emailKey) : null) ||
        lookups.byProfileId.get(rawKey) ||
        lookups.byChatId.get(rawKey);

    if (!matched) {
        return res.status(404).json({ error: 'Contact not found.' });
    }

    const orderIds = matched._orders.map((o) => o.id).filter(Boolean);

    const [
        ordersRes,
        shipmentsRes,
        invoicesRes,
        waMessagesRes,
        commLogsRes,
        autoRunsRes,
    ] = await Promise.all([
        orderIds.length > 0
            ? supabaseAdmin
                  .from('orders')
                  .select('*, order_items(*)')
                  .in('id', orderIds)
                  .order('created_at', { ascending: false })
            : Promise.resolve({ data: [] }),
        orderIds.length > 0
            ? supabaseAdmin
                  .from('shipments')
                  .select('*')
                  .in('order_id', orderIds)
                  .order('created_at', { ascending: false })
            : Promise.resolve({ data: [] }),
        orderIds.length > 0
            ? supabaseAdmin
                  .from('invoices')
                  .select('*')
                  .in('order_id', orderIds)
                  .order('created_at', { ascending: false })
            : matched.id
              ? supabaseAdmin
                    .from('invoices')
                    .select('*')
                    .eq('customer_id', matched.id)
                    .order('created_at', { ascending: false })
              : Promise.resolve({ data: [] }),
        matched.chatId
            ? supabaseAdmin
                  .from('whatsapp_messages')
                  .select('*')
                  .eq('chat_id', matched.chatId)
                  .order('created_at', { ascending: true })
            : Promise.resolve({ data: [] }),
        matched.id
            ? supabaseAdmin
                  .from('communication_logs')
                  .select('*')
                  .eq('customer_id', matched.id)
                  .order('sent_at', { ascending: false })
            : Promise.resolve({ data: [] }),
        matched.id
            ? supabaseAdmin
                  .from('automation_runs')
                  .select('*, automations(id, name, trigger_event)')
                  .eq('customer_id', matched.id)
                  .order('started_at', { ascending: false })
            : Promise.resolve({ data: [] }),
    ]);

    res.json({
        contact: serializeContact(matched),
        orders: ordersRes?.data || [],
        shipments: shipmentsRes?.data || [],
        invoices: invoicesRes?.data || [],
        whatsappMessages: waMessagesRes?.data || [],
        communicationLogs: commLogsRes?.data || [],
        automationRuns: autoRunsRes?.data || [],
        tags: matched.tags,
    });
});

/**
 * POST /api/contacts/:entityType/:entityId/tags
 */
export const addEntityTag = asyncHandler(async (req, res) => {
    const { entityType, entityId } = req.params;
    if (!VALID_ENTITY_TYPES.has(entityType)) {
        return res.status(400).json({ error: 'Invalid entityType. Must be contact, order, or chat.' });
    }
    if (!entityId || !String(entityId).trim()) {
        return res.status(400).json({ error: 'entityId is required.' });
    }

    const { tagId } = req.body;
    const decodedEntityId = decodeURIComponent(entityId).trim();

    const { data, error } = await supabaseAdmin
        .from('entity_tag_assignments')
        .upsert(
            {
                tag_id: tagId,
                entity_type: entityType,
                entity_id: decodedEntityId,
                source: 'manual',
            },
            { onConflict: 'tag_id,entity_type,entity_id' }
        )
        .select('*, customer_tags(id, name, color, category)')
        .single();

    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'contacts.tag.added',
        resourceType: 'entity_tag_assignments',
        resourceId: `${entityType}:${decodedEntityId}`,
        metadata: { tag_id: tagId },
    });

    res.status(201).json({ data });
});

/**
 * DELETE /api/contacts/:entityType/:entityId/tags/:tagId
 */
export const removeEntityTag = asyncHandler(async (req, res) => {
    const { entityType, entityId, tagId } = req.params;
    if (!VALID_ENTITY_TYPES.has(entityType)) {
        return res.status(400).json({ error: 'Invalid entityType. Must be contact, order, or chat.' });
    }
    if (!z.string().uuid().safeParse(tagId).success) {
        return res.status(400).json({ error: 'tagId must be a valid UUID.' });
    }

    const decodedEntityId = decodeURIComponent(entityId).trim();

    const { error } = await supabaseAdmin
        .from('entity_tag_assignments')
        .delete()
        .eq('entity_type', entityType)
        .eq('entity_id', decodedEntityId)
        .eq('tag_id', tagId);

    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'contacts.tag.removed',
        resourceType: 'entity_tag_assignments',
        resourceId: `${entityType}:${decodedEntityId}`,
        metadata: { tag_id: tagId },
    });

    res.status(204).send();
});
