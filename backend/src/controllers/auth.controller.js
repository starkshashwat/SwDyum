// ============================================================================
// controllers/auth.controller.js
// ----------------------------------------------------------------------------
// Admin authentication with:
//   - Brute-force lockout tracking (`admin_login_attempts`: 5 fails -> 15m)
//   - Admin email allowlist enforcement (`store_settings.admin_email_allowlist`)
//   - Supabase Auth verification (`supabaseAnon.auth.signInWithPassword`)
//   - Mandatory RBAC role verification (`profiles.role`)
//   - RFC 6238 TOTP 2FA challenge (`admin_mfa_secrets` + short-lived ticket)
//   - Audit logging (`admin_audit_logs`)
// ============================================================================

import crypto from 'crypto';
import { supabaseAnon, supabaseAdmin } from '../config/supabaseClient.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { logger } from '../utils/logger.js';
import {
    encrypt,
    decrypt,
    generateTotpSecret,
    buildOtpAuthUri,
    verifyTotpCode,
    generateRecoveryCodes,
    hashRecoveryCode,
} from '../utils/cryptoVault.js';
import { logAdminAudit, getClientIp } from '../middleware/auditLogger.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const MFA_TICKET_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ADMIN_ROLES = ['Admin', 'Editor', 'Super Admin', 'super_admin', 'admin', 'editor'];

/**
 * Derives a 32-byte key for signing/sealing short-lived MFA tickets.
 * Fails closed if neither CREDENTIAL_ENCRYPTION_KEY nor SUPABASE_SERVICE_ROLE_KEY exists.
 */
function getMfaTicketKey() {
    const secret = process.env.CREDENTIAL_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!secret || !secret.trim()) {
        throw new Error('Missing server key for MFA ticket signing.');
    }
    return crypto.createHash('sha256').update(`mfa-ticket:${secret}`, 'utf8').digest();
}

function createMfaTicket(payload) {
    const key = getMfaTicketKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify(payload);
    let enc = cipher.update(plaintext, 'utf8', 'base64url');
    enc += cipher.final('base64url');
    const tag = cipher.getAuthTag().toString('base64url');
    const body = `${iv.toString('base64url')}.${tag}.${enc}`;
    const sig = crypto.createHmac('sha256', key).update(body).digest('base64url');
    return `${body}.${sig}`;
}

function verifyMfaTicket(ticket) {
    const key = getMfaTicketKey();
    const parts = String(ticket || '').split('.');
    if (parts.length !== 4) {
        throw new Error('Invalid MFA ticket format.');
    }
    const [ivB64, tagB64, enc, sigB64] = parts;
    const body = `${ivB64}.${tagB64}.${enc}`;
    const expectedSig = crypto.createHmac('sha256', key).update(body).digest('base64url');

    const sigBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        throw new Error('Invalid MFA ticket signature.');
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    let dec = decipher.update(enc, 'base64url', 'utf8');
    dec += decipher.final('utf8');

    const payload = JSON.parse(dec);
    if (!payload?.exp || Date.now() > payload.exp) {
        throw new Error('MFA ticket has expired. Please sign in again.');
    }
    return payload;
}

function isAdminRole(role) {
    const r = (role || '').toLowerCase();
    return ADMIN_ROLES.some((a) => a.toLowerCase() === r) || r.includes('admin') || r.includes('editor');
}

export function normalizeIp(ip) {
    let s = String(ip || '').trim();
    if (!s) return '';
    if (s === '::1' || s === '::ffff:127.0.0.1') return '127.0.0.1';
    if (s.startsWith('::ffff:')) s = s.slice('::ffff:'.length);
    return s.trim();
}

async function trustCurrentIp(userId, req) {
    const clientIp = normalizeIp(getClientIp(req));
    if (!userId || !clientIp) return;
    const now = new Date().toISOString();
    try {
        await supabaseAdmin.from('admin_trusted_ips').upsert(
            {
                user_id: userId,
                ip_address: clientIp,
                user_agent: req.headers['user-agent'] || '',
                verified_at: now,
                last_seen_at: now,
            },
            { onConflict: 'user_id,ip_address' }
        );
    } catch (err) {
        logger.warn('trustCurrentIp: unable to upsert admin_trusted_ips', { message: err.message });
    }
}

async function getLoginAttempt(email) {
    try {
        const { data, error } = await supabaseAdmin
            .from('admin_login_attempts')
            .select('*')
            .eq('email', email)
            .single();
        if (error) return null;
        return data;
    } catch {
        return null;
    }
}

