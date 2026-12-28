import {
  AppError,
  ERROR_CODES,
  apiErrorResponseSchema,
  auditLogEntrySchema,
  authSessionPayloadSchema,
  createApiSuccessSchema,
  csrfTokenResponseSchema,
  currentUserResponseSchema,
  eventRecordSchema,
  eventStatsSchema,
  incidentEvidenceSchema,
  incidentRecordSchema,
  integrationsOverviewSchema,
  healthPayloadSchema,
  memberSummarySchema,
  organizationSummarySchema,
  sessionInfoSchema,
  type AddMemberRequest,
  type AuditLogEntry,
  type AuthSessionPayload,
  type ChangePasswordRequest,
  type CreateApiKeyRequest,
  type CreateOrganizationRequest,
  type CurrentUserResponse,
  type EventRecord,
  type EventStats,
  type EventStatsQuery,
  type HealthPayload,
  type IngestEventRequest,
  type IngestEventResult,
  type IncidentEvidenceRecord,
  type IncidentRecord,
  type IncidentStatus,
  type IntegrationsOverview,
  type ListEventsQuery,
  type LoginRequest,
  type MemberSummary,
  type OrgRole,
  type OrganizationSummary,
  type PaginationMeta,
  type RegisterRequest,
  type ResetPasswordRequest,
  type SessionInfo,
  type UpdateOrganizationRequest,
  ingestEventResultSchema,
} from '@signalbridge/shared';
import { z } from 'zod';
import { loadWebEnv } from './env';

const apiHealthResponseSchema = createApiSuccessSchema(healthPayloadSchema);
const authSessionEnvelopeSchema = createApiSuccessSchema(authSessionPayloadSchema);
const currentUserEnvelopeSchema = createApiSuccessSchema(currentUserResponseSchema);
const csrfEnvelopeSchema = createApiSuccessSchema(csrfTokenResponseSchema);
const messageEnvelopeSchema = createApiSuccessSchema(z.object({ message: z.string() }));
const boolEnvelopeSchema = createApiSuccessSchema(z.record(z.boolean()));
const sessionsEnvelopeSchema = createApiSuccessSchema(
  z.object({ sessions: z.array(sessionInfoSchema) }),
);
const organizationsEnvelopeSchema = createApiSuccessSchema(
  z.object({ organizations: z.array(organizationSummarySchema) }),
);
const singleOrganizationEnvelopeSchema = createApiSuccessSchema(
  z.object({ organization: organizationSummarySchema }),
);
const membersEnvelopeSchema = createApiSuccessSchema(
  z.object({ members: z.array(memberSummarySchema) }),
);
const singleMemberEnvelopeSchema = createApiSuccessSchema(
  z.object({ member: memberSummarySchema }),
);
const auditLogsEnvelopeSchema = createApiSuccessSchema(
  z.object({ entries: z.array(auditLogEntrySchema) }),
);
const eventsListEnvelopeSchema = createApiSuccessSchema(
  z.object({ events: z.array(eventRecordSchema) }),
);
const singleEventEnvelopeSchema = createApiSuccessSchema(z.object({ event: eventRecordSchema }));
const ingestEventEnvelopeSchema = createApiSuccessSchema(ingestEventResultSchema);
const eventStatsEnvelopeSchema = createApiSuccessSchema(eventStatsSchema);
const authProvidersEnvelopeSchema = createApiSuccessSchema(
  z.object({ googleEnabled: z.boolean() }),
);
const integrationsEnvelopeSchema = createApiSuccessSchema(integrationsOverviewSchema);
const incidentListEnvelopeSchema = createApiSuccessSchema(
  z.object({ incidents: z.array(incidentRecordSchema) }),
);
const incidentDetailEnvelopeSchema = createApiSuccessSchema(
  z.object({ incident: incidentRecordSchema, evidence: z.array(incidentEvidenceSchema) }),
);
const incidentUpdateEnvelopeSchema = createApiSuccessSchema(
  z.object({ incident: incidentRecordSchema }),
);
const apiKeyCreatedEnvelopeSchema = createApiSuccessSchema(
  z.object({ key: integrationsOverviewSchema.shape.apiKeys.element, plaintextKey: z.string() }),
);

const CSRF_COOKIE_NAME = 'sb_csrf_token';

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const cookies = document.cookie.split(';');
  for (const part of cookies) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return null;
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Typed HTTP client for SignalBridge API.
 * Access tokens are held ONLY in memory. Refresh tokens are strictly managed
 * via HttpOnly cookies by the browser and never touch Web Storage.
 */
