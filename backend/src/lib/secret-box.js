const crypto = require('node:crypto');

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

/** A 32-byte key for one purpose, so the same secret never encrypts two kinds of data. */
function deriveKey(secret, purpose) {
  return Buffer.from(crypto.hkdfSync('sha256', secret, '', `grocery-pos:${purpose}`, 32));
}

/** Encrypts `text` as "v1.<iv>.<tag>.<data>" (base64url parts). */
function seal(text, { secret, purpose }) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, deriveKey(secret, purpose), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), data].map((part) =>
    typeof part === 'string' ? part : part.toString('base64url'),
  ).join('.');
}

/** The text sealed by `seal`, or null when it was changed or sealed with another secret. */
function open(sealed, { secret, purpose }) {
  const [version, iv, tag, data] = String(sealed).split('.');
  if (version !== VERSION || !iv || !tag || data === undefined) {
    return null;
  }
  try {
    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      deriveKey(secret, purpose),
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

module.exports = { seal, open };