async function recordFailedAttempt(email, req) {
    try {
        const existing = await getLoginAttempt(email);
        const currentCount =
            existing?.locked_until && new Date(existing.locked_until) <= new Date()
                ? 0
                : existing?.failed_count || 0;
        const nextCount = currentCount + 1;
        const lockedUntil =
            nextCount >= MAX_FAILED_ATTEMPTS
                ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString()
                : null;

        await supabaseAdmin.from('admin_login_attempts').upsert(
            {
                email,
                failed_count: nextCount,
                locked_until: lockedUntil,
                last_attempt_at: new Date().toISOString(),
                last_ip: getClientIp(req),
            },
            { onConflict: 'email' }
        );
    } catch (err) {
        logger.warn('recordFailedAttempt: unable to update admin_login_attempts', { message: err.message });
    }
}

async function resetLoginAttempts(email) {
    try {
        await supabaseAdmin.from('admin_login_attempts').delete().eq('email', email);
    } catch (err) {
        logger.warn('resetLoginAttempts: unable to clear attempts', { message: err.message });
    }
}

async function fetchStoreSecuritySettings() {
    try {
        const { data, error } = await supabaseAdmin
            .from('store_settings')
            .select('admin_email_allowlist, require_mfa_for_admins, idle_timeout_minutes')
            .eq('id', 'default')
            .single();
        if (error) return null;
        return data;
    } catch {
        return null;
    }
}

/**
 * POST /api/auth/login
 */
export const login = asyncHandler(async (req, res) => {
    const email = req.body.email.trim().toLowerCase();
    const { password } = req.body;

    // 1. Lockout check
    const attempt = await getLoginAttempt(email);
    if (attempt?.locked_until && new Date(attempt.locked_until) > new Date()) {
        const remainingSeconds = Math.ceil((new Date(attempt.locked_until).getTime() - Date.now()) / 1000);
        const remainingMinutes = Math.ceil(remainingSeconds / 60);
        return res.status(429).json({
            error: `Account temporarily locked due to repeated failed attempts. Try again in ${remainingMinutes} minute(s).`,
            lockedUntil: attempt.locked_until,
            retryAfterSeconds: remainingSeconds,
        });
    }

    // 2. Store admin allowlist check
    const securitySettings = await fetchStoreSecuritySettings();
    const allowlist = Array.isArray(securitySettings?.admin_email_allowlist)
        ? securitySettings.admin_email_allowlist.map((e) => String(e).trim().toLowerCase()).filter(Boolean)
        : [];
    if (allowlist.length > 0 && !allowlist.includes(email)) {
        await logAdminAudit({
            req,
            actorEmail: email,
            action: 'admin.login.blocked_allowlist',
            resourceType: 'auth',
        });
        return res.status(403).json({ error: 'Access denied: this email is not in the admin allowlist.' });
    }

    // 3. Verify credentials with Supabase Auth (anon client)
    const { data, error } = await supabaseAnon.auth.signInWithPassword({ email, password });

    if (error || !data?.user || !data?.session) {
        await recordFailedAttempt(email, req);
        await logAdminAudit({
            req,
            actorEmail: email,
            action: 'admin.login.failed',
            resourceType: 'auth',
            metadata: { reason: error?.message || 'Invalid credentials' },
        });
        return res.status(401).json({ error: error?.message || 'Invalid login credentials.' });
    }

    // 4. Verify admin/editor profile role
    const { data: profile, error: profileErr } = await supabaseAdmin
        .from('profiles')
        .select('id, name, email, role')
        .eq('id', data.user.id)
        .single();

    if (profileErr || !profile || !isAdminRole(profile.role)) {
        await recordFailedAttempt(email, req);
        await logAdminAudit({
            req,
            actorId: data.user.id,
            actorEmail: email,
            action: 'admin.login.forbidden_role',
            resourceType: 'auth',
        });
        return res.status(403).json({ error: 'Forbidden: admin or editor role required.' });
    }

    // 5. Check 2FA MFA status
    let mfaRow = null;
    try {
        const { data: mfaData } = await supabaseAdmin
            .from('admin_mfa_secrets')
            .select('user_id, is_enabled')
            .eq('user_id', data.user.id)
            .single();
        mfaRow = mfaData;
    } catch {
        mfaRow = null;
    }

    const mfaEnabled = Boolean(mfaRow?.is_enabled);
    const requireMfaForAdmins = Boolean(securitySettings?.require_mfa_for_admins);

    if (mfaEnabled) {
        const clientIp = normalizeIp(getClientIp(req));
        let trustedRow = null;
        if (clientIp) {
            try {
                const { data: ipRow } = await supabaseAdmin
                    .from('admin_trusted_ips')
                    .select('id')
                    .eq('user_id', data.user.id)
                    .eq('ip_address', clientIp)
                    .single();
                trustedRow = ipRow || null;
            } catch {
                trustedRow = null;
            }
        }

        if (trustedRow) {
            try {
                await supabaseAdmin
                    .from('admin_trusted_ips')
                    .update({
                        last_seen_at: new Date().toISOString(),
                        user_agent: req.headers['user-agent'] || '',
                    })
                    .eq('id', trustedRow.id);
            } catch {
                // ignore update failure
            }

            await resetLoginAttempts(email);
            await logAdminAudit({
                req,
                actorId: data.user.id,
                actorEmail: email,
                action: 'admin.login.trusted_ip_mfa_bypass',
                resourceType: 'auth',
                metadata: { ip_address: clientIp },
            });

            return res.json({
                session: data.session,
                user: data.user,
                profile,
                mfaEnabled: true,
                trustedIp: true,
            });
        }

        const mfaTicket = createMfaTicket({
            userId: data.user.id,
            email,
            session: data.session,
            user: data.user,
            profile,
            exp: Date.now() + MFA_TICKET_TTL_MS,
        });

        await logAdminAudit({
            req,
            actorId: data.user.id,
            actorEmail: email,
            action: 'admin.login.mfa_challenged',
            resourceType: 'auth',
        });

        return res.json({
            mfaRequired: true,
            mfaTicket,
        });
    }

    // Password-only login success
    await resetLoginAttempts(email);
    await logAdminAudit({
        req,
        actorId: data.user.id,
        actorEmail: email,
        action: 'admin.login.success',
        resourceType: 'auth',
        metadata: { mfaEnabled: false, mfaSetupRequired: requireMfaForAdmins },
    });

    res.json({
        session: data.session,
        user: data.user,
        profile,
        mfaEnabled: false,
        mfaSetupRequired: requireMfaForAdmins,
    });
});

