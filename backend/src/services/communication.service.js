// ============================================================================
// services/communication.service.js
// ----------------------------------------------------------------------------
// Unified Communication Service for Swadyum OS:
//   - Reads provider credentials from `integration_credentials` (decrypted via
//     AES-256-GCM cryptoVault) with a short TTL cache and `.env` fallback.
//   - Email Providers: Brevo, Resend, and SMTP (via nodemailer).
//   - WhatsApp Provider: Meta Cloud API with template variable components.
//   - `dispatchMandatoryAlert(eventType, contextData)` for order/payment/
//     shipping alerts configured in `notification_settings`.
// ============================================================================

import nodemailer from 'nodemailer';
import { supabaseAdmin } from '../config/supabaseClient.js';
import { decryptJson } from '../utils/cryptoVault.js';
import { logger } from '../utils/logger.js';

// ====================================================================
// Credential Vault Reader with Short TTL Cache
// ====================================================================

const CRED_CACHE_TTL_MS = 30 * 1000; // 30 seconds
const credentialCache = new Map();

export function invalidateCredentialCache(provider = null) {
    if (provider) {
        credentialCache.delete(provider);
    } else {
        credentialCache.clear();
    }
}

/**
 * Fetches and decrypts a provider's credentials from `integration_credentials`.
 * Returns `null` if not found or inactive.
 */
export async function getVaultCredential(provider) {
    const cached = credentialCache.get(provider);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.value;
    }

    try {
        const { data, error } = await supabaseAdmin
            .from('integration_credentials')
            .select('provider, is_active, config_json, encrypted_secrets')
            .eq('provider', provider)
            .single();

        if (error || !data || !data.is_active) {
            credentialCache.set(provider, { value: null, expiresAt: Date.now() + CRED_CACHE_TTL_MS });
            return null;
        }

        let secrets = {};
        if (data.encrypted_secrets) {
            secrets = decryptJson(data.encrypted_secrets) || {};
        }

        const value = {
            provider: data.provider,
            config: data.config_json || {},
            secrets,
        };
        credentialCache.set(provider, { value, expiresAt: Date.now() + CRED_CACHE_TTL_MS });
        return value;
    } catch (err) {
        logger.warn(`getVaultCredential(${provider}): failed`, { message: err.message });
        return null;
    }
}

async function resolveActiveEmailConfig(providerOverride = null) {
    if (providerOverride) {
        const cred = await getVaultCredential(providerOverride);
        if (cred) return cred;
    } else {
        try {
            const { data } = await supabaseAdmin
                .from('integration_credentials')
                .select('provider, is_active, config_json, encrypted_secrets, updated_at')
                .in('provider', ['email_brevo', 'email_resend', 'email_smtp'])
                .eq('is_active', true)
                .order('updated_at', { ascending: false })
                .limit(1);

            if (data && data.length > 0) {
                const row = data[0];
                const secrets = row.encrypted_secrets ? decryptJson(row.encrypted_secrets) || {} : {};
                return { provider: row.provider, config: row.config_json || {}, secrets };
            }
        } catch (err) {
            logger.warn('resolveActiveEmailConfig: vault lookup failed, falling back to env', { message: err.message });
        }
    }

    // .env fallbacks
    if ((!providerOverride || providerOverride === 'email_brevo') && process.env.BREVO_API_KEY) {
        return {
            provider: 'email_brevo',
            config: {
                sender_name: process.env.EMAIL_SENDER_NAME || 'Swadyum',
                sender_email: process.env.EMAIL_SENDER_ADDRESS || 'no-reply@swadyum.store',
            },
            secrets: { api_key: process.env.BREVO_API_KEY },
        };
    }

    if ((!providerOverride || providerOverride === 'email_resend') && process.env.RESEND_API_KEY) {
        return {
            provider: 'email_resend',
            config: {
                sender_name: process.env.EMAIL_SENDER_NAME || 'Swadyum',
                sender_email: process.env.EMAIL_SENDER_ADDRESS || 'no-reply@swadyum.store',
            },
            secrets: { api_key: process.env.RESEND_API_KEY },
        };
    }

    if ((!providerOverride || providerOverride === 'email_smtp') && process.env.SMTP_HOST) {
        return {
            provider: 'email_smtp',
            config: {
                host: process.env.SMTP_HOST,
                port: Number(process.env.SMTP_PORT || 587),
                secure: process.env.SMTP_SECURE === 'true',
                sender_name: process.env.EMAIL_SENDER_NAME || 'Swadyum',
                sender_email: process.env.EMAIL_SENDER_ADDRESS || process.env.SMTP_USER || 'no-reply@swadyum.store',
                user: process.env.SMTP_USER,
            },
            secrets: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        };
    }

    return null;
}

