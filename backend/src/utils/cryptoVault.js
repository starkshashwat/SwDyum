// ============================================================================
// utils/cryptoVault.js
// ----------------------------------------------------------------------------
// Cryptographic vault utilities for Swadyum OS:
//   - AES-256-GCM encryption/decryption (string & JSON) using
//     process.env.CREDENTIAL_ENCRYPTION_KEY (fail-closed if missing).
//   - RFC 6238 TOTP (Base32 + HMAC-SHA1, 30s period, +-1 step window) using
//     only Node's built-in `crypto` module.
//   - Scoped API key generation & SHA-256 hashing (`swk_live_...`).
//   - MFA recovery code generation & hashing.
// ============================================================================

import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit nonce for GCM
const AUTH_TAG_LENGTH = 16; // 128-bit GCM auth tag
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Derives a 32-byte AES-256 key from `process.env.CREDENTIAL_ENCRYPTION_KEY`.
 * Fails closed (throws) if the key is missing or blank — never falls back to
 * any hardcoded secret.
 * @returns {Buffer}
 */
function getEncryptionKey() {
    const keyStr = process.env.CREDENTIAL_ENCRYPTION_KEY;
    if (!keyStr || keyStr.trim() === '') {
        throw new Error('CREDENTIAL_ENCRYPTION_KEY is missing from environment. Vault operations failed closed.');
    }

    const trimmed = keyStr.trim();
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
        return Buffer.from(trimmed, 'hex');
    }

    const utf8Buf = Buffer.from(keyStr, 'utf8');
    if (utf8Buf.length === 32) {
        return utf8Buf;
    }

    return crypto.createHash('sha256').update(keyStr, 'utf8').digest();
}

/**
 * Encrypts a UTF-8 plaintext string using AES-256-GCM.
 * Output format: `ivHex:authTagHex:cipherHex`
 * @param {string} plaintext
 * @returns {string}
 */
