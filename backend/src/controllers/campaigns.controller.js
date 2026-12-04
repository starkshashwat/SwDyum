// ============================================================================
// controllers/campaigns.controller.js
// ----------------------------------------------------------------------------
// Broadcast Campaigns controller (WhatsApp & Email segment broadcasts).
// ============================================================================

import { z } from 'zod';
import { supabaseAdmin } from '../config/supabaseClient.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { logAdminAudit } from '../middleware/auditLogger.js';
import { CommunicationService } from '../services/communication.service.js';
import { buildMergedContacts } from './contacts.controller.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const createCampaignSchema = z.object({
    name: z.string().trim().min(1, 'Campaign name is required.').max(200),
    channel: z.enum(['whatsapp', 'email']),
    segment_tag_ids: z.array(z.string().uuid('Each segment tag ID must be a valid UUID.')).optional().default([]),
    template_id: z.string().trim().min(1, 'Template ID is required.').max(255),
    template_name: z.string().trim().max(255).nullable().optional(),
    scheduled_at: z
        .string()
        .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'Must be a valid ISO datetime.' })
        .nullable()
        .optional(),
});

async function resolveTemplateRecordId(channel, templateIdOrName) {
    if (!templateIdOrName) return null;
    if (UUID_RE.test(templateIdOrName)) return templateIdOrName;

    if (channel === 'whatsapp') {
        const { data } = await supabaseAdmin
            .from('whatsapp_templates')
            .select('id')
            .or(`name.eq.${templateIdOrName},template_id.eq.${templateIdOrName}`)
            .limit(1)
            .single();
        return data?.id || templateIdOrName;
    }

    const { data } = await supabaseAdmin
        .from('email_templates')
        .select('id')
        .eq('name', templateIdOrName)
        .limit(1)
        .single();
    return data?.id || templateIdOrName;
}

/**
 * GET /api/campaigns
 */
export const listCampaigns = asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('broadcast_campaigns')
        .select('*')
        .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ data: data || [] });
});

/**
 * POST /api/campaigns
 */
export const createCampaign = asyncHandler(async (req, res) => {
    const { name, channel, segment_tag_ids, template_id, template_name, scheduled_at } = req.body;

    const { data, error } = await supabaseAdmin
        .from('broadcast_campaigns')
        .insert({
            name,
            channel,
            segment_tag_ids: segment_tag_ids || [],
            template_id,
            template_name: template_name || null,
            scheduled_at: scheduled_at || null,
            status: scheduled_at ? 'Scheduled' : 'Draft',
            created_by: req.user?.id || null,
        })
        .select('*')
        .single();

    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'campaigns.created',
        resourceType: 'broadcast_campaigns',
        resourceId: data.id,
        metadata: { name, channel, segment_tag_ids },
    });

    res.status(201).json({ data });
});

/**
 * POST /api/campaigns/:id/send
 */
export const sendCampaign = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const { data: campaign, error: fetchErr } = await supabaseAdmin
        .from('broadcast_campaigns')
        .select('*')
        .eq('id', id)
        .single();

    if (fetchErr || !campaign) {
        return res.status(404).json({ error: 'Campaign not found.' });
    }

    if (campaign.status === 'Sending') {
        return res.status(409).json({ error: 'Campaign is already sending.' });
    }

    await supabaseAdmin
        .from('broadcast_campaigns')
        .update({ status: 'Sending' })
        .eq('id', id);

    try {
        const { contacts } = await buildMergedContacts();
        const tagSet = new Set(Array.isArray(campaign.segment_tag_ids) ? campaign.segment_tag_ids : []);

        const recipients = contacts.filter((c) => {
            const hasChannelTarget = campaign.channel === 'whatsapp' ? Boolean(c.phone) : Boolean(c.email);
            if (!hasChannelTarget) return false;
            if (tagSet.size === 0) return true;
            return (c.tags || []).some((t) => tagSet.has(t.id));
        });

        await supabaseAdmin
            .from('broadcast_campaigns')
            .update({ total_recipients: recipients.length })
            .eq('id', id);

        const resolvedTemplateId = await resolveTemplateRecordId(campaign.channel, campaign.template_id);
        let sentCount = 0;
        let failedCount = 0;

        for (const recipient of recipients) {
            try {
                if (recipient.id) {
                    const allowed = await CommunicationService.checkPreference(recipient.id, campaign.channel);
                    if (!allowed) {
                        continue;
                    }
                }

                const customerPayload = {
                    id: recipient.id || null,
                    name: recipient.name || 'Customer',
                    full_name: recipient.name || 'Customer',
                    phone: recipient.phone || null,
                    email: recipient.email || null,
                };

                const contextData = {
                    customer_name: customerPayload.name,
                    name: customerPayload.name,
                    customer_email: customerPayload.email,
                    customer_phone: customerPayload.phone,
                    campaign_id: campaign.id,
                    campaign_name: campaign.name,
                };

                if (campaign.channel === 'whatsapp') {
                    await CommunicationService.sendWhatsApp(customerPayload, resolvedTemplateId, contextData, null);
                } else {
                    await CommunicationService.sendEmail(customerPayload, resolvedTemplateId, contextData, null);
                }
                sentCount += 1;
            } catch {
                failedCount += 1;
            }
        }

        const { data: updated, error: updErr } = await supabaseAdmin
            .from('broadcast_campaigns')
            .update({
                total_recipients: recipients.length,
                sent_count: sentCount,
                failed_count: failedCount,
                status: 'Completed',
                completed_at: new Date().toISOString(),
            })
            .eq('id', id)
            .select('*')
            .single();

        if (updErr) throw updErr;

        await logAdminAudit({
            req,
            action: 'campaigns.sent',
            resourceType: 'broadcast_campaigns',
            resourceId: id,
            metadata: {
                channel: campaign.channel,
                total_recipients: recipients.length,
                sent_count: sentCount,
                failed_count: failedCount,
            },
        });

        res.json({ data: updated });
    } catch (err) {
        await supabaseAdmin
            .from('broadcast_campaigns')
            .update({ status: 'Failed' })
            .eq('id', id);
        throw err;
    }
});