async function resolveWhatsAppConfig() {
    const vaultCred = await getVaultCredential('whatsapp');
    if (vaultCred) {
        const accessToken = vaultCred.secrets?.access_token || process.env.WHATSAPP_ACCESS_TOKEN;
        const phoneNumberId =
            vaultCred.config?.phone_number_id ||
            vaultCred.secrets?.phone_number_id ||
            process.env.WHATSAPP_PHONE_NUMBER_ID;
        const apiVersion = vaultCred.config?.api_version || 'v19.0';
        if (accessToken && phoneNumberId) {
            return { accessToken, phoneNumberId, apiVersion };
        }
    }

    if (process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
        return {
            accessToken: process.env.WHATSAPP_ACCESS_TOKEN,
            phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
            apiVersion: 'v19.0',
        };
    }

    return null;
}

// ====================================================================
// Template Variable Processing
// ====================================================================

function flattenObject(obj, prefix = '') {
    const result = {};
    for (const [key, value] of Object.entries(obj || {})) {
        const fullKey = prefix ? `${prefix}_${key}` : key;
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            Object.assign(result, flattenObject(value, fullKey));
        }
        result[fullKey] = value;
    }
    return result;
}

function processTemplate(text, data) {
    if (!text) return '';
    let processed = text;
    const flatData = flattenObject(data);

    for (const [key, value] of Object.entries(flatData)) {
        const regex = new RegExp(`{{\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*}}`, 'g');
        processed = processed.replace(regex, value != null ? String(value) : '');
    }
    return processed;
}

/**
 * Resolves Meta WhatsApp template components from `variable_mappings` and `contextData`.
 * Supports mapping shape: `{ body: { "1": "customer_name", "2": "order_id" }, header: { "1": "store_name" } }`.
 */
export function buildWhatsAppComponents(variableMappings, contextData = {}, templateBodyText = '') {
    if (Array.isArray(contextData?.whatsapp_components)) {
        return contextData.whatsapp_components;
    }

    const flat = flattenObject(contextData);
    const components = [];

    if (variableMappings && typeof variableMappings === 'object' && Object.keys(variableMappings).length > 0) {
        for (const compType of ['header', 'body', 'button']) {
            const mapping = variableMappings[compType];
            if (!mapping || typeof mapping !== 'object') continue;

            const sortedKeys = Object.keys(mapping).sort((a, b) => Number(a) - Number(b));
            if (sortedKeys.length === 0) continue;

            const parameters = sortedKeys.map((idx) => {
                const fieldExpr = String(mapping[idx] ?? '').trim();
                let resolved = '';
                if (fieldExpr.startsWith('static:')) {
                    resolved = fieldExpr.slice('static:'.length);
                } else if (fieldExpr) {
                    const val = flat[fieldExpr] ?? contextData?.[fieldExpr];
                    resolved = val != null ? String(val) : '';
                }
                return { type: 'text', text: resolved || '-' };
            });

            if (compType === 'button') {
                components.push({ type: 'button', sub_type: 'url', index: '0', parameters });
            } else {
                components.push({ type: compType, parameters });
            }
        }
        return components;
    }

    // Fallback: extract {{key}} placeholders from templateBodyText in order
    if (templateBodyText) {
        const matches = [...templateBodyText.matchAll(/{{\s*([a-zA-Z0-9_]+)\s*}}/g)];
        if (matches.length > 0) {
            const seen = new Set();
            const params = [];
            for (const m of matches) {
                const key = m[1];
                if (seen.has(key)) continue;
                seen.add(key);
                const val = flat[key] ?? contextData?.[key] ?? '';
                params.push({ type: 'text', text: String(val || '-') });
            }
            if (params.length > 0) {
                components.push({ type: 'body', parameters: params });
            }
        }
    }

    return components;
}

function normalizeWhatsAppPhone(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) return `91${digits}`;
    return digits;
}

// ====================================================================
// Provider Abstraction Layer
// ====================================================================

