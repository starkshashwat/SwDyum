// ============================================================================
// controllers/settings.controller.js
// ----------------------------------------------------------------------------
// Swadyum OS Settings, Encrypted Integration Vault, Mandatory Alerts,
// Universal Tag Manager, Scoped API Keys, and Audit Log Viewer.
// ============================================================================

import { z } from 'zod';
import { supabaseAdmin } from '../config/supabaseClient.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { encryptJson, decryptJson, generateApiKey } from '../utils/cryptoVault.js';
import { logAdminAudit, getClientIp } from '../middleware/auditLogger.js';
import { normalizeIp } from './auth.controller.js';
import {
    CommunicationService,
    getVaultCredential,
    invalidateCredentialCache,
} from '../services/communication.service.js';

const VALID_PROVIDERS = ['whatsapp', 'email_brevo', 'email_resend', 'email_smtp', 'velocity', 'razorpay'];

// ============================================================================
// Zod Schemas
// ============================================================================

export const updateStoreSettingsSchema = z.object({
    store_name: z.string().trim().min(1).max(120).optional(),
    tagline: z.string().trim().max(200).nullable().optional(),
    support_email: z.string().trim().email().max(200).nullable().optional(),
    support_phone: z.string().trim().max(40).nullable().optional(),
    business_state: z.string().trim().min(1).max(80).optional(),
    gstin: z.string().trim().max(20).nullable().optional(),
    fssai_number: z.string().trim().max(30).nullable().optional(),
    default_hsn: z.string().trim().min(2).max(20).optional(),
    gst_rate_percent: z.coerce.number().min(0).max(50).optional(),
    cod_enabled: z.boolean().optional(),
    cod_fee: z.coerce.number().min(0).max(10000).optional(),
    free_shipping_threshold: z.coerce.number().min(0).max(1000000).optional(),
    flat_shipping_fee: z.coerce.number().min(0).max(10000).optional(),
    idle_timeout_minutes: z.coerce.number().int().min(5).max(1440).optional(),
    require_mfa_for_admins: z.boolean().optional(),
    admin_email_allowlist: z.array(z.string().trim().email()).optional(),
});

export const saveVaultSchema = z.object({
    is_active: z.boolean().optional(),
    config_json: z.record(z.any()).optional(),
    secrets: z.record(z.any()).optional(),
});

export const updateAlertSchema = z.object({
    is_enabled: z.boolean().optional(),
    template_name: z.string().trim().max(255).nullable().optional(),
    template_language: z.string().trim().max(50).nullable().optional(),
    variable_mappings: z.record(z.any()).optional(),
    email_enabled: z.boolean().optional(),
    email_template_id: z.string().uuid().nullable().optional(),
    conditions: z.record(z.any()).optional(),
});

export const tagSchema = z.object({
    name: z.string().trim().min(1).max(60),
    description: z.string().trim().max(300).nullable().optional(),
    color: z
        .string()
        .trim()
        .regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex code like #0A5A32.')
        .default('#0A5A32'),
    category: z.string().trim().max(40).default('general'),
});

export const createApiKeySchema = z.object({
    name: z.string().trim().min(1).max(100),
    scopes: z.array(z.string().trim().min(1).max(80)).min(1, 'Select at least one scope.'),
    expires_at: z
        .string()
        .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'Must be a valid ISO datetime.' })
        .nullable()
        .optional(),
});

// ============================================================================
// 1. Store Settings
// ============================================================================

export const getStoreSettings = asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('store_settings')
        .select('*')
        .eq('id', 'default')
        .single();

    if (error && error.code !== 'PGRST116') throw error;

    res.json({
        data: data || {
            id: 'default',
            store_name: 'Swadyum',
            tagline: 'Authentic Bihari Pickles',
            support_email: 'support@swadyum.store',
            support_phone: '+91 9999999999',
            business_state: 'Bihar',
            gstin: '',
            fssai_number: '',
            default_hsn: '20019000',
            gst_rate_percent: 12,
            cod_enabled: false,
            cod_fee: 0,
            free_shipping_threshold: 799,
            flat_shipping_fee: 50,
            idle_timeout_minutes: 30,
            require_mfa_for_admins: false,
            admin_email_allowlist: [],
        },
    });
});

