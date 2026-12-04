// ============================================================================
// routes/auth.routes.js
// ----------------------------------------------------------------------------
// Route definitions for authentication and 2FA MFA endpoints.
// ============================================================================

import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { validate } from '../middleware/validate.js';
import { authLoginLimiter, strictVaultLimiter } from '../middleware/rateLimiter.js';
import { loginSchema, mfaVerifyLoginSchema, mfaCodeSchema } from '../validators/auth.schema.js';
import {
    login,
    verifyMfaLogin,
    setupMfa,
    enableMfa,
    disableMfa,
    getSession,
    logout,
} from '../controllers/auth.controller.js';

const router = Router();

/** POST /auth/login — public, strictly rate-limited. */
router.post('/login', authLoginLimiter, validate(loginSchema), login);

/** POST /auth/mfa/verify-login — complete 2FA login challenge. */
router.post('/mfa/verify-login', strictVaultLimiter, validate(mfaVerifyLoginSchema), verifyMfaLogin);

/** POST /auth/mfa/setup — generate TOTP secret + otpauth URI + recovery codes. */
router.post('/mfa/setup', strictVaultLimiter, requireAuth, requireAdmin, setupMfa);

/** POST /auth/mfa/enable — verify code & activate TOTP 2FA. */
router.post('/mfa/enable', strictVaultLimiter, requireAuth, requireAdmin, validate(mfaCodeSchema), enableMfa);

/** POST /auth/mfa/disable — verify current code & deactivate TOTP 2FA. */
router.post('/mfa/disable', strictVaultLimiter, requireAuth, requireAdmin, validate(mfaCodeSchema), disableMfa);

/** GET /auth/session — requires a valid bearer token. */
router.get('/session', requireAuth, getSession);

/** POST /auth/logout — requires a valid bearer token. */
router.post('/logout', requireAuth, logout);

export default router;
