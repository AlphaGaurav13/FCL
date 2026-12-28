import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

function deriveAesKey(masterSecret: string): Buffer {
  return createHash('sha256').update(masterSecret, 'utf8').digest();
}

export function generateApiKey(): {
  plaintextKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const token = randomBytes(24).toString('base64url');
  const plaintextKey = `sb_live_${token}`;
  return {
    plaintextKey,
    keyPrefix: plaintextKey.slice(0, 14),
    keyHash: hashApiKey(plaintextKey),
  };
}

export function hashApiKey(plaintextKey: string): string {
  return createHash('sha256').update(plaintextKey, 'utf8').digest('hex');
}

export function generateWebhookSecret(prefix = 'whsec_'): {
  plaintextSecret: string;
  secretPrefix: string;
} {
  const plaintextSecret = `${prefix}${randomBytes(24).toString('base64url')}`;
  return {
    plaintextSecret,
    secretPrefix: plaintextSecret.slice(0, 12),
  };
}

export function encryptSecret(plaintext: string, masterSecret: string): string {
  const key = deriveAesKey(masterSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(ciphertext: string, masterSecret: string): string | null {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [ivB64, tagB64, dataB64] = parts;
  if (ivB64 === undefined || tagB64 === undefined || dataB64 === undefined) {
    return null;
  }
  try {
    const key = deriveAesKey(masterSecret);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64url')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * Verifies SignalBridge HMAC webhook signature header: `t=<unixSeconds>,v1=<hexHmac>`.
 * Enforces a 5-minute replay window.
 */
export function verifySignalBridgeWebhookSignature(params: {
  signatureHeader: string;
  rawBody: string;
  secret: string;
  nowMs?: number;
}): boolean {
  const parts = params.signatureHeader.split(',').map((part) => part.trim());
  let timestampStr: string | undefined;
  let signatureHex: string | undefined;

  for (const part of parts) {
    if (part.startsWith('t=')) {
      timestampStr = part.slice(2);
    } else if (part.startsWith('v1=')) {
      signatureHex = part.slice(3);
    }
  }

  if (timestampStr === undefined || signatureHex === undefined) {
    return false;
  }

  const timestampSec = Number(timestampStr);
  if (!Number.isFinite(timestampSec)) {
    return false;
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSec - timestampSec) > 300) {
    return false;
  }

  const expectedHex = createHmac('sha256', params.secret)
    .update(`${timestampStr}.${params.rawBody}`, 'utf8')
    .digest('hex');

  return safeEqual(signatureHex.toLowerCase(), expectedHex.toLowerCase());
}

/**
 * Verifies GitHub webhook `X-Hub-Signature-256: sha256=<hex>`.
 */
export function verifyGitHubWebhookSignature(params: {
  signatureHeader: string;
  rawBody: string;
  secret: string;
}): boolean {
  if (!params.signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = params.signatureHeader.slice('sha256='.length).trim();
  const expectedHex = createHmac('sha256', params.secret)
    .update(params.rawBody, 'utf8')
    .digest('hex');
  return safeEqual(providedHex.toLowerCase(), expectedHex.toLowerCase());
}
