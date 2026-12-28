import { defineModuleBoundary } from '../types.js';

export const integrationsModule = defineModuleBoundary('integrations');

export { IntegrationApiKeyModel, type IntegrationApiKeyDocument } from './api-key.model.js';
export { WebhookEndpointModel, type WebhookEndpointDocument } from './webhook-endpoint.model.js';
export {
  GitHubIntegrationModel,
  type GitHubIntegrationDocument,
  type GitHubRepositoryRef,
} from './github-integration.model.js';
export {
  IntegrationsService,
  type IntegrationsServiceConfig,
  type GitHubOAuthAppConfig,
} from './integrations.service.js';
export { verifySignalBridgeWebhookSignature, verifyGitHubWebhookSignature } from './crypto.js';
