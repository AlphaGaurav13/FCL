import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../lib/api-client';

describe('integration and incident API client', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends organization-scoped requests and parses integration overview', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            webhook: {
              id: 'w',
              organizationId: 'o',
              endpointPath: '/ingest',
              secretPrefix: 'whsec_',
              isEnabled: true,
              lastReceivedAt: null,
              lastError: null,
              lastErrorAt: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            apiKeys: [],
            github: {
              connected: false,
              oauthConfigured: false,
              accountLogin: null,
              repositories: [],
              webhookPath: '/github/o',
              secretPrefix: null,
              isEnabled: true,
              lastReceivedAt: null,
              lastError: null,
              lastErrorAt: null,
            },
          },
        }),
        { status: 200 },
      ),
    );
    apiClient.setAccessToken('test-token');
    const result = await apiClient.getIntegrations('org-1');
    expect(result.github.connected).toBe(false);
    expect(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
  });

  it('includes browser credentials for refresh-session requests', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: { csrfToken: 'csrf-test' },
        }),
        { status: 200 },
      ),
    );
    await apiClient.ensureCsrfToken();
    expect(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('refreshes once after a protected request has no in-memory access token', async () => {
    const now = new Date().toISOString();
    let eventStatsRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/events/stats')) {
        eventStatsRequests += 1;
        if (eventStatsRequests > 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: {
                  total: 0,
                  syntheticCount: 0,
                  byType: {},
                  bySeverity: {},
                  byEnvironment: {},
                  byService: {},
                  timeRange: { from: null, to: null },
                },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: false,
              error: {
                code: 'UNAUTHORIZED',
                message: 'Missing or malformed authorization header.',
              },
              meta: { requestId: 'req-1' },
            }),
            { status: 401 },
          ),
        );
      }
      if (url.endsWith('/auth/csrf')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { csrfToken: 'csrf-test' } }), {
            status: 200,
          }),
        );
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                user: {
                  id: 'user-1',
                  name: 'Test User',
                  email: 'test@example.com',
                  isActive: true,
                  emailVerifiedAt: null,
                  createdAt: now,
                  updatedAt: now,
                },
                accessToken: 'refreshed-token',
                accessTokenExpiresInSeconds: 900,
              },
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              total: 0,
              syntheticCount: 0,
              byType: {},
              bySeverity: {},
              byEnvironment: {},
              byService: {},
              timeRange: { from: null, to: null },
            },
          }),
          { status: 200 },
        ),
      );
    });

    apiClient.setAccessToken(null);
    await expect(apiClient.getEventStats('org-1')).resolves.toMatchObject({ total: 0 });
    expect(apiClient.getAccessToken()).toBe('refreshed-token');
  });
});
