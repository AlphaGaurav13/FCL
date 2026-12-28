import type { CookieOptions, Response } from 'express';
import { generateOpaqueToken } from './crypto.js';

export const REFRESH_TOKEN_COOKIE_NAME = 'sb_refresh_token';
export const CSRF_TOKEN_COOKIE_NAME = 'sb_csrf_token';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export interface AuthCookieConfig {
  secure: boolean;
  sameSite: 'strict' | 'lax' | 'none';
  maxAgeMs: number;
}

export function getRefreshCookieOptions(config: AuthCookieConfig): CookieOptions {
  return {
    httpOnly: true,
    secure: config.secure,
    sameSite: config.sameSite,
    path: '/api/v1/auth',
    maxAge: config.maxAgeMs,
  };
}

export function getCsrfCookieOptions(config: AuthCookieConfig): CookieOptions {
  return {
    httpOnly: false,
    secure: config.secure,
    sameSite: config.sameSite,
    path: '/',
    maxAge: config.maxAgeMs,
  };
}

export function setAuthCookies(
  res: Response,
  rawRefreshToken: string,
  config: AuthCookieConfig,
): string {
  const csrfToken = generateOpaqueToken(24);
  res.cookie(REFRESH_TOKEN_COOKIE_NAME, rawRefreshToken, getRefreshCookieOptions(config));
  res.cookie(CSRF_TOKEN_COOKIE_NAME, csrfToken, getCsrfCookieOptions(config));
  return csrfToken;
}

export function setCsrfCookie(res: Response, config: AuthCookieConfig): string {
  const csrfToken = generateOpaqueToken(24);
  res.cookie(CSRF_TOKEN_COOKIE_NAME, csrfToken, getCsrfCookieOptions(config));
  return csrfToken;
}

export function clearAuthCookies(res: Response, config: AuthCookieConfig): void {
  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, {
    httpOnly: true,
    secure: config.secure,
    sameSite: config.sameSite,
    path: '/api/v1/auth',
  });
  res.clearCookie(CSRF_TOKEN_COOKIE_NAME, {
    httpOnly: false,
    secure: config.secure,
    sameSite: config.sameSite,
    path: '/',
  });
}
