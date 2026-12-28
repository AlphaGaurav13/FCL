import { defineModuleBoundary } from '../types.js';

export const authModule = defineModuleBoundary('auth');

export { SessionModel, type SessionDocument } from './session.model.js';
export {
  PasswordResetTokenModel,
  type PasswordResetTokenDocument,
} from './password-reset-token.model.js';
export {
  hashPassword,
  verifyPassword,
  generateOpaqueToken,
  hashOpaqueToken,
  signAccessToken,
  verifyAccessToken,
} from './crypto.js';
export { REFRESH_TOKEN_COOKIE_NAME, CSRF_TOKEN_COOKIE_NAME, CSRF_HEADER_NAME } from './cookies.js';
export {
  AuthService,
  type AuthConfig,
  type AuthServiceOptions,
  type AuthResult,
  type RequestMetadata,
} from './auth.service.js';
export {
  createRequireAuth,
  createRequireTrustedOrigin,
  requireCsrfToken,
  createAuthRateLimiters,
  type AuthenticatedContext,
} from './auth.middleware.js';
export { createAuthRouter, type AuthRouterOptions } from './auth.router.js';
export {
  OAUTH_TX_COOKIE_NAME,
  GoogleOidcProvider,
  createSignedOAuthTransaction,
  verifySignedOAuthTransaction,
  type GoogleOAuthConfig,
  type GoogleVerifiedProfile,
  type GoogleOAuthProvider,
} from './google-oauth.js';