export const updateStoreSettings = asyncHandler(async (req, res) => {
    const updates = {
        ...req.body,
        id: 'default',
        updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabaseAdmin
        .from('store_settings')
        .upsert(updates, { onConflict: 'id' })
        .select('*')
        .single();

    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'settings.store.updated',
        resourceType: 'store_settings',
        resourceId: 'default',
        metadata: { updated_fields: Object.keys(req.body) },
    });

    res.json({ data });
});

// ============================================================================
// 2. Encrypted Integration Vault
// ============================================================================

function hasEnvFallback(provider) {
    switch (provider) {
        case 'whatsapp':
            return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
        case 'email_brevo':
            return Boolean(process.env.BREVO_API_KEY);
        case 'email_resend':
            return Boolean(process.env.RESEND_API_KEY);
        case 'email_smtp':
            return Boolean(process.env.SMTP_HOST);
        case 'velocity':
            return Boolean(process.env.VELOCITY_USERNAME && process.env.VELOCITY_PASSWORD);
        case 'razorpay':
            return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
        default:
            return false;
    }
}

function extractLastFour(secretsObj) {
    if (!secretsObj || typeof secretsObj !== 'object') return null;
    const priorityKeys = ['api_key', 'access_token', 'key_secret', 'password', 'pass', 'username', 'key_id'];
    for (const k of priorityKeys) {
        const val = secretsObj[k];
        if (typeof val === 'string' && val.trim().length > 0) {
            return val.trim().slice(-4);
        }
    }
    for (const val of Object.values(secretsObj)) {
        if (typeof val === 'string' && val.trim().length > 0) {
            return val.trim().slice(-4);
        }
    }
    return null;
}

export const getVaultStatus = asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('integration_credentials')
        .select('id, provider, is_active, config_json, encrypted_secrets, key_last_four, test_status, last_tested_at, updated_at');

    if (error) throw error;

    const byProvider = new Map((data || []).map((row) => [row.provider, row]));

    const result = VALID_PROVIDERS.map((provider) => {
        const row = byProvider.get(provider);
        return {
            provider,
            is_active: row ? row.is_active : false,
            configured: Boolean(row?.encrypted_secrets || row?.key_last_four),
            env_fallback_configured: hasEnvFallback(provider),
            config_json: row?.config_json || {},
            key_last_four: row?.key_last_four || null,
            test_status: row?.test_status || 'not_tested',
            last_tested_at: row?.last_tested_at || null,
            updated_at: row?.updated_at || null,
        };
    });

    res.json({ data: result });
});

