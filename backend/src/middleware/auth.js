// ============================================================================
// middleware/auth.js
// ----------------------------------------------------------------------------
// Verifies the `Authorization: Bearer <token>` header against Supabase Auth
// using the ANON-key client's supabase.auth.getUser(token) method, and
// provides `requireAuthOrApiKey(requiredScope)` for routes accessible by both
// authenticated admin JWT sessions and scoped `swk_live_...` API keys.
// ============================================================================

import { supabaseAnon, supabaseAdmin } from '../config/supabaseClient.js';
import { logger } from '../utils/logger.js';
import { extractApiKey, verifyApiKeyToken } from './apiKeyAuth.js';

const ADMIN_ROLES = ['Admin', 'Editor', 'Super Admin', 'super_admin', 'admin', 'editor'];

/**
 * Extracts the bearer token from the Authorization header.
 * @param {import('express').Request} req
 * @returns {string|null} the raw token string, or null if not present/malformed.
 */
function extractBearerToken(req) {
    const header = req.headers.authorization || req.headers.Authorization;
    if (!header || typeof header !== 'string') return null;

    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) return null;

    return token.trim();
}

/**
 * requireAuth
 * Express middleware. Requires a valid bearer token. On success, attaches
 * the verified Supabase user object to `req.user` and calls next(). On
 * failure (missing header, invalid/expired token), responds 401 JSON and
 * does NOT call next().
 */
export async function requireAuth(req, res, next) {
    const token = extractBearerToken(req);

    if (!token) {
        return res.status(401).json({ error: 'Missing or malformed Authorization header. Expected "Bearer <token>".' });
    }

    try {
        const { data, error } = await supabaseAnon.auth.getUser(token);

        if (error || !data?.user) {
            return res.status(401).json({ error: 'Invalid or expired authentication token.' });
        }

        req.user = data.user;
        req.token = token;
        req.authType = 'jwt';

        return next();
    } catch (err) {
        logger.error('requireAuth: unexpected error verifying token', { message: err.message });
        return res.status(401).json({ error: 'Unable to verify authentication token.' });
    }
}

/**
 * optionalAuth
 * Express middleware. If a valid bearer token is present, attaches
 * `req.user` (same as requireAuth). If the header is missing or the token
 * is invalid, silently proceeds with `req.user` left undefined.
 */
export async function optionalAuth(req, res, next) {
    const token = extractBearerToken(req);

    if (!token) {
        return next();
    }

    try {
        const { data, error } = await supabaseAnon.auth.getUser(token);
        if (!error && data?.user) {
            req.user = data.user;
            req.token = token;
            req.authType = 'jwt';
        }
    } catch (err) {
        logger.warn('optionalAuth: token present but verification failed', { message: err.message });
    }

    return next();
}

/**
 * requireAuthOrApiKey(requiredScope)
 * Accepts EITHER:
 *   1. `x-api-key: swk_live_...` or `Authorization: Bearer swk_live_...`
 *      validated against `admin_api_keys` (active, non-expired, matching scope)
 *   2. `Authorization: Bearer <supabase_jwt>` validated via Supabase Auth +
 *      `profiles` admin/editor check.
 * @param {string|null} [requiredScope=null]
 */
export function requireAuthOrApiKey(requiredScope = null) {
    return async (req, res, next) => {
        const rawApiKey = extractApiKey(req);
        if (rawApiKey) {
            const result = await verifyApiKeyToken(rawApiKey, requiredScope);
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
        }

        const token = extractBearerToken(req);
        if (!token) {
            return res.status(401).json({
                error: 'Missing authentication. Provide Bearer JWT or x-api-key header.',
            });
        }

        try {
            const { data, error } = await supabaseAnon.auth.getUser(token);
            if (error || !data?.user) {
                return res.status(401).json({ error: 'Invalid or expired authentication token.' });
            }

            req.user = data.user;
            req.token = token;
            req.authType = 'jwt';

            const { data: profile, error: profileErr } = await supabaseAdmin
                .from('profiles')
                .select('id, role, name, email')
                .eq('id', data.user.id)
                .single();

            if (profileErr || !profile) {
                return res.status(403).json({ error: 'Forbidden: no profile found for this account.' });
            }

            const roleLower = (profile.role || '').toLowerCase();
            const isAdminCapable =
                ADMIN_ROLES.some((r) => r.toLowerCase() === roleLower) ||
                roleLower.includes('admin') ||
                roleLower.includes('editor');

            if (!isAdminCapable) {
                return res.status(403).json({ error: 'Forbidden: admin or editor role required.' });
            }

            req.profile = profile;
            return next();
        } catch (err) {
            logger.error('requireAuthOrApiKey: unexpected error', { message: err.message });
            return res.status(401).json({ error: 'Unable to verify credentials.' });
        }
    };
}
