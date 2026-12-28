import { createHmac } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { AppError, ERROR_CODES } from '@signalbridge/shared';
import { generateOpaqueToken, timingSafeEqualStrings } from './crypto.js';

export const OAUTH_TX_COOKIE_NAME = 'sb_oauth_tx';
const OAUTH_TX_TTL_MS = 10 * 60 * 1000;

export interface GoogleOAuthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly callbackUrl: string;
}

export interface GoogleVerifiedProfile {
  readonly sub: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly name: string;
}

export interface GoogleOAuthProvider {
  generateAuthUrl(params: { state: string; nonce: string }): string;
  exchangeAndVerifyCode(params: {
    code: string;
    expectedNonce: string;
  }): Promise<GoogleVerifiedProfile>;
}

const VALID_GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

export class GoogleOidcProvider implements GoogleOAuthProvider {
  private readonly client: OAuth2Client;
  private readonly clientId: string;

  constructor(config: GoogleOAuthConfig) {
    this.clientId = config.clientId;
    this.client = new OAuth2Client(config.clientId, config.clientSecret, config.callbackUrl);
  }

  public generateAuthUrl(params: { state: string; nonce: string }): string {
    return this.client.generateAuthUrl({
      access_type: 'online',
      scope: ['openid', 'email', 'profile'],
      state: params.state,
      nonce: params.nonce,
      prompt: 'select_account',
    });
  }

  public async exchangeAndVerifyCode(params: {
    code: string;
    expectedNonce: string;
  }): Promise<GoogleVerifiedProfile> {
    const { tokens } = await this.client.getToken(params.code);
    if (typeof tokens.id_token !== 'string' || tokens.id_token.length === 0) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Google authentication did not return an ID token.',
      });
    }

    const ticket = await this.client.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.clientId,
    });
    const payload = ticket.getPayload();

    if (payload === undefined) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid Google ID token payload.',
      });
    }

    if (typeof payload.iss !== 'string' || !VALID_GOOGLE_ISSUERS.has(payload.iss)) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid Google ID token issuer.',
      });
    }

    if (
      typeof payload.nonce !== 'string' ||
      !timingSafeEqualStrings(payload.nonce, params.expectedNonce)
    ) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Google OAuth nonce mismatch.',
      });
    }

    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Google ID token is missing subject identifier.',
      });
    }

    if (typeof payload.email !== 'string' || payload.email.length === 0) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Google account did not provide an email address.',
      });
    }

    return {
      sub: payload.sub,
      email: payload.email.trim().toLowerCase(),
      emailVerified: payload.email_verified === true,
      name:
        typeof payload.name === 'string' && payload.name.trim().length >= 2
          ? payload.name.trim().slice(0, 100)
          : (payload.email.split('@')[0] ?? 'SignalBridge User'),
    };
  }
}

export interface OAuthTransaction {
  readonly state: string;
  readonly nonce: string;
  readonly exp: number;
}

function signTransactionPayload(encodedPayload: string, secret: string): string {
  return createHmac('sha256', secret).update(encodedPayload, 'utf8').digest('base64url');
}

export function createSignedOAuthTransaction(secret: string): {
  transaction: OAuthTransaction;
  cookieValue: string;
} {
  const transaction: OAuthTransaction = {
    state: generateOpaqueToken(24),
    nonce: generateOpaqueToken(24),
    exp: Date.now() + OAUTH_TX_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(transaction), 'utf8').toString('base64url');
  const signature = signTransactionPayload(encoded, secret);
  return {
    transaction,
    cookieValue: `${encoded}.${signature}`,
  };
}

export function verifySignedOAuthTransaction(
  cookieValue: string | undefined,
  secret: string,
): OAuthTransaction | null {
  if (cookieValue === undefined || cookieValue.length === 0) {
    return null;
  }
  const parts = cookieValue.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encoded, signature] = parts;
  if (encoded === undefined || signature === undefined) {
    return null;
  }
  const expectedSig = signTransactionPayload(encoded, secret);
  if (!timingSafeEqualStrings(signature, expectedSig)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as unknown;
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      !('state' in decoded) ||
      !('nonce' in decoded) ||
      !('exp' in decoded) ||
      typeof decoded.state !== 'string' ||
      typeof decoded.nonce !== 'string' ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }
    if (decoded.exp <= Date.now()) {
      return null;
    }
    return {
      state: decoded.state,
      nonce: decoded.nonce,
      exp: decoded.exp,
    };
  } catch {
    return null;
  }
}
