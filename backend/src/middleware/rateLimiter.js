// ============================================================================
// middleware/rateLimiter.js
// ----------------------------------------------------------------------------
// express-rate-limit instances:
//   - globalLimiter: moderate app-wide limiter
//   - authLoginLimiter: strict limiter on POST /auth/login
//   - strictVaultLimiter: strict limiter on /settings/vault and /auth/mfa/*
// ============================================================================

import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

export const globalLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MIN * 60 * 1000,
    max: env.RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please try again later.' },
});

export const authLoginLimiter = rateLimit({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MIN * 60 * 1000,
    max: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please try again later.' },
});

export const strictVaultLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many sensitive vault/MFA requests. Please try again later.' },
});
