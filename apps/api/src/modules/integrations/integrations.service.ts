import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import {
  AppError,
  ERROR_CODES,
  type ConfigureGitHubIntegrationRequest,
  type CreateApiKeyRequest,
  type CreateApiKeyResponse,
  type GitHubIntegrationSummary,
  type IngestEventRequest,
  type IntegrationKeyScope,
  type IntegrationKeySummary,
  type IntegrationsOverview,
  type RotateWebhookSecretResponse,
  type WebhookEndpointSummary,
} from '@signalbridge/shared';
import { recordAuditEvent } from '../audit/index.js';
import { IntegrationApiKeyModel, type IntegrationApiKeyDocument } from './api-key.model.js';
import {
  decryptSecret,
  encryptSecret,
  generateApiKey,
  generateWebhookSecret,
  hashApiKey,
  safeEqual,
  verifyGitHubWebhookSignature,
  verifySignalBridgeWebhookSignature,
} from './crypto.js';
import {
  GitHubIntegrationModel,
  type GitHubIntegrationDocument,
} from './github-integration.model.js';
import { WebhookEndpointModel, type WebhookEndpointDocument } from './webhook-endpoint.model.js';

export interface GitHubOAuthAppConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly callbackUrl: string;
}

export interface IntegrationsServiceConfig {
  readonly encryptionMasterKey: string;
  readonly githubOAuth?: GitHubOAuthAppConfig | undefined;
}

function toApiKeySummary(doc: IntegrationApiKeyDocument): IntegrationKeySummary {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    name: doc.name,
    keyPrefix: doc.keyPrefix,
    scopes: doc.scopes,
    lastUsedAt: doc.lastUsedAt != null ? doc.lastUsedAt.toISOString() : null,
    revokedAt: doc.revokedAt != null ? doc.revokedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
  };
}