export const EmailProviders = {
    async brevo(to, subject, html, cred) {
        const apiKey = cred?.secrets?.api_key || process.env.BREVO_API_KEY;
        if (!apiKey) return { success: false, mock: true, messageId: `mock-email-${Date.now()}` };

        const senderName = cred?.config?.sender_name || 'Swadyum';
        const senderEmail = cred?.config?.sender_email || 'no-reply@swadyum.store';

        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                'api-key': apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                sender: { name: senderName, email: senderEmail },
                to: [{ email: to.email, name: to.name || to.email }],
                subject,
                htmlContent: html,
            }),
        });

        if (!response.ok) {
            const errRes = await response.text();
            return { success: false, error: errRes };
        }

        const successRes = await response.json();
        return { success: true, messageId: successRes.messageId || `brevo-${Date.now()}` };
    },

    async resend(to, subject, html, cred) {
        const apiKey = cred?.secrets?.api_key || process.env.RESEND_API_KEY;
        if (!apiKey) return { success: false, mock: true, messageId: `mock-resend-${Date.now()}` };

        const senderName = cred?.config?.sender_name || 'Swadyum';
        const senderEmail = cred?.config?.sender_email || 'no-reply@swadyum.store';

        const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                from: `${senderName} <${senderEmail}>`,
                to: [to.email],
                subject,
                html,
            }),
        });

        if (!response.ok) {
            const errRes = await response.text();
            return { success: false, error: errRes };
        }

        const successRes = await response.json();
        return { success: true, messageId: successRes.id || `resend-${Date.now()}` };
    },

    async smtp(to, subject, html, cred) {
        const host = cred?.config?.host || process.env.SMTP_HOST;
        if (!host) return { success: false, mock: true, messageId: `mock-smtp-${Date.now()}` };

        const port = Number(cred?.config?.port || process.env.SMTP_PORT || 587);
        const secure = cred?.config?.secure !== undefined ? Boolean(cred.config.secure) : port === 465;
        const user = cred?.secrets?.user || cred?.config?.user || process.env.SMTP_USER;
        const pass = cred?.secrets?.pass || process.env.SMTP_PASS;
        const senderName = cred?.config?.sender_name || 'Swadyum';
        const senderEmail = cred?.config?.sender_email || user || 'no-reply@swadyum.store';

        const transporter = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: user && pass ? { user, pass } : undefined,
        });

        const info = await transporter.sendMail({
            from: `"${senderName}" <${senderEmail}>`,
            to: to.name ? `"${to.name}" <${to.email}>` : to.email,
            subject,
            html,
        });

        return { success: true, messageId: info.messageId || `smtp-${Date.now()}` };
    },
};

export const WhatsAppProviders = {
    async meta(phone, template, language, components = []) {
        const cfg = await resolveWhatsAppConfig();
        if (!cfg) {
            return { success: false, mock: true, messageId: `mock-wa-${Date.now()}` };
        }

        const metaUrl = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;
        const cleanPhone = normalizeWhatsAppPhone(phone);

        const templatePayload = {
            name: template.template_id || template.name,
            language: { code: language || 'en_US' },
        };
        if (Array.isArray(components) && components.length > 0) {
            templatePayload.components = components;
        }

        const payload = {
            messaging_product: 'whatsapp',
            to: cleanPhone,
            type: 'template',
            template: templatePayload,
        };

        const response = await fetch(metaUrl, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${cfg.accessToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
        });

        if (!response.ok) {
            const errRes = await response.text();
            return { success: false, error: errRes };
        }

        const successRes = await response.json();
        return { success: true, messageId: successRes.messages?.[0]?.id || `meta-${Date.now()}` };
    },
};

// ====================================================================
// Retry Helper
// ====================================================================

async function withRetry(fn, maxRetries = 3, baseDelayMs = 1500) {
    let lastError;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (error) {
            lastError = error;
            if (attempt < maxRetries) {
                const delay = baseDelayMs * Math.pow(2, attempt - 1);
                await new Promise((resolve) => setTimeout(resolve, delay));
            }
        }
    }
    throw lastError;
}

// ====================================================================
// Communication Service
// ====================================================================

