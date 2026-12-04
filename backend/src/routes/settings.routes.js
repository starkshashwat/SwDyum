// ============================================================================
// routes/settings.routes.js
// ----------------------------------------------------------------------------
// Route definitions for Store Settings, Encrypted Vault, Mandatory Alerts,
// Universal Tags, Scoped API Keys, and Admin Audit Logs.
// ============================================================================

import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireSuperAdmin } from '../middleware/requireSuperAdmin.js';
import { strictVaultLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import { idParamSchema } from '../validators/common.schema.js';
import {
    getStoreSettings,
    updateStoreSettings,
    updateStoreSettingsSchema,
    getVaultStatus,
    saveVaultProvider,
    saveVaultSchema,
    testVaultProvider,
    listAlerts,
    updateAlert,
    updateAlertSchema,
    listTags,
    createTag,
    updateTag,
    deleteTag,
    tagSchema,
    listApiKeys,
    createApiKey,
    createApiKeySchema,
    revokeApiKey,
    listAuditLogs,
    listTrustedIps,
    revokeTrustedIp,
} from '../controllers/settings.controller.js';

const router = Router();

router.use(requireAuth, requireAdmin);

// Store settings
router.get('/store', getStoreSettings);
router.put('/store', requireSuperAdmin, validate(updateStoreSettingsSchema), updateStoreSettings);

// Encrypted integration vault (Super Admin only + strict rate limit)
router.get('/vault', strictVaultLimiter, requireSuperAdmin, getVaultStatus);
router.post('/vault/:provider', strictVaultLimiter, requireSuperAdmin, validate(saveVaultSchema), saveVaultProvider);
router.post('/vault/:provider/test', strictVaultLimiter, requireSuperAdmin, testVaultProvider);

// Mandatory notification alerts
router.get('/alerts', listAlerts);
router.put('/alerts/:id', validate(idParamSchema, 'params'), validate(updateAlertSchema), updateAlert);

// Universal tag manager
router.get('/tags', listTags);
router.post('/tags', validate(tagSchema), createTag);
router.put('/tags/:id', validate(idParamSchema, 'params'), validate(tagSchema.partial()), updateTag);
router.delete('/tags/:id', validate(idParamSchema, 'params'), deleteTag);

// Scoped API keys (Super Admin only)
router.get('/api-keys', requireSuperAdmin, listApiKeys);
router.post('/api-keys', requireSuperAdmin, validate(createApiKeySchema), createApiKey);
router.delete('/api-keys/:id', requireSuperAdmin, validate(idParamSchema, 'params'), revokeApiKey);

// Audit logs
router.get('/audit-logs', listAuditLogs);

// Trusted IPs (2FA bypass management)
router.get('/trusted-ips', listTrustedIps);
router.delete('/trusted-ips/:id', validate(idParamSchema, 'params'), revokeTrustedIp);

export default router;