/**
 * POST /api/auth/mfa/verify-login
 * Completes a two-factor login using the short-lived encrypted/signed `mfaTicket`
 * and a 6-digit TOTP code (or one-time recovery code).
 */
export const verifyMfaLogin = asyncHandler(async (req, res) => {
    const { mfaTicket, code } = req.body;

    let payload;
    try {
        payload = verifyMfaTicket(mfaTicket);
    } catch (err) {
        return res.status(401).json({ error: err.message || 'Invalid or expired MFA ticket.' });
    }

    const { data: mfaRow, error: mfaErr } = await supabaseAdmin
        .from('admin_mfa_secrets')
        .select('user_id, encrypted_secret, is_enabled, recovery_codes_hashes')
        .eq('user_id', payload.userId)
        .single();

    if (mfaErr || !mfaRow || !mfaRow.is_enabled) {
        return res.status(401).json({ error: 'MFA is not active for this account.' });
    }

    const secret = decrypt(mfaRow.encrypted_secret);
    let verified = verifyTotpCode(secret, code, 1);

    // Fallback: check one-time recovery codes
    if (!verified && Array.isArray(mfaRow.recovery_codes_hashes) && mfaRow.recovery_codes_hashes.length > 0) {
        const candidateHash = hashRecoveryCode(code);
        const idx = mfaRow.recovery_codes_hashes.indexOf(candidateHash);
        if (idx !== -1) {
            verified = true;
            const remaining = mfaRow.recovery_codes_hashes.filter((_, i) => i !== idx);
            await supabaseAdmin
                .from('admin_mfa_secrets')
                .update({
                    recovery_codes_hashes: remaining,
                    updated_at: new Date().toISOString(),
                })
                .eq('user_id', payload.userId);
        }
    }

    if (!verified) {
        await recordFailedAttempt(payload.email, req);
        await logAdminAudit({
            req,
            actorId: payload.userId,
            actorEmail: payload.email,
            action: 'admin.mfa.verify_login.failed',
            resourceType: 'auth',
        });
        return res.status(401).json({ error: 'Invalid 2FA verification code.' });
    }

    await resetLoginAttempts(payload.email);
    await trustCurrentIp(payload.userId, req);
    await logAdminAudit({
        req,
        actorId: payload.userId,
        actorEmail: payload.email,
        action: 'admin.mfa.verify_login.success',
        resourceType: 'auth',
    });

    res.json({
        session: payload.session,
        user: payload.user,
        profile: payload.profile,
        mfaEnabled: true,
    });
});

/**
 * POST /api/auth/mfa/setup
 * Generates a TOTP secret, `otpauth://` URI, and 8 recovery codes.
 * Stores encrypted secret in `admin_mfa_secrets` with `is_enabled: false`.
 */
