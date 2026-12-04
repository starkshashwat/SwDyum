// ============================================================================
// validators/auth.schema.js
// ----------------------------------------------------------------------------
// Zod schemas for auth.routes.js (login + TOTP MFA endpoints).
// ============================================================================

import { z } from 'zod';

/** POST /auth/login body schema. */
export const loginSchema = z.object({
    email: z.string().email({ message: 'Must be a valid email address.' }).max(300),
    password: z.string().min(1, 'Password is required.').max(200),
});

/** POST /auth/mfa/verify-login body schema. */
export const mfaVerifyLoginSchema = z.object({
    mfaTicket: z.string().min(10, 'MFA ticket is required.').max(12000),
    code: z.string().trim().min(6, 'Verification code is required.').max(32),
});

/** POST /auth/mfa/enable and /auth/mfa/disable body schema. */
export const mfaCodeSchema = z.object({
    code: z.string().trim().min(6, 'Verification code is required.').max(32),
});