function toWebhookSummary(doc: WebhookEndpointDocument): WebhookEndpointSummary {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    endpointPath: `/api/v1/ingest/webhooks/${doc.endpointToken}`,
    secretPrefix: doc.secretPrefix,
    isEnabled: doc.isEnabled,
    lastReceivedAt: doc.lastReceivedAt != null ? doc.lastReceivedAt.toISOString() : null,
    lastError: doc.lastError ?? null,
    lastErrorAt: doc.lastErrorAt != null ? doc.lastErrorAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toGitHubSummary(
  doc: GitHubIntegrationDocument,
  organizationId: string,
  oauthConfigured: boolean,
): GitHubIntegrationSummary {
  return {
    connected: doc.connected,
    oauthConfigured,
    accountLogin: doc.accountLogin ?? null,
    repositories: doc.repositories.map((repo) => ({
      fullName: repo.fullName,
      defaultBranch: repo.defaultBranch,
    })),
    webhookPath: `/api/v1/ingest/github/${organizationId}`,
    secretPrefix: doc.webhookSecretPrefix ?? null,
    isEnabled: doc.isEnabled,
    lastReceivedAt: doc.lastReceivedAt != null ? doc.lastReceivedAt.toISOString() : null,
    lastError: doc.lastError ?? null,
    lastErrorAt: doc.lastErrorAt != null ? doc.lastErrorAt.toISOString() : null,
  };
}

export class IntegrationsService {
  private readonly config: IntegrationsServiceConfig;

  constructor(config: IntegrationsServiceConfig) {
    this.config = config;
  }

  public async getOverview(organizationId: string): Promise<IntegrationsOverview> {
    const [webhook, apiKeys, github] = await Promise.all([
      this.ensureWebhookEndpoint(organizationId),
      this.listApiKeys(organizationId),
      this.ensureGitHubIntegration(organizationId),
    ]);

    return {
      webhook: toWebhookSummary(webhook),
      apiKeys,
      github: toGitHubSummary(github, organizationId, this.config.githubOAuth !== undefined),
    };
  }

  public async listApiKeys(organizationId: string): Promise<IntegrationKeySummary[]> {
    const docs = await IntegrationApiKeyModel.find({
      organizationId: new mongoose.Types.ObjectId(organizationId),
    })
      .sort({ createdAt: -1 })
      .lean();
    return docs.map((doc) => toApiKeySummary(doc));
  }

  public async createApiKey(input: {
    organizationId: string;
    actorUserId: string;
    body: CreateApiKeyRequest;
    requestId?: string | undefined;
    ipAddress?: string | undefined;
  }): Promise<CreateApiKeyResponse> {
    const { plaintextKey, keyPrefix, keyHash } = generateApiKey();
    const created = await IntegrationApiKeyModel.create({
      organizationId: new mongoose.Types.ObjectId(input.organizationId),
      name: input.body.name.trim(),
      keyPrefix,
      keyHash,
      scopes: input.body.scopes,
      createdByUserId: new mongoose.Types.ObjectId(input.actorUserId),
    });

    await recordAuditEvent({
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      action: 'integrations.api_key_created',
      targetType: 'integration_api_key',
      targetId: created._id.toString(),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
      metadata: { keyPrefix, scopes: input.body.scopes },
    });

    return {
      key: toApiKeySummary(created.toObject()),
      plaintextKey,
    };
  }

  public async revokeApiKey(input: {
    organizationId: string;
    keyId: string;
    actorUserId: string;
    requestId?: string | undefined;
    ipAddress?: string | undefined;
  }): Promise<void> {
    if (!mongoose.isValidObjectId(input.keyId)) {
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, message: 'API key not found.' });
    }

    const updated = await IntegrationApiKeyModel.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(input.keyId),
        organizationId: new mongoose.Types.ObjectId(input.organizationId),
        revokedAt: null,
      },
      { $set: { revokedAt: new Date() } },
      { new: true },
    ).lean();

    if (updated === null) {
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, message: 'Active API key not found.' });
    }

    await recordAuditEvent({
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      action: 'integrations.api_key_revoked',
      targetType: 'integration_api_key',
      targetId: input.keyId,
      ipAddress: input.ipAddress,
      requestId: input.requestId,
      metadata: { keyPrefix: updated.keyPrefix },
    });
  }

  public async verifyApiKey(
    plaintextKey: string,
    requiredScope: IntegrationKeyScope,
  ): Promise<{ organizationId: string; keyId: string; keyPrefix: string }> {
    const keyHash = hashApiKey(plaintextKey.trim());
    const doc = await IntegrationApiKeyModel.findOne({ keyHash, revokedAt: null })
      .select('+keyHash')
      .lean();

    if (doc === null) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid or revoked API key.',
      });
    }

    if (!doc.scopes.includes(requiredScope)) {
      throw new AppError({
        code: ERROR_CODES.FORBIDDEN,
        message: `API key is missing required scope: ${requiredScope}.`,
      });
    }

    await IntegrationApiKeyModel.updateOne({ _id: doc._id }, { $set: { lastUsedAt: new Date() } });

    return {
      organizationId: doc.organizationId.toString(),
      keyId: doc._id.toString(),
      keyPrefix: doc.keyPrefix,
    };
  }

  public async rotateWebhookSecret(input: {
    organizationId: string;
    actorUserId: string;
    requestId?: string | undefined;
    ipAddress?: string | undefined;
  }): Promise<RotateWebhookSecretResponse> {
    await this.ensureWebhookEndpoint(input.organizationId);
    const { plaintextSecret, secretPrefix } = generateWebhookSecret('whsec_');
    const secretEncrypted = encryptSecret(plaintextSecret, this.config.encryptionMasterKey);

    const updated = await WebhookEndpointModel.findOneAndUpdate(
      { organizationId: new mongoose.Types.ObjectId(input.organizationId) },
      { $set: { secretPrefix, secretEncrypted, isEnabled: true } },
      { new: true },
    ).lean();

    if (updated === null) {
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, message: 'Webhook endpoint not found.' });
    }

    await recordAuditEvent({
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      action: 'integrations.webhook_secret_rotated',
      targetType: 'webhook_endpoint',
      targetId: updated._id.toString(),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
      metadata: { secretPrefix },
    });

    return {
      webhook: toWebhookSummary(updated),
      plaintextSecret,
    };
  }

  public async verifyWebhookDelivery(params: {
    endpointToken: string;
    rawBody: string;
    signatureHeader?: string | undefined;
    secretHeader?: string | undefined;
  }): Promise<{ organizationId: string; webhookId: string }> {
    const endpoint = await WebhookEndpointModel.findOne({ endpointToken: params.endpointToken })
      .select('+secretEncrypted')
      .lean();

    if (!endpoint?.isEnabled) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid or disabled webhook endpoint.',
      });
    }

    const secret = decryptSecret(endpoint.secretEncrypted, this.config.encryptionMasterKey);
    if (secret === null) {
      throw new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Unable to verify webhook credentials.',
      });
    }

    const sigValid =
      params.signatureHeader !== undefined &&
      verifySignalBridgeWebhookSignature({
        signatureHeader: params.signatureHeader,
        rawBody: params.rawBody,
        secret,
      });

    const headerSecretValid =
      params.secretHeader !== undefined && safeEqual(params.secretHeader.trim(), secret);

    if (!sigValid && !headerSecretValid) {
      await this.recordWebhookStatus(
        endpoint._id.toString(),
        'Invalid webhook signature or secret.',
      );
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid webhook signature or secret.',
      });
    }

    return {
      organizationId: endpoint.organizationId.toString(),
      webhookId: endpoint._id.toString(),
    };
  }

  public async recordWebhookStatus(webhookId: string, errorMessage: string | null): Promise<void> {
    if (errorMessage === null) {
      await WebhookEndpointModel.updateOne(
        { _id: new mongoose.Types.ObjectId(webhookId) },
        { $set: { lastReceivedAt: new Date(), lastError: null, lastErrorAt: null } },
      );
      return;
    }

    await WebhookEndpointModel.updateOne(
      { _id: new mongoose.Types.ObjectId(webhookId) },
      {
        $set: {
          lastError: errorMessage.slice(0, 500),
          lastErrorAt: new Date(),
        },
      },
    );
  }

  public async configureGitHub(input: {
    organizationId: string;
    actorUserId: string;
    body: ConfigureGitHubIntegrationRequest;
    requestId?: string | undefined;
    ipAddress?: string | undefined;
  }): Promise<GitHubIntegrationSummary> {
    await this.ensureGitHubIntegration(input.organizationId);
    const updates: Record<string, unknown> = {};
    if (input.body.repositories !== undefined) {
      updates.repositories = input.body.repositories;
    }
    if (input.body.isEnabled !== undefined) {
      updates.isEnabled = input.body.isEnabled;
    }

    const updated = await GitHubIntegrationModel.findOneAndUpdate(
      { organizationId: new mongoose.Types.ObjectId(input.organizationId) },
      { $set: updates },
      { new: true },
    ).lean();

    if (updated === null) {
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, message: 'GitHub integration not found.' });
    }

    await recordAuditEvent({
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      action: 'integrations.github_updated',
      targetType: 'github_integration',
      targetId: updated._id.toString(),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return toGitHubSummary(updated, input.organizationId, this.config.githubOAuth !== undefined);
  }

  public async rotateGitHubWebhookSecret(input: {
    organizationId: string;
    actorUserId: string;
    requestId?: string | undefined;
    ipAddress?: string | undefined;
  }): Promise<{ github: GitHubIntegrationSummary; plaintextSecret: string }> {
    await this.ensureGitHubIntegration(input.organizationId);
    const { plaintextSecret, secretPrefix } = generateWebhookSecret('ghsec_');
    const webhookSecretEncrypted = encryptSecret(plaintextSecret, this.config.encryptionMasterKey);

    const updated = await GitHubIntegrationModel.findOneAndUpdate(
      { organizationId: new mongoose.Types.ObjectId(input.organizationId) },
      { $set: { webhookSecretPrefix: secretPrefix, webhookSecretEncrypted, isEnabled: true } },
      { new: true },
    ).lean();

    if (updated === null) {
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, message: 'GitHub integration not found.' });
    }

    await recordAuditEvent({
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      action: 'integrations.github_secret_rotated',
      targetType: 'github_integration',
      targetId: updated._id.toString(),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
      metadata: { secretPrefix },
    });

    return {
      github: toGitHubSummary(updated, input.organizationId, this.config.githubOAuth !== undefined),
      plaintextSecret,
    };
  }

  public async connectGitHubOAuthAccount(input: {
    organizationId: string;
    accountLogin: string;
    repositories: { fullName: string; defaultBranch: string }[];
  }): Promise<void> {
    await this.ensureGitHubIntegration(input.organizationId);
    await GitHubIntegrationModel.updateOne(
      { organizationId: new mongoose.Types.ObjectId(input.organizationId) },
      {
        $set: {
          connected: true,
          accountLogin: input.accountLogin,
          repositories: input.repositories.slice(0, 50),
          lastError: null,
          lastErrorAt: null,
        },
      },
    );
  }

  public async verifyAndTranslateGitHubWebhook(params: {
    organizationId: string;
    eventName: string;
    deliveryId: string;
    signature256: string;
    rawBody: string;
    payload: Record<string, unknown>;
  }): Promise<IngestEventRequest> {
    if (!mongoose.isValidObjectId(params.organizationId)) {
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, message: 'Organization not found.' });
    }

    const integration = await GitHubIntegrationModel.findOne({
      organizationId: new mongoose.Types.ObjectId(params.organizationId),
    })
      .select('+webhookSecretEncrypted')
      .lean();

    if (
      integration === null ||
      !integration.isEnabled ||
      integration.webhookSecretEncrypted == null
    ) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'GitHub webhook is not enabled or secret is not configured.',
      });
    }

    const secret = decryptSecret(
      integration.webhookSecretEncrypted,
      this.config.encryptionMasterKey,
    );
    if (
      secret === null ||
      !verifyGitHubWebhookSignature({
        signatureHeader: params.signature256,
        rawBody: params.rawBody,
        secret,
      })
    ) {
      await GitHubIntegrationModel.updateOne(
        { _id: integration._id },
        { $set: { lastError: 'Invalid GitHub X-Hub-Signature-256.', lastErrorAt: new Date() } },
      );
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid GitHub webhook signature.',
      });
    }

    const repoObj =
      typeof params.payload.repository === 'object' && params.payload.repository !== null
        ? (params.payload.repository as Record<string, unknown>)
        : undefined;
    const repoName =
      typeof repoObj?.full_name === 'string' ? repoObj.full_name : 'unknown-repository';
    const serviceId = repoName.includes('/') ? (repoName.split('/')[1] ?? repoName) : repoName;

    let type = 'LOG';
    let severity = 'INFO';
    let title = `GitHub ${params.eventName} on ${repoName}`;
    let deploymentId: string | undefined;

    if (params.eventName === 'push') {
      type = 'DEPLOYMENT';
      const ref = typeof params.payload.ref === 'string' ? params.payload.ref : 'unknown';
      const headSha =
        typeof params.payload.after === 'string' ? params.payload.after.slice(0, 8) : '';
      title = `Push to ${repoName} (${ref}) ${headSha}`.trim();
      deploymentId = headSha || undefined;
    } else if (params.eventName === 'pull_request') {
      type = 'DEPLOYMENT';
      const action = typeof params.payload.action === 'string' ? params.payload.action : 'updated';
      const pr =
        typeof params.payload.pull_request === 'object' && params.payload.pull_request !== null
          ? (params.payload.pull_request as Record<string, unknown>)
          : undefined;
      const prTitle = typeof pr?.title === 'string' ? pr.title : 'Pull request';
      title = `PR ${action} on ${repoName}: ${prTitle}`.slice(0, 220);
    } else if (params.eventName === 'deployment_status') {
      type = 'DEPLOYMENT';
      const depStatus =
        typeof params.payload.deployment_status === 'object' &&
        params.payload.deployment_status !== null
          ? (params.payload.deployment_status as Record<string, unknown>)
          : undefined;
      const state = typeof depStatus?.state === 'string' ? depStatus.state : 'unknown';
      severity = state === 'failure' || state === 'error' ? 'ERROR' : 'INFO';
      title = `Deployment ${state} on ${repoName}`;
    }

    await GitHubIntegrationModel.updateOne(
      { _id: integration._id },
      { $set: { lastReceivedAt: new Date(), lastError: null, lastErrorAt: null } },
    );

    return {
      projectId: repoName,
      serviceId,
      type,
      provider: 'github',
      sourceEventId: params.deliveryId,
      severity,
      title,
      timestamp: new Date().toISOString(),
      environment: 'production',
      tags: ['github', params.eventName],
      metadata: {
        repository: repoName,
        githubEvent: params.eventName,
        deliveryId: params.deliveryId,
      },
      ...(deploymentId !== undefined ? { correlationIds: { deploymentId } } : {}),
    };
  }

  private async ensureWebhookEndpoint(organizationId: string): Promise<WebhookEndpointDocument> {
    const orgObjId = new mongoose.Types.ObjectId(organizationId);
    const existing = await WebhookEndpointModel.findOne({ organizationId: orgObjId }).lean();
    if (existing !== null) {
      return existing;
    }

    const endpointToken = `wh_${randomBytes(16).toString('base64url')}`;
    const { plaintextSecret, secretPrefix } = generateWebhookSecret('whsec_');
    const secretEncrypted = encryptSecret(plaintextSecret, this.config.encryptionMasterKey);

    try {
      const created = await WebhookEndpointModel.create({
        organizationId: orgObjId,
        endpointToken,
        secretPrefix,
        secretEncrypted,
        isEnabled: true,
      });
      return created.toObject();
    } catch {
      const raced = await WebhookEndpointModel.findOne({ organizationId: orgObjId }).lean();
      if (raced !== null) {
        return raced;
      }
      throw new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Unable to initialize webhook endpoint.',
      });
    }
  }

  private async ensureGitHubIntegration(
    organizationId: string,
  ): Promise<GitHubIntegrationDocument> {
    const orgObjId = new mongoose.Types.ObjectId(organizationId);
    const existing = await GitHubIntegrationModel.findOne({ organizationId: orgObjId }).lean();
    if (existing !== null) {
      return existing;
    }

    try {
      const created = await GitHubIntegrationModel.create({
        organizationId: orgObjId,
        connected: false,
        repositories: [],
        isEnabled: true,
      });
      return created.toObject();
    } catch {
      const raced = await GitHubIntegrationModel.findOne({ organizationId: orgObjId }).lean();
      if (raced !== null) {
        return raced;
      }
      throw new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Unable to initialize GitHub integration.',
      });
    }
  }
}