export const setupMfa = asyncHandler(async (req, res) => {
    const secret = generateTotpSecret();
    const email = req.profile?.email || req.user?.email || 'admin@swadyum.store';
    const otpauthUri = buildOtpAuthUri({ secret, email, issuer: 'Swadyum Admin' });
    const { plainCodes, hashedCodes } = generateRecoveryCodes(8);

    const encryptedSecret = encrypt(secret);

    const { error } = await supabaseAdmin.from('admin_mfa_secrets').upsert(
        {
            user_id: req.user.id,
            encrypted_secret: encryptedSecret,
            is_enabled: false,
            recovery_codes_hashes: hashedCodes,
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
    );

    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'admin.mfa.setup',
        resourceType: 'admin_mfa_secrets',
        resourceId: req.user.id,
    });

    res.json({
        secret,
        otpauthUri,
        recoveryCodes: plainCodes,
    });
});

/**
 * POST /api/auth/mfa/enable
 * Verifies a 6-digit TOTP code against the pending secret and activates 2FA.
 */
export const enableMfa = asyncHandler(async (req, res) => {
    const { code } = req.body;

    const { data: mfaRow, error } = await supabaseAdmin
        .from('admin_mfa_secrets')
        .select('encrypted_secret, is_enabled')
        .eq('user_id', req.user.id)
        .single();

    if (error || !mfaRow) {
        return res.status(400).json({ error: 'MFA setup has not been initiated yet.' });
    }

    const secret = decrypt(mfaRow.encrypted_secret);
    if (!verifyTotpCode(secret, code, 1)) {
        return res.status(400).json({ error: 'Invalid 6-digit authenticator code. Please try again.' });
    }

    const now = new Date().toISOString();
    const { error: updateErr } = await supabaseAdmin
        .from('admin_mfa_secrets')
        .update({
            is_enabled: true,
            verified_at: now,
            updated_at: now,
        })
        .eq('user_id', req.user.id);

    if (updateErr) throw updateErr;

    await trustCurrentIp(req.user.id, req);

    await logAdminAudit({
        req,
        action: 'admin.mfa.enabled',
        resourceType: 'admin_mfa_secrets',
        resourceId: req.user.id,
    });

    res.json({ enabled: true });
});

/**
 * POST /api/auth/mfa/disable
 * Verifies the current TOTP code (or recovery code) before disabling 2FA.
 */
export const disableMfa = asyncHandler(async (req, res) => {
    const { code } = req.body;

    const { data: mfaRow, error } = await supabaseAdmin
        .from('admin_mfa_secrets')
        .select('encrypted_secret, is_enabled, recovery_codes_hashes')
        .eq('user_id', req.user.id)
        .single();

    if (error || !mfaRow || !mfaRow.is_enabled) {
        return res.status(400).json({ error: 'MFA is not currently enabled.' });
    }

    const secret = decrypt(mfaRow.encrypted_secret);
    let verified = verifyTotpCode(secret, code, 1);

    if (!verified && Array.isArray(mfaRow.recovery_codes_hashes)) {
        const candidateHash = hashRecoveryCode(code);
        verified = mfaRow.recovery_codes_hashes.includes(candidateHash);
    }

    if (!verified) {
        return res.status(401).json({ error: 'Invalid authenticator code.' });
    }

    const { error: updateErr } = await supabaseAdmin
        .from('admin_mfa_secrets')
        .update({
            is_enabled: false,
            updated_at: new Date().toISOString(),
        })
        .eq('user_id', req.user.id);

    if (updateErr) throw updateErr;

    await logAdminAudit({
        req,
        action: 'admin.mfa.disabled',
        resourceType: 'admin_mfa_secrets',
        resourceId: req.user.id,
    });

    res.json({ enabled: false });
});

/**
 * GET /api/auth/session
 */
export const getSession = asyncHandler(async (req, res) => {
    const { data: profile, error } = await supabaseAdmin
        .from('profiles')
        .select('id, name, email, role')
        .eq('id', req.user.id)
        .single();

    let mfaEnabled = false;
    try {
        const { data: mfaRow } = await supabaseAdmin
            .from('admin_mfa_secrets')
            .select('is_enabled')
            .eq('user_id', req.user.id)
            .single();
        mfaEnabled = Boolean(mfaRow?.is_enabled);
    } catch {
        mfaEnabled = false;
    }

    if (error || !profile) {
        return res.json({ user: req.user, profile: null, mfaEnabled });
    }

    res.json({ user: req.user, profile, mfaEnabled });
});

/**
 * POST /api/auth/logout
 */
export const logout = asyncHandler(async (req, res) => {
    const { error } = await supabaseAnon.auth.signOut();
    if (error) throw error;

    await logAdminAudit({
        req,
        action: 'admin.logout',
        resourceType: 'auth',
    });

    res.json({ message: 'Logged out successfully.' });
});
