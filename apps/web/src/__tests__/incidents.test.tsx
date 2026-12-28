import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { apiClient } from '../lib/api-client';
import { IncidentsPage } from '../pages/IncidentsPage';

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('IncidentsPage', () => {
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
  const organization = {
    id: 'org-1',
    name: 'Acme Ops',
    slug: 'acme-ops',
    description: null,
    isActive: true,
    role: 'OWNER',
    createdAt: now,
    updatedAt: now,
  };
  const incident = {
    incidentId: 'inc-1',
    organizationId: 'org-1',
    projectId: 'payments',
    serviceId: 'checkout',
    environment: 'production',
    status: 'OPEN',
    severity: 'CRITICAL',
    fingerprint: 'fingerprint-1',
    title: 'Checkout timeout spike',
    windowStartAt: now,
    windowEndAt: now,
    evidenceCount: 1,
    primaryDeploymentId: null,
    hypotheses: [
      {
        id: 'hyp-1',
        statement: 'A recent checkout signal may be related to this incident.',
        confidence: 'LOW',
        supportingEventIds: ['evt-1'],
        disclaimer: 'Hypothesis only.',
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  beforeEach(() => {
    window.localStorage.clear();
    apiClient.setAccessToken('in-memory-token');
  });
  afterEach(() => vi.restoreAllMocks());

  it('renders live incident data, evidence and status controls', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/csrf')) {
        return Promise.resolve(response({ success: true, data: { csrfToken: 'csrf-1' } }));
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          response({
            success: true,
            data: { user, accessToken: 'in-memory-token', accessTokenExpiresInSeconds: 900 },
          }),
        );
      }
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          response({
            success: true,
            data: { user, sessionId: 'sess-1', organizations: [organization] },
          }),
        );
      }
      if (url.endsWith('/incidents/inc-1')) {
        return Promise.resolve(
          response({
            success: true,
            data: {
              incident,
              evidence: [
                {
                  id: 'evidence-1',
                  organizationId: 'org-1',
                  incidentId: 'inc-1',
                  eventId: 'evt-1',
                  matchReason: 'fingerprint',
                  eventTitle: 'Checkout timeout for order 100',
                  eventType: 'ALERT',
                  eventSeverity: 'CRITICAL',
                  occurredAt: now,
                  linkedAt: now,
                },
              ],
            },
          }),
        );
      }
      if (url.endsWith('/incidents')) {
        return Promise.resolve(response({ success: true, data: { incidents: [incident] } }));
      }
      if (init?.method === 'PATCH') {
        return Promise.resolve(response({ success: true, data: { incident } }));
      }
      return Promise.resolve(response({ success: false }, 404));
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AuthProvider>
            <IncidentsPage />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText('Checkout timeout spike')).toBeInTheDocument());
    expect(screen.getByText('CRITICAL')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Checkout timeout spike'));
    await waitFor(() =>
      expect(screen.getByText('Checkout timeout for order 100')).toBeInTheDocument(),
    );
    expect(screen.getByText(/fingerprint/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument();
  });
});
