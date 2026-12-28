import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { apiClient } from '../lib/api-client';
import { EventsPage } from '../pages/EventsPage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderEventsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthProvider>
          <EventsPage />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('EventsPage Explorer', () => {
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
    name: 'Acme Ops',
    slug: 'acme-ops',
    description: null,
    isActive: true,
    role: 'OWNER',
    createdAt: now,
    updatedAt: now,
  };

  beforeEach(() => {
    window.localStorage.clear();
    apiClient.setAccessToken('in-memory-token');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders events table and opens detail drawer when a row is clicked', async () => {
    const sampleEvent = {
      eventId: 'evt_demo_1',
      organizationId: 'org-1',
      projectId: 'payments-platform',
      serviceId: 'checkout-api',
      type: 'ALERT',
      source: {
        provider: 'synthetic-prometheus',
        sourceEventId: 'demo-1',
        originalType: 'ALERT',
        originalSeverity: 'CRITICAL',
        ingestionChannel: 'http_api',
      },
      severity: 'CRITICAL',
      title: '[Synthetic] Checkout 5xx spike',
      description: 'Error rate crossed 5% threshold',
      occurredAt: now,
      receivedAt: now,
      environment: 'production',
      tags: ['synthetic-demo'],
      metadata: { errorRate: 0.08 },
      correlationIds: {
        traceId: 'trace-1',
        spanId: null,
        requestId: 'req-1',
        deploymentId: null,
        incidentHintId: null,
      },
      idempotencyKey: 'synthetic-prometheus:demo-1',
      isSynthetic: true,
      createdAt: now,
      updatedAt: now,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/csrf')) {
        return Promise.resolve(jsonResponse({ success: true, data: { csrfToken: 'csrf-1' } }));
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { user, accessToken: 'in-memory-token', accessTokenExpiresInSeconds: 900 },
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
      if (url.includes('/events/stats')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              total: 1,
              byType: { ALERT: 1 },
              bySeverity: { CRITICAL: 1 },
              byEnvironment: { production: 1 },
              byService: { 'checkout-api': 1 },
              syntheticCount: 1,
              timeRange: { from: null, to: null },
            },
          }),
        );
      }
      if (url.endsWith('/events/evt_demo_1')) {
        return Promise.resolve(jsonResponse({ success: true, data: { event: sampleEvent } }));
      }
      if (url.includes('/events')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { events: [sampleEvent] },
            meta: {
              requestId: 'req-1',
              pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ success: false }, 404));
    });

    renderEventsPage();

    await waitFor(() => {
      expect(screen.getByText('[Synthetic] Checkout 5xx spike')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('[Synthetic] Checkout 5xx spike'));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /event details/i })).toBeInTheDocument();
    });
    expect(screen.getByText('synthetic-prometheus:demo-1')).toBeInTheDocument();
  });

  it('shows error state when events endpoint fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/csrf')) {
        return Promise.resolve(jsonResponse({ success: true, data: { csrfToken: 'csrf-1' } }));
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { user, accessToken: 'in-memory-token', accessTokenExpiresInSeconds: 900 },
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
      if (url.includes('/events/stats')) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Stats unavailable' },
              meta: { requestId: 'req-1' },
            },
            500,
          ),
        );
      }
      if (url.includes('/events')) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Events query failed' },
              meta: { requestId: 'req-1' },
            },
            500,
          ),
        );
      }
      return Promise.resolve(jsonResponse({ success: false }, 404));
    });

    renderEventsPage();

    await waitFor(() => {
      expect(screen.getByText('Events query failed')).toBeInTheDocument();
    });
  });
});
