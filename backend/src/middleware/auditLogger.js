// ============================================================================
// middleware/auditLogger.js
// ----------------------------------------------------------------------------
// Non-blocking audit logger writing admin & API-key actions into
// `admin_audit_logs`. Gracefully catches errors if the table has not been
// migrated yet so mutations never crash due to audit logging.
// ============================================================================

import { supabaseAdmin } from '../config/supabaseClient.js';
import { logger } from '../utils/logger.js';

/**
 * Extracts client IP address safely from Express request.
 * @param {import('express').Request} [req]
 * @returns {string|null}
 */
export function getClientIp(req) {
    if (!req) return null;
    const forwarded = req.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || null;
}

/**
 * Writes an audit event asynchronously to `admin_audit_logs`.
 * @param {object} params
 * @param {import('express').Request} [params.req]
 * @param {string|null} [params.actorId]
 * @param {string|null} [params.actorEmail]
 * @param {'admin'|'api_key'|'mcp'|'system'} [params.actorType]
 * @param {string} params.action
 * @param {string} [params.resourceType]
 * @param {string} [params.resourceId]
 * @param {object} [params.metadata]
 */
export async function logAdminAudit({
    req,
    actorId,
    actorEmail,
    actorType,
    action,
    resourceType = null,
    resourceId = null,
    metadata = {},
}) {
    if (!action) return;

    const resolvedActorId = actorId ?? req?.profile?.id ?? req?.user?.id ?? null;
    const resolvedActorEmail = actorEmail ?? req?.profile?.email ?? req?.user?.email ?? null;
    const resolvedActorType = actorType ?? (req?.authType === 'api_key' ? 'api_key' : 'admin');

    const row = {
        actor_id: resolvedActorId,
        actor_email: resolvedActorEmail,
        actor_type: resolvedActorType,
        action,
        resource_type: resourceType,
        resource_id: resourceId != null ? String(resourceId) : null,
        ip_address: getClientIp(req),
        user_agent: req?.headers?.['user-agent'] || null,
        metadata: metadata && typeof metadata === 'object' ? metadata : {},
    };

    try {
        const { error } = await supabaseAdmin.from('admin_audit_logs').insert(row);
        if (error) {
            logger.warn('logAdminAudit: unable to persist audit row', {
                action,
                message: error.message,
            });
        }
    } catch (err) {
        logger.warn('logAdminAudit: unexpected error', { action, message: err.message });
    }
}
