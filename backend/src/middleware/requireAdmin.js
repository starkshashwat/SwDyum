// ============================================================================
// middleware/requireAdmin.js
// ----------------------------------------------------------------------------
// Server-side replica of the Postgres `is_admin()` SECURITY DEFINER function
// (migrations/v2_normalized_schema/004_auth_roles.sql).
// MUST be mounted AFTER requireAuth or requireAuthOrApiKey.
// ============================================================================

import { supabaseAdmin } from '../config/supabaseClient.js';
import { logger } from '../utils/logger.js';

/** Roles from profiles.role that are considered admin-capable, mirroring is_admin(). */
const ADMIN_ROLES = ['Admin', 'Editor', 'Super Admin', 'super_admin', 'admin', 'editor'];

/**
 * requireAdmin
 * Express middleware. Expects `req.user` (or `req.apiKey` via requireAuthOrApiKey)
 * to already be populated. Ensures caller has Admin/Editor privileges and
 * attaches `req.profile`.
 */
export async function requireAdmin(req, res, next) {
    if (req.authType === 'api_key' && req.apiKey && req.profile) {
        return next();
    }

    if (!req.user?.id) {
        return res.status(401).json({ error: 'Authentication required before admin check.' });
    }

    if (req.profile?.role) {
        const roleLower = req.profile.role.toLowerCase();
        const cachedOk =
            ADMIN_ROLES.some((r) => r.toLowerCase() === roleLower) ||
            roleLower.includes('admin') ||
            roleLower.includes('editor');
        if (cachedOk) return next();
    }

    try {
        const { data: profile, error } = await supabaseAdmin
            .from('profiles')
            .select('id, role, name, email')
            .eq('id', req.user.id)
            .single();

        if (error || !profile) {
            logger.warn('requireAdmin: no profile found for authenticated user', {
                userId: req.user.id,
                error: error?.message,
            });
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
        logger.error('requireAdmin: unexpected error checking admin role', { message: err.message });
        return res.status(500).json({ error: 'Unable to verify admin permissions.' });
    }
}