export function encrypt(plaintext) {
    if (plaintext === undefined || plaintext === null) {
        throw new Error('Cannot encrypt null or undefined value.');
    }
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

    let encrypted = cipher.update(String(plaintext), 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag();

    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

/**
 * Decrypts a payload produced by `encrypt()`.
 * @param {string} encryptedText
 * @returns {string}
 */
export function decrypt(encryptedText) {
    if (!encryptedText || typeof encryptedText !== 'string') {
        throw new Error('Invalid encrypted payload.');
    }
    const parts = encryptedText.split(':');
    if (parts.length !== 3) {
        throw new Error('Malformed encrypted payload format.');
    }

    const [ivHex, authTagHex, cipherHex] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');

    if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
        throw new Error('Malformed encrypted payload header lengths.');
    }

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(cipherHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
}

/**
 * Encrypts a JSON-serializable object with AES-256-GCM.
 * @param {any} data
 * @returns {string}
 */
export function encryptJson(data) {
    return encrypt(JSON.stringify(data ?? {}));
}

/**
 * Decrypts and parses a JSON payload encrypted with `encryptJson()`.
 * @param {string} encryptedText
 * @returns {any}
 */
export function decryptJson(encryptedText) {
    if (!encryptedText) return null;
    const raw = decrypt(encryptedText);
    return JSON.parse(raw);
}

// ============================================================================
// RFC 4648 Base32 & RFC 6238 TOTP (Pure Node Crypto)
// ============================================================================

/**
 * Encodes a Buffer into an unpadded uppercase RFC 4648 Base32 string.
 * @param {Buffer} buffer
 * @returns {string}
 */
function base32Encode(buffer) {
    let bits = 0;
    let value = 0;
    let output = '';

    for (let i = 0; i < buffer.length; i++) {
        value = (value << 8) | buffer[i];
        bits += 8;
        while (bits >= 5) {
            output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }

    if (bits > 0) {
        output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }

    return output;
}

/**
 * Decodes an RFC 4648 Base32 string into a Buffer.
 * @param {string} base32Str
 * @returns {Buffer}
 */
function base32Decode(base32Str) {
    const cleaned = String(base32Str || '')
        .toUpperCase()
        .replace(/=+$/, '')
        .replace(/\s+/g, '');

    if (!cleaned) {
        throw new Error('Empty Base32 secret.');
    }

    let bits = 0;
    let value = 0;
    const bytes = [];

    for (let i = 0; i < cleaned.length; i++) {
        const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
        if (idx === -1) {
            throw new Error('Invalid Base32 character in TOTP secret.');
        }
        value = (value << 5) | idx;
        bits += 5;

        if (bits >= 8) {
            bytes.push((value >>> (bits - 8)) & 0xff);
            bits -= 8;
        }
    }

    return Buffer.from(bytes);
}

/**
 * Generates a random Base32-encoded TOTP secret (default 160-bit / 20 bytes).
 * @param {number} [byteLength=20]
 * @returns {string}
 */
export function generateTotpSecret(byteLength = 20) {
    return base32Encode(crypto.randomBytes(byteLength));
}

/**
 * Builds a standard `otpauth://totp/...` URI for authenticator apps / QR codes.
 * @param {{ secret: string, email: string, issuer?: string }} params
 * @returns {string}
 */
export function buildOtpAuthUri({ secret, email, issuer = 'Swadyum Admin' }) {
    const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
    const params = new URLSearchParams({
        secret,
        issuer,
        algorithm: 'SHA1',
        digits: '6',
        period: '30',
    });
    return `otpauth://totp/${label}?${params.toString()}`;
}

/**
 * Computes a 6-digit HOTP/TOTP code for a given Base32 secret and time step counter.
 * @param {string} secret
 * @param {number} counter
 * @returns {string}
 */
function computeTotpForStep(secret, counter) {
    const key = base32Decode(secret);
    const counterBuf = Buffer.alloc(8);
    // Write 64-bit big-endian integer counter
    const high = Math.floor(counter / 0x100000000);
    const low = counter >>> 0;
    counterBuf.writeUInt32BE(high, 0);
    counterBuf.writeUInt32BE(low, 4);

    const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);

    return String(binary % 1_000_000).padStart(6, '0');
}

/**
 * Verifies a 6-digit TOTP code against a Base32 secret within +-`window` 30s steps.
 * Uses constant-time comparison to prevent timing side channels.
 * @param {string} secret
 * @param {string} code
 * @param {number} [window=1]
 * @returns {boolean}
 */
export function verifyTotpCode(secret, code, window = 1) {
    if (!secret) return false;
    const normalized = String(code || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(normalized)) {
        return false;
    }

    const currentStep = Math.floor(Date.now() / 1000 / 30);
    const codeBuf = Buffer.from(normalized, 'utf8');

    for (let offset = -window; offset <= window; offset++) {
        const expected = computeTotpForStep(secret, currentStep + offset);
        const expectedBuf = Buffer.from(expected, 'utf8');
        if (expectedBuf.length === codeBuf.length && crypto.timingSafeEqual(expectedBuf, codeBuf)) {
            return true;
        }
    }

    return false;
}

// ============================================================================
// Recovery Codes & Scoped API Keys
// ============================================================================

/**
 * Hashes a recovery code (normalized uppercase, stripped dashes/spaces) with SHA-256.
 * @param {string} code
 * @returns {string}
 */
export function hashRecoveryCode(code) {
    const normalized = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return crypto.createHash('sha256').update(normalized).digest('hex');
}

/**
 * Generates human-readable one-time MFA recovery codes and their SHA-256 hashes.
 * @param {number} [count=8]
 * @returns {{ plainCodes: string[], hashedCodes: string[] }}
 */
export function generateRecoveryCodes(count = 8) {
    const plainCodes = [];
    const hashedCodes = [];
    for (let i = 0; i < count; i++) {
        const raw = crypto.randomBytes(5).toString('hex').toUpperCase(); // 10 chars
        const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
        plainCodes.push(formatted);
        hashedCodes.push(hashRecoveryCode(formatted));
    }
    return { plainCodes, hashedCodes };
}

/**
 * Computes SHA-256 hex digest of an API key.
 * @param {string} rawKey
 * @returns {string}
 */
export function hashApiKey(rawKey) {
    return crypto.createHash('sha256').update(String(rawKey || '')).digest('hex');
}

/**
 * Generates a new scoped Swadyum API key (`swk_live_...`).
 * @returns {{ rawKey: string, prefix: string, hash: string }}
 */
export function generateApiKey() {
    const randomPart = crypto.randomBytes(24).toString('hex');
    const rawKey = `swk_live_${randomPart}`;
    const prefix = rawKey.slice(0, 16);
    const hash = hashApiKey(rawKey);
    return { rawKey, prefix, hash };
}