export const CommunicationService = {
    async checkPreference(customerId, channel) {
        if (!customerId) return true;

        try {
            const { data: prefs } = await supabaseAdmin
                .from('communication_preferences')
                .select('*')
                .eq('customer_id', customerId)
                .single();

            if (!prefs) return true;

            if (channel === 'email') return prefs.email_marketing !== false;
            if (channel === 'whatsapp') return prefs.whatsapp_marketing !== false;
            return true;
        } catch {
            return true;
        }
    },

    async isDuplicateMessage(customerId, templateName, automationRunId) {
        if (!automationRunId || !customerId) return false;

        const { data } = await supabaseAdmin
            .from('communication_logs')
            .select('id')
            .eq('customer_id', customerId)
            .eq('template_name', templateName)
            .eq('automation_run_id', automationRunId)
            .in('status', ['Sent', 'Delivered', 'Read'])
            .limit(1);

        return Boolean(data && data.length > 0);
    },

    /**
     * Dispatches a raw email using the currently active vault provider (or override).
     */
    async sendRawEmail({ to, subject, html, providerOverride = null }) {
        const cred = await resolveActiveEmailConfig(providerOverride);
        if (!cred) {
            return { success: false, mock: true, messageId: `mock-email-${Date.now()}` };
        }

        if (cred.provider === 'email_resend') {
            return EmailProviders.resend(to, subject, html, cred);
        }
        if (cred.provider === 'email_smtp') {
            return EmailProviders.smtp(to, subject, html, cred);
        }
        return EmailProviders.brevo(to, subject, html, cred);
    },

    async sendEmail(customer, templateId, contextData = {}, automationRunId = null) {
        try {
            const { data: template, error: tmplError } = await supabaseAdmin
                .from('email_templates')
                .select('*')
                .eq('id', templateId)
                .single();

            if (tmplError || !template) throw new Error('Email template not found');
            if (!customer?.email) throw new Error('Customer email address missing');

            if (automationRunId && customer?.id) {
                const isDup = await this.isDuplicateMessage(customer.id, template.name, automationRunId);
                if (isDup) return true;
            }

            const subject = processTemplate(template.subject, contextData);
            const html = processTemplate(template.body_html, contextData);

            const result = await withRetry(async () => {
                const res = await this.sendRawEmail({
                    to: { email: customer.email, name: customer.full_name || customer.name },
                    subject,
                    html,
                });

                if (res.mock) {
                    logger.info(`[MOCK EMAIL] To: ${customer.email} | Subject: ${subject}`);
                    return { status: 'Sent', providerMessageId: res.messageId };
                }

                if (!res.success) throw new Error(`Email sending failed: ${res.error}`);
                return { status: 'Sent', providerMessageId: res.messageId };
            });

            await supabaseAdmin.from('communication_logs').insert({
                customer_id: customer.id || null,
                channel: 'Email',
                automation_run_id: automationRunId,
                template_name: template.name,
                status: result.status,
                provider_message_id: result.providerMessageId,
            });

            return true;
        } catch (error) {
            logger.error('sendEmail Error', { message: error.message });
            await supabaseAdmin.from('communication_logs').insert({
                customer_id: customer?.id || null,
                channel: 'Email',
                automation_run_id: automationRunId,
                status: 'Failed',
                error_message: error.message,
            });
            throw error;
        }
    },

    async sendWhatsApp(customer, templateId, contextData = {}, automationRunId = null) {
        try {
            const { data: template, error: tmplError } = await supabaseAdmin
                .from('whatsapp_templates')
                .select('*')
                .eq('id', templateId)
                .single();

            if (tmplError || !template) throw new Error('WhatsApp template not found');
            if (!customer?.phone) throw new Error('Customer phone number missing');

            if (automationRunId && customer?.id) {
                const isDup = await this.isDuplicateMessage(customer.id, template.name, automationRunId);
                if (isDup) return true;
            }

            const components = buildWhatsAppComponents(
                contextData?.variable_mappings || template.variable_mappings,
                contextData,
                template.body_text
            );

            const result = await withRetry(async () => {
                const res = await WhatsAppProviders.meta(
                    customer.phone,
                    template,
                    template.language || 'en_US',
                    components
                );

                if (res.mock) {
                    logger.info(`[MOCK WHATSAPP] To: ${customer.phone} | Template: ${template.name}`);
                    return { status: 'Sent', providerMessageId: res.messageId };
                }

                if (!res.success) throw new Error(`WhatsApp sending failed: ${res.error}`);
                return { status: 'Sent', providerMessageId: res.messageId };
            });

            await supabaseAdmin.from('communication_logs').insert({
                customer_id: customer.id || null,
                channel: 'WhatsApp',
                automation_run_id: automationRunId,
                template_name: template.name,
                status: result.status,
                provider_message_id: result.providerMessageId,
            });

            return true;
        } catch (error) {
            logger.error('sendWhatsApp Error', { message: error.message });
            await supabaseAdmin.from('communication_logs').insert({
                customer_id: customer?.id || null,
                channel: 'WhatsApp',
                automation_run_id: automationRunId,
                status: 'Failed',
                error_message: error.message,
            });
            throw error;
        }
    },

    /**
     * Dispatches mandatory transactional alerts configured in `notification_settings`.
     * Supports both WhatsApp templates (with `variable_mappings`) and Email templates.
     */
    async dispatchMandatoryAlert(eventType, contextData = {}) {
        const { data: setting, error } = await supabaseAdmin
            .from('notification_settings')
            .select('*')
            .eq('event_type', eventType)
            .single();

        if (error || !setting) {
            return { skipped: true, reason: `No notification_settings found for ${eventType}` };
        }

        const customerId = contextData.customer_id || contextData.customer?.id || null;
        const orderId = contextData.order_id || contextData.id || null;
        const phone = contextData.customer_phone || contextData.phone || contextData.customer?.phone || null;
        const email = contextData.customer_email || contextData.email || contextData.customer?.email || null;
        const name = contextData.customer_name || contextData.name || contextData.customer?.name || 'Customer';

        const outcomes = { whatsapp: null, email: null };

        // 1. WhatsApp Alert
        if (setting.is_enabled && setting.template_name) {
            if (!phone) {
                await supabaseAdmin.from('notification_logs').insert({
                    setting_id: setting.id,
                    event_type: eventType,
                    customer_id: customerId,
                    order_id: orderId ? String(orderId) : null,
                    phone: null,
                    template_name: setting.template_name,
                    status: 'Skipped',
                    error_reason: 'Customer phone missing',
                });
                outcomes.whatsapp = { status: 'Skipped', reason: 'Missing phone' };
            } else {
                const components = buildWhatsAppComponents(setting.variable_mappings, contextData);
                try {
                    const res = await withRetry(async () => {
                        const r = await WhatsAppProviders.meta(
                            phone,
                            { template_id: setting.template_name, name: setting.template_name },
                            setting.template_language || 'en_US',
                            components
                        );
                        if (!r.success && !r.mock) throw new Error(r.error || 'WhatsApp dispatch failed');
                        return r;
                    });

                    await supabaseAdmin.from('notification_logs').insert({
                        setting_id: setting.id,
                        event_type: eventType,
                        customer_id: customerId,
                        order_id: orderId ? String(orderId) : null,
                        phone: normalizeWhatsAppPhone(phone),
                        template_name: setting.template_name,
                        status: 'Sent',
                    });

                    outcomes.whatsapp = { status: 'Sent', messageId: res.messageId, mock: Boolean(res.mock) };
                } catch (err) {
                    await supabaseAdmin.from('notification_logs').insert({
                        setting_id: setting.id,
                        event_type: eventType,
                        customer_id: customerId,
                        order_id: orderId ? String(orderId) : null,
                        phone: normalizeWhatsAppPhone(phone),
                        template_name: setting.template_name,
                        status: 'Failed',
                        error_reason: err.message,
                    });
                    outcomes.whatsapp = { status: 'Failed', error: err.message };
                }
            }
        }

        // 2. Email Alert
        if (setting.email_enabled && setting.email_template_id && email) {
            try {
                await this.sendEmail(
                    { id: customerId, email, name },
                    setting.email_template_id,
                    contextData,
                    null
                );
                outcomes.email = { status: 'Sent' };
            } catch (err) {
                outcomes.email = { status: 'Failed', error: err.message };
            }
        }

        if (outcomes.whatsapp || outcomes.email) {
            await supabaseAdmin
                .from('notification_settings')
                .update({ last_triggered_at: new Date().toISOString() })
                .eq('id', setting.id);
        }

        return outcomes;
    },
};

export const dispatchMandatoryAlert = CommunicationService.dispatchMandatoryAlert.bind(CommunicationService);