export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch | undefined;
  private accessToken: string | null = null;
  private refreshPromise: Promise<AuthSessionPayload> | null = null;

  constructor(options: ApiClientOptions = {}) {
    const rawBaseUrl = options.baseUrl ?? loadWebEnv().VITE_API_BASE_URL;
    this.baseUrl = rawBaseUrl.endsWith('/') ? rawBaseUrl.slice(0, -1) : rawBaseUrl;
    this.fetchImpl = options.fetchImpl;
  }

  public setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  public getAccessToken(): string | null {
    return this.accessToken;
  }

  public getGoogleAuthUrl(): string {
    return `${this.baseUrl}/auth/google`;
  }

  public async getAuthProviders(): Promise<{ googleEnabled: boolean }> {
    const response = await this.request('/auth/providers', authProvidersEnvelopeSchema);
    return response.data;
  }

  public async getHealth(signal?: AbortSignal): Promise<HealthPayload> {
    const response = await this.request('/health', apiHealthResponseSchema, {
      ...(signal !== undefined ? { signal } : {}),
    });
    return response.data;
  }

  public async ensureCsrfToken(): Promise<string> {
    const existing = readCookie(CSRF_COOKIE_NAME);
    if (existing !== null && existing.length > 0) {
      return existing;
    }
    const response = await this.request('/auth/csrf', csrfEnvelopeSchema);
    return response.data.csrfToken;
  }

  public async register(input: RegisterRequest): Promise<AuthSessionPayload> {
    const response = await this.request('/auth/register', authSessionEnvelopeSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    this.accessToken = response.data.accessToken;
    return response.data;
  }

  public async login(input: LoginRequest): Promise<AuthSessionPayload> {
    const response = await this.request('/auth/login', authSessionEnvelopeSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    this.accessToken = response.data.accessToken;
    return response.data;
  }

  public async refresh(): Promise<AuthSessionPayload> {
    if (this.refreshPromise !== null) {
      return this.refreshPromise;
    }
    this.refreshPromise = (async () => {
      const csrfToken = await this.ensureCsrfToken();
      const response = await this.request('/auth/refresh', authSessionEnvelopeSchema, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
      });
      this.accessToken = response.data.accessToken;
      return response.data;
    })();
    try {
      return await this.refreshPromise;
    } catch (error: unknown) {
      this.accessToken = null;
      throw error;
    } finally {
      this.refreshPromise = null;
    }
  }

  public async logout(): Promise<void> {
    try {
      const csrfToken = await this.ensureCsrfToken();
      await this.request('/auth/logout', boolEnvelopeSchema, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
      });
    } finally {
      this.accessToken = null;
    }
  }

  public async forgotPassword(email: string): Promise<string> {
    const response = await this.request('/auth/forgot-password', messageEnvelopeSchema, {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    return response.data.message;
  }

  public async resetPassword(input: ResetPasswordRequest): Promise<void> {
    await this.request('/auth/reset-password', boolEnvelopeSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    this.accessToken = null;
  }

  public async changePassword(input: ChangePasswordRequest): Promise<void> {
    await this.requestWithAuth('/auth/change-password', boolEnvelopeSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public async getMe(): Promise<CurrentUserResponse> {
    const response = await this.requestWithAuth('/auth/me', currentUserEnvelopeSchema);
    return response.data;
  }

  public async listSessions(): Promise<SessionInfo[]> {
    const response = await this.requestWithAuth('/auth/sessions', sessionsEnvelopeSchema);
    return response.data.sessions;
  }

  public async revokeSession(sessionId: string): Promise<void> {
    await this.requestWithAuth(
      `/auth/sessions/${encodeURIComponent(sessionId)}`,
      boolEnvelopeSchema,
      {
        method: 'DELETE',
      },
    );
  }

  public async listOrganizations(): Promise<OrganizationSummary[]> {
    const response = await this.requestWithAuth('/organizations', organizationsEnvelopeSchema);
    return response.data.organizations;
  }

  public async createOrganization(input: CreateOrganizationRequest): Promise<OrganizationSummary> {
    const response = await this.requestWithAuth(
      '/organizations',
      singleOrganizationEnvelopeSchema,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return response.data.organization;
  }

  public async updateOrganization(
    orgId: string,
    input: UpdateOrganizationRequest,
  ): Promise<OrganizationSummary> {
    const response = await this.requestWithAuth(
      `/organizations/${encodeURIComponent(orgId)}`,
      singleOrganizationEnvelopeSchema,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    );
    return response.data.organization;
  }

  public async listMembers(orgId: string): Promise<MemberSummary[]> {
    const response = await this.requestWithAuth(
      `/organizations/${encodeURIComponent(orgId)}/members`,
      membersEnvelopeSchema,
    );
    return response.data.members;
  }

  public async addMember(orgId: string, input: AddMemberRequest): Promise<MemberSummary> {
    const response = await this.requestWithAuth(
      `/organizations/${encodeURIComponent(orgId)}/members`,
      singleMemberEnvelopeSchema,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return response.data.member;
  }

  public async updateMemberRole(
    orgId: string,
    userId: string,
    role: OrgRole,
  ): Promise<MemberSummary> {
    const response = await this.requestWithAuth(
      `/organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
      singleMemberEnvelopeSchema,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      },
    );
    return response.data.member;
  }

  public async removeMember(orgId: string, userId: string): Promise<void> {
    await this.requestWithAuth(
      `/organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
      boolEnvelopeSchema,
      {
        method: 'DELETE',
      },
    );
  }

  public async listAuditLogs(orgId: string, page = 1, pageSize = 25): Promise<AuditLogEntry[]> {
    const response = await this.requestWithAuth(
      `/organizations/${encodeURIComponent(orgId)}/audit-logs?page=${page}&pageSize=${pageSize}`,
      auditLogsEnvelopeSchema,
    );
    return response.data.entries;
  }

  public async listEvents(
    orgId: string,
    query: Partial<ListEventsQuery> = {},
  ): Promise<{ events: EventRecord[]; pagination: PaginationMeta | undefined }> {
    const params = new URLSearchParams();
    if (query.projectId !== undefined) params.set('projectId', query.projectId);
    if (query.serviceId !== undefined) params.set('serviceId', query.serviceId);
    if (query.type !== undefined) params.set('type', query.type);
    if (query.severity !== undefined) params.set('severity', query.severity);
    if (query.environment !== undefined) params.set('environment', query.environment);
    if (query.from !== undefined) params.set('from', query.from);
    if (query.to !== undefined) params.set('to', query.to);
    if (query.search !== undefined) params.set('search', query.search);
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));

    const qs = params.toString();
    const response = await this.requestWithAuth(
      `/events${qs.length > 0 ? `?${qs}` : ''}`,
      eventsListEnvelopeSchema,
      { headers: { 'X-Organization-Id': orgId } },
    );
    return {
      events: response.data.events,
      pagination: response.meta?.pagination,
    };
  }

  public async getEvent(orgId: string, eventId: string): Promise<EventRecord> {
    const response = await this.requestWithAuth(
      `/events/${encodeURIComponent(eventId)}`,
      singleEventEnvelopeSchema,
      { headers: { 'X-Organization-Id': orgId } },
    );
    return response.data.event;
  }

  public async getEventStats(
    orgId: string,
    query: Partial<EventStatsQuery> = {},
  ): Promise<EventStats> {
    const params = new URLSearchParams();
    if (query.projectId !== undefined) params.set('projectId', query.projectId);
    if (query.serviceId !== undefined) params.set('serviceId', query.serviceId);
    if (query.environment !== undefined) params.set('environment', query.environment);
    if (query.from !== undefined) params.set('from', query.from);
    if (query.to !== undefined) params.set('to', query.to);

    const qs = params.toString();
    const response = await this.requestWithAuth(
      `/events/stats${qs.length > 0 ? `?${qs}` : ''}`,
      eventStatsEnvelopeSchema,
      { headers: { 'X-Organization-Id': orgId } },
    );
    return response.data;
  }

  public async ingestEvent(orgId: string, input: IngestEventRequest): Promise<IngestEventResult> {
    const response = await this.requestWithAuth('/events', ingestEventEnvelopeSchema, {
      method: 'POST',
      headers: { 'X-Organization-Id': orgId },
      body: JSON.stringify(input),
    });
    return response.data;
  }

  public async getIntegrations(orgId: string): Promise<IntegrationsOverview> {
    const response = await this.requestWithAuth('/integrations', integrationsEnvelopeSchema, {
      headers: { 'X-Organization-Id': orgId },
    });
    return response.data;
  }

  public async createApiKey(
    orgId: string,
    input: CreateApiKeyRequest,
  ): Promise<z.infer<typeof apiKeyCreatedEnvelopeSchema>['data']> {
    const response = await this.requestWithAuth(
      '/integrations/api-keys',
      apiKeyCreatedEnvelopeSchema,
      {
        method: 'POST',
        headers: { 'X-Organization-Id': orgId },
        body: JSON.stringify(input),
      },
    );
    return response.data;
  }

  public async revokeApiKey(orgId: string, keyId: string): Promise<void> {
    await this.requestWithAuth(
      `/integrations/api-keys/${encodeURIComponent(keyId)}`,
      boolEnvelopeSchema,
      {
        method: 'DELETE',
        headers: { 'X-Organization-Id': orgId },
      },
    );
  }

  public async rotateWebhookSecret(orgId: string) {
    const response = await this.requestWithAuth(
      '/integrations/webhook/rotate',
      createApiSuccessSchema(
        z.object({
          plaintextSecret: z.string(),
          webhook: integrationsOverviewSchema.shape.webhook,
        }),
      ),
      {
        method: 'POST',
        headers: { 'X-Organization-Id': orgId },
      },
    );
    return response.data;
  }

  public async configureGitHub(
    orgId: string,
    input: { repositories?: { fullName: string; defaultBranch: string }[]; isEnabled?: boolean },
  ) {
    const response = await this.requestWithAuth(
      '/integrations/github',
      createApiSuccessSchema(z.object({ github: integrationsOverviewSchema.shape.github })),
      {
        method: 'PATCH',
        headers: { 'X-Organization-Id': orgId },
        body: JSON.stringify(input),
      },
    );
    return response.data.github;
  }

  public async listIncidents(
    orgId: string,
    query: { status?: IncidentStatus; page?: number; pageSize?: number } = {},
  ): Promise<{ incidents: IncidentRecord[]; pagination: PaginationMeta | undefined }> {
    const params = new URLSearchParams();
    if (query.status !== undefined) params.set('status', query.status);
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
    const suffix = params.toString();
    const response = await this.requestWithAuth(
      `/incidents${suffix.length > 0 ? `?${suffix}` : ''}`,
      incidentListEnvelopeSchema,
      { headers: { 'X-Organization-Id': orgId } },
    );
    return { incidents: response.data.incidents, pagination: response.meta?.pagination };
  }

  public async getIncident(
    orgId: string,
    incidentId: string,
  ): Promise<{ incident: IncidentRecord; evidence: IncidentEvidenceRecord[] }> {
    const response = await this.requestWithAuth(
      `/incidents/${encodeURIComponent(incidentId)}`,
      incidentDetailEnvelopeSchema,
      { headers: { 'X-Organization-Id': orgId } },
    );
    return response.data;
  }

  public async updateIncidentStatus(
    orgId: string,
    incidentId: string,
    status: IncidentStatus,
  ): Promise<IncidentRecord> {
    const response = await this.requestWithAuth(
      `/incidents/${encodeURIComponent(incidentId)}/status`,
      incidentUpdateEnvelopeSchema,
      {
        method: 'PATCH',
        headers: { 'X-Organization-Id': orgId },
        body: JSON.stringify({ status }),
      },
    );
    return response.data.incident;
  }

  private async requestWithAuth<TSchema extends z.ZodTypeAny>(
    path: string,
    schema: TSchema,
    init: RequestInit = {},
  ): Promise<z.infer<TSchema>> {
    try {
      return await this.request(path, schema, init, true);
    } catch (error: unknown) {
      if (error instanceof AppError && error.statusCode === 401) {
        await this.refresh();
        return this.request(path, schema, init, true);
      }
      throw error;
    }
  }

  private async request<TSchema extends z.ZodTypeAny>(
    path: string,
    schema: TSchema,
    init: RequestInit = {},
    includeAuth = false,
  ): Promise<z.infer<TSchema>> {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const headers = new Headers(init.headers);
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    if (init.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (includeAuth && this.accessToken !== null) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    const fetchFn = this.fetchImpl ?? globalThis.fetch;
    // A sleeping API may miss the first read. Never replay a write or a token rotation.
    const startupRead = path === '/auth/csrf' || path === '/auth/providers' || path === '/auth/me';
    const send = async (retry: boolean): Promise<Response> => {
      let response: Response;
      try {
        response = await fetchFn(url, {
          ...init,
          ...(path.startsWith('/auth/') && !init.signal && typeof AbortSignal.timeout === 'function'
            ? { signal: AbortSignal.timeout(45000) }
            : {}),
          credentials: 'include',
          headers,
        });
      } catch (error) {
        if (
          init.signal?.aborted ||
          !(error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError'))
        )
          throw error;
        if (retry) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return send(false);
        }
        throw new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: 'Could not reach SignalBridge. Check your connection and try again in a moment.',
        });
      }
      if (retry && [502, 503, 504].includes(response.status)) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return send(false);
      }
      return response;
    };
    const response = await send(startupRead && !init.signal && (init.method ?? 'GET') === 'GET');

    const json: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      const parsedError = apiErrorResponseSchema.safeParse(json);
      if (parsedError.success) {
        throw new AppError({
          code: parsedError.data.error.code,
          message: parsedError.data.error.message,
          statusCode: response.status,
          details: parsedError.data.error.details,
        });
      }
      if ([502, 503, 504].includes(response.status)) {
        throw new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: 'SignalBridge is temporarily unavailable. Please try again in a moment.',
          statusCode: response.status,
        });
      }
      throw new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: `Request failed with HTTP ${response.status}`,
        statusCode: response.status,
      });
    }

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'API response did not match the expected contract.',
        statusCode: 502,
      });
    }

    return parsed.data as z.infer<TSchema>;
  }
}

export const apiClient = new ApiClient();
