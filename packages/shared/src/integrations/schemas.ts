import { z } from 'zod';

export const INTEGRATION_KEY_SCOPES = ['events:ingest', 'events:read'] as const;
export type IntegrationKeyScope = (typeof INTEGRATION_KEY_SCOPES)[number];
export const integrationKeyScopeSchema = z.enum(INTEGRATION_KEY_SCOPES);

export const createApiKeyRequestSchema = z.object({
  name: z.string().trim().min(2, 'Key name must be at least 2 characters.').max(80),
  scopes: z
    .array(integrationKeyScopeSchema)
    .min(1, 'At least one scope is required.')
    .default(['events:ingest']),
});

export type CreateApiKeyRequest = z.infer<typeof createApiKeyRequestSchema>;

export const integrationKeySummarySchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  name: z.string().min(1),
  keyPrefix: z.string().min(1),
  scopes: z.array(integrationKeyScopeSchema),
  lastUsedAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export type IntegrationKeySummary = z.infer<typeof integrationKeySummarySchema>;

export const createApiKeyResponseSchema = z.object({
  key: integrationKeySummarySchema,
  plaintextKey: z.string().min(1),
});

export type CreateApiKeyResponse = z.infer<typeof createApiKeyResponseSchema>;

export const webhookEndpointSummarySchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  endpointPath: z.string().min(1),
  secretPrefix: z.string().min(1),
  isEnabled: z.boolean(),
  lastReceivedAt: z.string().datetime().nullable(),
  lastError: z.string().nullable(),
  lastErrorAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type WebhookEndpointSummary = z.infer<typeof webhookEndpointSummarySchema>;

export const rotateWebhookSecretResponseSchema = z.object({
  webhook: webhookEndpointSummarySchema,
  plaintextSecret: z.string().min(1),
});

export type RotateWebhookSecretResponse = z.infer<typeof rotateWebhookSecretResponseSchema>;

export const githubRepositoryRefSchema = z.object({
  fullName: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'Repository must be in owner/repo format.'),
  defaultBranch: z.string().trim().min(1).max(100).default('main'),
});

export const configureGitHubIntegrationRequestSchema = z.object({
  repositories: z.array(githubRepositoryRefSchema).max(50).optional(),
  isEnabled: z.boolean().optional(),
});

export type ConfigureGitHubIntegrationRequest = z.infer<
  typeof configureGitHubIntegrationRequestSchema
>;

export const githubIntegrationSummarySchema = z.object({
  connected: z.boolean(),
  oauthConfigured: z.boolean(),
  accountLogin: z.string().nullable(),
  repositories: z.array(githubRepositoryRefSchema),
  webhookPath: z.string().min(1),
  secretPrefix: z.string().nullable(),
  isEnabled: z.boolean(),
  lastReceivedAt: z.string().datetime().nullable(),
  lastError: z.string().nullable(),
  lastErrorAt: z.string().datetime().nullable(),
});

export type GitHubIntegrationSummary = z.infer<typeof githubIntegrationSummarySchema>;

export const integrationsOverviewSchema = z.object({
  webhook: webhookEndpointSummarySchema,
  apiKeys: z.array(integrationKeySummarySchema),
  github: githubIntegrationSummarySchema,
});

export type IntegrationsOverview = z.infer<typeof integrationsOverviewSchema>;
