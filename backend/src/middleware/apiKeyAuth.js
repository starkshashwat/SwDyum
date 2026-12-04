// ============================================================================
// middleware/apiKeyAuth.js
// ----------------------------------------------------------------------------
// Validates scoped Swadyum API keys (`swk_live_...`) against the
// `admin_api_keys` table using SHA-256 hashes (never plaintext storage).
// ============================================================================

import { supabaseAdmin } from '../config/supabaseClient.js';
import { hashApiKey } from '../utils/cryptoVault.js';
import { logger } from '../utils/logger.js';

/**
 * Extracts a raw `swk_live_...` key from `x-api-key` or `Authorization: Bearer swk_live_...`.
 * @param {import('express').Request} req
 * @returns {string|null}
 */
export function extractApiKey(req) {
    const headerKey = req.headers['x-api-key'];
    if (typeof headerKey === 'string' && headerKey.trim()) {
        return headerKey.trim();
    }

    const authHeader = req.headers.authorization || req.headers.Authorization;
    if (typeof authHeader === 'string') {
        const [scheme, token] = authHeader.split(' ');
        if (scheme === 'Bearer' && token && token.trim().startsWith('swk_live_')) {
            return token.trim();
        }
    }

    return null;
}

/**
 * Verifies a raw API key against `admin_api_keys` and checks optional scope.
 * @param {string} rawKey
 * @param {string|null} [requiredScope=null]
 * @returns {Promise<{ valid: boolean, apiKey?: object, status?: number, error?: string }>}
 */
export async function verifyApiKeyToken(rawKey, requiredScope = null) {
    if (!rawKey || typeof rawKey !== 'string' || !rawKey.startsWith('swk_live_')) {
        return { valid: false, status: 401, error: 'Invalid API key format.' };
    }

    const keyHash = hashApiKey(rawKey);

    try {
        const { data: record, error } = await supabaseAdmin
            .from('admin_api_keys')
            .select('id, name, key_prefix, scopes, created_by, expires_at, is_active')
            .eq('key_hash', keyHash)
            .single();

        if (error || !record) {
            return { valid: false, status: 401, error: 'Invalid API key.' };
        }

        if (!record.is_active) {
            return { valid: false, status: 401, error: 'API key has been revoked.' };
        }

        if (record.expires_at && new Date(record.expires_at) <= new Date()) {
            return { valid: false, status: 401, error: 'API key has expired.' };
        }

        if (requiredScope) {
            const scopes = Array.isArray(record.scopes) ? record.scopes : [];
            const hasScope = scopes.includes('*') || scopes.includes(requiredScope);
            if (!hasScope) {
                return {
                    valid: false,
                    status: 403,
                    error: `Forbidden: API key lacks required scope "${requiredScope}".`,
                };
            }
        }

        // Update last_used_at asynchronously without blocking the request
        supabaseAdmin
            .from('admin_api_keys')
            .update({ last_used_at: new Date().toISOString() })
            .eq('id', record.id)
            .then(() => {})
            .catch((err) => logger.warn('apiKeyAuth: failed to update last_used_at', { message: err.message }));

        return { valid: true, apiKey: record };
    } catch (err) {
        logger.error('verifyApiKeyToken: unexpected error', { message: err.message });
        return { valid: false, status: 500, error: 'Unable to validate API key.' };
    }
}

/**
 * Express middleware that requires a valid scoped API key.
 * @param {string|null} [requiredScope=null]
 */
export function requireApiKey(requiredScope = null) {
    return async (req, res, next) => {
        const rawKey = extractApiKey(req);
        if (!rawKey) {
            return res.status(401).json({ error: 'Missing API key.' });
        }

        const result = await verifyApiKeyToken(rawKey, requiredScope);
        if (!result.valid) {
            return res.status(result.status || 401).json({ error: result.error });
        }

        req.apiKey = result.apiKey;
        req.authType = 'api_key';
        req.user = {
            id: result.apiKey.created_by || null,
            email: `apikey:${result.apiKey.key_prefix}`,
        };
        req.profile = {
            id: result.apiKey.created_by || null,
            role: 'Admin',
            admin_role: 'Admin',
            name: result.apiKey.name,
            email: `apikey:${result.apiKey.key_prefix}`,
        };

        return next();
    };
}
