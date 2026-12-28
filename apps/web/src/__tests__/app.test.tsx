import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAMES } from '@signalbridge/shared';
import { App } from '../App';
import { apiClient } from '../lib/api-client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('App auth routing and protected shell', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.pushState({}, '', '/');
    apiClient.setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['/login', '/register'])('waits for the initial session check on %s', async (path) => {
    window.history.pushState({}, '', path);
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      typeof input === 'string' && input.endsWith('/auth/providers')
        ? Promise.resolve(jsonResponse({ success: true, data: { googleEnabled: true } }))
        : pending,
    );
    render(<App />);
    expect(screen.getByRole('button', { name: /checking session/i })).toBeDisabled();
    finish(jsonResponse({ success: false }, 401));
    expect(
      await screen.findByRole('button', {
        name: path === '/login' ? /^sign in$/i : /create account/i,
      }),
    ).toBeEnabled();
  });

  it('redirects unauthenticated users from protected routes to /login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/csrf')) {
        return Promise.resolve(jsonResponse({ success: true, data: { csrfToken: 'csrf-123' } }));
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              error: { code: 'UNAUTHORIZED', message: 'Missing refresh token cookie.' },
              meta: { requestId: 'req-1' },
            },
            401,
          ),
        );
      }
      return Promise.resolve(jsonResponse({ success: false }, 404));
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to signalbridge/i })).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe('/login');
    expect(screen.getByRole('button', { name: /sign in with google/i })).toBeInTheDocument();
  });

  it('displays OAuth error message when redirected back with oauthError query param', async () => {
    window.history.pushState({}, '', '/login?oauthError=Google+sign-in+was+cancelled.');
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/providers')) {
        return Promise.resolve(jsonResponse({ success: true, data: { googleEnabled: true } }));
      }
      if (url.endsWith('/auth/csrf')) {
        return Promise.resolve(jsonResponse({ success: true, data: { csrfToken: 'csrf-123' } }));
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              error: { code: 'UNAUTHORIZED', message: 'No session' },
              meta: { requestId: 'req-1' },
            },
            401,
          ),
        );
      }
      return Promise.resolve(jsonResponse({ success: false }, 404));
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Google sign-in was cancelled.');
    });
  });

  it('logs in, renders protected dashboard & org switcher, and never writes tokens to Web Storage', async () => {
    const now = new Date().toISOString();
    const user = {
      id: 'user-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      isActive: true,
      emailVerifiedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const org = {
      id: 'org-1',
      name: 'Analytical Ops',
      slug: 'analytical-ops',
      description: null,
      isActive: true,
      role: 'OWNER',
      createdAt: now,
      updatedAt: now,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/csrf')) {
        return Promise.resolve(jsonResponse({ success: true, data: { csrfToken: 'csrf-abc' } }));
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              error: { code: 'UNAUTHORIZED', message: 'No session.' },
              meta: { requestId: 'req-1' },
            },
            401,
          ),
        );
      }
      if (url.endsWith('/auth/login')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { user, accessToken: 'in-memory-access-jwt', accessTokenExpiresInSeconds: 900 },
          }),
        );
      }
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { user, sessionId: 'sess-1', organizations: [org] },
          }),
        );
      }
      if (url.endsWith('/health')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              status: 'ok',
              service: 'signalbridge-api',
              version: '0.2.0',
              environment: 'test',
              timestamp: now,
              uptimeSeconds: 10,
              dependencies: { mongodb: 'connected', redis: 'not_initialized' },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ success: false }, 404));
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'AnalyticalEngine1!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Welcome, Ada Lovelace/i)).toBeInTheDocument();
    });

    expect(screen.getByLabelText(/select organization/i)).toBeInTheDocument();
    expect(screen.getByText(`Domain Modules (${MODULE_NAMES.length})`)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Healthy')).toBeInTheDocument();
    });

    // Ensure neither access nor refresh tokens ever touch Web Storage.
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
