// ============================================================================
// middleware/requireSuperAdmin.js
// ----------------------------------------------------------------------------
// Stricter RBAC guard for sensitive security, vault, store-settings, and
// API-key endpoints. Requires `req.profile.role` or `req.profile.admin_role`
// to be 'Admin' or 'Super Admin' (explicitly rejects 'Editor', etc., and
// rejects API-key callers from mutating vault/API keys).
// ============================================================================

import { supabaseAdmin } from '../config/supabaseClient.js';
import { logger } from '../utils/logger.js';

const SUPER_ADMIN_ROLES = new Set(['admin', 'super admin', 'super_admin']);

export async function requireSuperAdmin(req, res, next) {
    if (req.authType === 'api_key') {
        return res.status(403).json({
            error: 'Forbidden: Super Admin session required for security/vault operations.',
        });
    }

    if (!req.user?.id) {
        return res.status(401).json({ error: 'Authentication required.' });
    }

    try {
        let profile = req.profile;
        if (!profile) {
            const { data, error } = await supabaseAdmin
                .from('profiles')
                .select('id, role, name, email')
                .eq('id', req.user.id)
                .single();

            if (error || !data) {
                return res.status(403).json({ error: 'Forbidden: no profile found for this account.' });
            }
            profile = data;
            req.profile = data;
        }

        const roleLower = (profile.role || '').trim().toLowerCase();
        const adminRoleLower = (profile.admin_role || '').trim().toLowerCase();

        // If admin_role is explicitly set to a restricted role (e.g. Editor), enforce it
        const effectiveRole = adminRoleLower || roleLower;
        const isSuperAdmin =
            SUPER_ADMIN_ROLES.has(effectiveRole) ||
            (SUPER_ADMIN_ROLES.has(roleLower) && !adminRoleLower);

        if (!isSuperAdmin) {
            return res.status(403).json({
                error: 'Forbidden: Admin or Super Admin role required (Editor role insufficient).',
            });
        }

        return next();
    } catch (err) {
        logger.error('requireSuperAdmin: unexpected error', { message: err.message });
        return res.status(500).json({ error: 'Unable to verify super admin permissions.' });
    }
}