export const saveVaultProvider = asyncHandler(async (req, res) => {
    const { provider } = req.params;
    if (!VALID_PROVIDERS.includes(provider)) {
        return res.status(400).json({ error: `Unsupported integration provider: ${provider}` });
    }

    const { is_active, config_json, secrets } = req.body;

    // Fetch existing row so partial secret edits preserve existing encrypted values
    const { data: existing } = await supabaseAdmin
        .from('integration_credentials')
        .select('is_active, config_json, encrypted_secrets, key_last_four')
        .eq('provider', provider)
        .single();

    let mergedSecrets = {};
    if (existing?.encrypted_secrets) {
        try {
            mergedSecrets = decryptJson(existing.encrypted_secrets) || {};
        } catch {
            mergedSecrets = {};
        }
    }

    let hasNewSecrets = false;
    if (secrets && typeof secrets === 'object') {
        for (const [k, v] of Object.entries(secrets)) {
            if (v !== undefined && v !== null && String(v).trim() !== '') {
                mergedSecrets[k] = typeof v === 'string' ? v.trim() : v;
                hasNewSecrets = true;
            }
        }
    }

    const encryptedSecrets =
        Object.keys(mergedSecrets).length > 0 ? encryptJson(mergedSecrets) : existing?.encrypted_secrets || null;
    const keyLastFour = hasNewSecrets
        ? extractLastFour(mergedSecrets) || existing?.key_last_four || null
        : existing?.key_last_four || null;

    const mergedConfig = {
        ...(existing?.config_json || {}),
        ...(config_json || {}),
    };

    const payload = {
        provider,
        is_active: is_active !== undefined ? is_active : existing?.is_active ?? true,
        config_json: mergedConfig,
        encrypted_secrets: encryptedSecrets,
        key_last_four: keyLastFour,
        updated_by: req.user?.id || null,
        updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabaseAdmin
        .from('integration_credentials')
        .upsert(payload, { onConflict: 'provider' })
        .select('id, provider, is_active, config_json, key_last_four, test_status, last_tested_at, updated_at')
        .single();

    if (error) throw error;

    invalidateCredentialCache(provider);

    await logAdminAudit({
        req,
        action: 'settings.vault.updated',
        resourceType: 'integration_credentials',
        resourceId: provider,
        metadata: {
            is_active: data.is_active,
            config_keys: Object.keys(mergedConfig),
            secrets_updated: hasNewSecrets,
        },
    });

    res.json({
        data: {
            ...data,
            configured: Boolean(encryptedSecrets),
        },
    });
});

export const testVaultProvider = asyncHandler(async (req, res) => {
    const { provider } = req.params;
    if (!VALID_PROVIDERS.includes(provider)) {
        return res.status(400).json({ error: `Unsupported integration provider: ${provider}` });
    }

    let testSuccess = false;
    let message = '';
    let details = {};

    try {
        if (provider === 'whatsapp') {
            const cred = await getVaultCredential('whatsapp');
            const accessToken = cred?.secrets?.access_token || process.env.WHATSAPP_ACCESS_TOKEN;
            const phoneNumberId =
                cred?.config?.phone_number_id || cred?.secrets?.phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID;
            const apiVersion = cred?.config?.api_version || 'v19.0';

            if (!accessToken || !phoneNumberId) {
                throw new Error('Missing WhatsApp Access Token or Phone Number ID.');
            }

            const resp = await fetch(
                `https://graph.facebook.com/${apiVersion}/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
                { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            const json = await resp.json();
            if (!resp.ok) {
                throw new Error(json?.error?.message || `Meta Graph API returned HTTP ${resp.status}`);
            }
            testSuccess = true;
            message = `Connected to ${json.verified_name || 'WhatsApp Business'} (${json.display_phone_number || phoneNumberId}).`;
            details = { verified_name: json.verified_name, display_phone_number: json.display_phone_number };
        } else if (provider === 'email_brevo' || provider === 'email_resend' || provider === 'email_smtp') {
            const targetEmail = req.body?.testEmail || req.profile?.email || req.user?.email;
            if (!targetEmail) {
                throw new Error('Provide a testEmail address to send the verification email.');
            }

            const result = await CommunicationService.sendRawEmail({
                to: { email: targetEmail, name: req.profile?.name || 'Swadyum Admin' },
                subject: `Swadyum OS — ${provider.replace('email_', '').toUpperCase()} Vault Test`,
                html: `<div style="font-family:sans-serif;padding:16px"><h2>Swadyum Integration Verified</h2><p>Your <strong>${provider}</strong> integration test succeeded at ${new Date().toISOString()}.</p></div>`,
                providerOverride: provider,
            });

            if (result.mock) {
                throw new Error(`No active credentials configured for ${provider}.`);
            }
            if (!result.success) {
                throw new Error(result.error || 'Email test failed.');
            }
            testSuccess = true;
            message = `Test email sent to ${targetEmail} (messageId: ${result.messageId}).`;
            details = { messageId: result.messageId };
        } else if (provider === 'velocity') {
            const cred = await getVaultCredential('velocity');
            let username = cred?.secrets?.username || cred?.config?.username || process.env.VELOCITY_USERNAME;
            const password = cred?.secrets?.password || process.env.VELOCITY_PASSWORD;
            if (!username || !password) {
                throw new Error('Velocity username and password are required.');
            }
            username = String(username).trim();
            if (/^\d{10}$/.test(username)) username = `+91${username}`;

            const baseUrl = process.env.VELOCITY_BASE_URL || 'https://shazam.velocity.in';
            const resp = await fetch(`${baseUrl}/custom/api/v1/auth-token`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
            });
            const json = await resp.json();
            if (!resp.ok || !json?.token) {
                throw new Error(json?.message || json?.error || `Velocity auth failed (HTTP ${resp.status})`);
            }
            testSuccess = true;
            message = 'Velocity authentication succeeded.';
        } else if (provider === 'razorpay') {
            const cred = await getVaultCredential('razorpay');
            const keyId = cred?.config?.key_id || cred?.secrets?.key_id || process.env.RAZORPAY_KEY_ID;
            const keySecret = cred?.secrets?.key_secret || process.env.RAZORPAY_KEY_SECRET;
            if (!keyId || !keySecret) {
                throw new Error('Razorpay Key ID and Key Secret are required.');
            }

            const basic = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
            const resp = await fetch('https://api.razorpay.com/v1/orders?count=1', {
                headers: { Authorization: `Basic ${basic}` },
            });
            const json = await resp.json();
            if (!resp.ok) {
                throw new Error(json?.error?.description || `Razorpay API returned HTTP ${resp.status}`);
            }
            testSuccess = true;
            message = 'Razorpay API credentials verified.';
        }
    } catch (err) {
        testSuccess = false;
        message = err.message || 'Connection test failed.';
    }

    const now = new Date().toISOString();
    const status = testSuccess ? 'connected' : 'failed';

    await supabaseAdmin
        .from('integration_credentials')
        .update({ test_status: status, last_tested_at: now, updated_at: now })
        .eq('provider', provider);

    await logAdminAudit({
        req,
        action: 'settings.vault.tested',
        resourceType: 'integration_credentials',
        resourceId: provider,
        metadata: { status, message },
    });

    if (!testSuccess) {
        return res.status(400).json({ success: false, status, error: message });
    }

    res.json({ success: true, status, message, details, last_tested_at: now });
});

// ============================================================================
// 3. Mandatory Alerts (notification_settings)
// ============================================================================

export const listAlerts = asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('notification_settings')
        .select('*')
        .order('category', { ascending: true })
        .order('event_type', { ascending: true });

    if (error) throw error;
    res.json({ data: data || [] });
});

export const updateAlert = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { data, error } = await supabaseAdmin
        .from('notification_settings')
        .update({ ...req.body, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .single();

    if (error) {
        if (error.code === 'PGRST116') return res.status(404).json({ error: 'Alert setting not found.' });
        throw error;
    }

    await logAdminAudit({
        req,
        action: 'settings.alert.updated',
        resourceType: 'notification_settings',
        resourceId: id,
        metadata: { event_type: data.event_type, is_enabled: data.is_enabled, email_enabled: data.email_enabled },
    });

    res.json({ data });
});

// ============================================================================
// 4. Universal Tag Manager (customer_tags)
// ============================================================================

export const listTags = asyncHandler(async (req, res) => {
    const { data: tags, error } = await supabaseAdmin
        .from('customer_tags')
        .select('*')
        .order('name', { ascending: true });

    if (error) throw error;

    const usageMap = new Map();
    try {
        const [{ data: entityRows }, { data: custRows }] = await Promise.all([
            supabaseAdmin.from('entity_tag_assignments').select('tag_id'),
            supabaseAdmin.from('customer_tag_assignments').select('tag_id'),
        ]);
        for (const r of entityRows || []) {
            usageMap.set(r.tag_id, (usageMap.get(r.tag_id) || 0) + 1);
        }
        for (const r of custRows || []) {
            usageMap.set(r.tag_id, (usageMap.get(r.tag_id) || 0) + 1);
        }
    } catch {
        // Optional enrichment if entity_tag_assignments is not yet migrated
    }

    const enriched = (tags || []).map((t) => ({
        ...t,
        usage_count: usageMap.get(t.id) || 0,
    }));

    res.json({ data: enriched });
});

export const createTag = asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('customer_tags')
        .insert(req.body)
        .select('*')
        .single();

    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'settings.tag.created',
        resourceType: 'customer_tags',
        resourceId: data.id,
        metadata: { name: data.name, color: data.color, category: data.category },
    });

    res.status(201).json({ data });
});

export const updateTag = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { data, error } = await supabaseAdmin
        .from('customer_tags')
        .update(req.body)
        .eq('id', id)
        .select('*')
        .single();

    if (error) {
        if (error.code === 'PGRST116') return res.status(404).json({ error: 'Tag not found.' });
        throw error;
    }

    await logAdminAudit({
        req,
        action: 'settings.tag.updated',
        resourceType: 'customer_tags',
        resourceId: id,
        metadata: req.body,
    });

    res.json({ data });
});

export const deleteTag = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { error } = await supabaseAdmin.from('customer_tags').delete().eq('id', id);
    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'settings.tag.deleted',
        resourceType: 'customer_tags',
        resourceId: id,
    });

    res.status(204).send();
});

// ============================================================================
// 5. Scoped API Keys (admin_api_keys)
// ============================================================================

export const listApiKeys = asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('admin_api_keys')
        .select('id, name, key_prefix, scopes, created_by, last_used_at, expires_at, is_active, created_at')
        .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ data: data || [] });
});

export const createApiKey = asyncHandler(async (req, res) => {
    const { name, scopes, expires_at } = req.body;
    const { rawKey, prefix, hash } = generateApiKey();

    const { data, error } = await supabaseAdmin
        .from('admin_api_keys')
        .insert({
            name,
            key_prefix: prefix,
            key_hash: hash,
            scopes,
            created_by: req.user?.id || null,
            expires_at: expires_at || null,
            is_active: true,
        })
        .select('id, name, key_prefix, scopes, created_by, last_used_at, expires_at, is_active, created_at')
        .single();

    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'settings.api_key.created',
        resourceType: 'admin_api_keys',
        resourceId: data.id,
        metadata: { name, scopes, key_prefix: prefix },
    });

    res.status(201).json({ data, rawKey });
});

export const revokeApiKey = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { data, error } = await supabaseAdmin
        .from('admin_api_keys')
        .update({ is_active: false })
        .eq('id', id)
        .select('id, name, key_prefix, is_active')
        .single();

    if (error) {
        if (error.code === 'PGRST116') return res.status(404).json({ error: 'API key not found.' });
        throw error;
    }

    await logAdminAudit({
        req,
        action: 'settings.api_key.revoked',
        resourceType: 'admin_api_keys',
        resourceId: id,
        metadata: { name: data.name, key_prefix: data.key_prefix },
    });

    res.json({ data });
});

// ============================================================================
// 6. Paginated Admin Audit Logs
// ============================================================================

export const listAuditLogs = asyncHandler(async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '25', 10)));
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const { search, actor_type, action } = req.query;

    let query = supabaseAdmin
        .from('admin_audit_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);

    if (actor_type) query = query.eq('actor_type', actor_type);
    if (action) query = query.ilike('action', `%${action}%`);
    if (search) {
        query = query.or(`actor_email.ilike.%${search}%,action.ilike.%${search}%,resource_type.ilike.%${search}%`);
    }

    const { data, error, count } = await query;
    if (error) throw error;

    res.json({
        data: data || [],
        pagination: { page, limit, total: count || 0 },
    });
});

// ============================================================================
// 7. Admin Trusted IPs (2FA Bypass Management)
// ============================================================================

function isSuperAdminProfile(profile) {
    const r = String(profile?.role || '').trim().toLowerCase();
    const ar = String(profile?.admin_role || '').trim().toLowerCase();
    return r === 'super_admin' || r === 'super admin' || ar === 'super_admin' || ar === 'super admin';
}

export { normalizeIp };

export const listTrustedIps = asyncHandler(async (req, res) => {
    const isSuper = isSuperAdminProfile(req.profile);
    const currentIp = normalizeIp(getClientIp(req));

    let query = supabaseAdmin
        .from('admin_trusted_ips')
        .select('*')
        .order('last_seen_at', { ascending: false });

    if (!isSuper) {
        query = query.eq('user_id', req.user.id);
    }

    const { data: rows, error } = await query;
    if (error) throw error;

    const list = rows || [];
    let profileMap = new Map();
    if (isSuper && list.length > 0) {
        const userIds = [...new Set(list.map((r) => r.user_id).filter(Boolean))];
        if (userIds.length > 0) {
            const { data: profiles } = await supabaseAdmin
                .from('profiles')
                .select('id, email, name')
                .in('id', userIds);
            profileMap = new Map((profiles || []).map((p) => [p.id, p]));
        }
    }

    const enriched = list.map((row) => {
        const prof = isSuper
            ? profileMap.get(row.user_id) || null
            : { id: req.user.id, email: req.profile?.email || req.user?.email || null, name: req.profile?.name || null };
        return {
            ...row,
            email: prof?.email || null,
            name: prof?.name || null,
            profile: prof,
        };
    });

    res.json({ data: enriched, currentIp });
});

export const revokeTrustedIp = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { data: row, error: fetchErr } = await supabaseAdmin
        .from('admin_trusted_ips')
        .select('*')
        .eq('id', id)
        .single();

    if (fetchErr || !row) {
        return res.status(404).json({ error: 'Trusted IP record not found.' });
    }

    if (!isSuperAdminProfile(req.profile) && row.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden: you can only revoke your own trusted IPs.' });
    }

    const { error: delErr } = await supabaseAdmin
        .from('admin_trusted_ips')
        .delete()
        .eq('id', id);

    if (delErr) throw delErr;

    await logAdminAudit({
        req,
        action: 'admin.trusted_ip.revoked',
        resourceType: 'admin_trusted_ips',
        resourceId: id,
        metadata: { ip_address: row.ip_address, target_user_id: row.user_id },
    });

    res.status(204).send();
});
