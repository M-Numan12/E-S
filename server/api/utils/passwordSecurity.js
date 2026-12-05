const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const isBcryptHash = (value) => /^\$2[aby]\$\d\d\$/.test(String(value || ''));

// Accept legacy plaintext accounts until they log in successfully; never
// downgrade a stored bcrypt credential back to plaintext.
async function verifyPassword(submitted, stored) {
  if (typeof submitted !== 'string' || typeof stored !== 'string') return false;
  if (isBcryptHash(stored)) return bcrypt.compare(submitted, stored);
  const a = Buffer.from(submitted.trim());
  const b = Buffer.from(stored.trim());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function hashPassword(value) {
  if (typeof value !== 'string' || !value.length) throw new Error('Password is required');
  return bcrypt.hash(value, 12);
}

// A keyed fingerprint prevents disclosure of passwords or reusable hashes
// through a decodable JWT while still revoking tokens after password changes.
function credentialVersion(stored, secret) {
  if (!secret) throw new Error('JWT_SECRET is not configured');
  return crypto.createHmac('sha256', secret).update(String(stored)).digest('hex');
}

function getVaultKey(secret) {
  const raw = secret || process.env.PASSWORD_VAULT_SECRET || process.env.JWT_SECRET;
  if (!raw) return null;
  return crypto.createHash('sha256').update(String(raw)).digest();
}

// AES-256-GCM encryption for Admin Control password viewing (never stored as raw plaintext in DB)
function encryptForVault(plainText, secret) {
  if (typeof plainText !== 'string' || !plainText.length) return null;
  const key = getVaultKey(secret);
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptFromVault(cipherText, secret) {
  if (typeof cipherText !== 'string' || !cipherText.startsWith('v1:')) return '';
  const key = getVaultKey(secret);
  if (!key) return '';
  try {
    const [, ivB64, tagB64, dataB64] = cipherText.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final()
    ]);
    return decrypted.toString('utf8');
  } catch (_) {
    return '';
  }
}

module.exports = {
  isBcryptHash,
  verifyPassword,
  hashPassword,
  credentialVersion,
  encryptForVault,
  decryptFromVault
};
