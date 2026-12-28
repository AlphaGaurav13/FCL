import mongoose, { Schema, type Types } from 'mongoose';

export interface GitHubRepositoryRef {
  fullName: string;
  defaultBranch: string;
}

export interface GitHubIntegrationDocument {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  connected: boolean;
  accountLogin?: string | null;
  repositories: GitHubRepositoryRef[];
  webhookSecretPrefix?: string | null;
  webhookSecretEncrypted?: string | null;
  isEnabled: boolean;
  lastReceivedAt?: Date | null;
  lastError?: string | null;
  lastErrorAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const repoSchema = new Schema<GitHubRepositoryRef>(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 160 },
    defaultBranch: { type: String, required: true, trim: true, default: 'main', maxlength: 100 },
  },
  { _id: false },
);

const githubIntegrationSchema = new Schema<GitHubIntegrationDocument>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      unique: true,
    },
    connected: { type: Boolean, default: false },
    accountLogin: { type: String, default: null, trim: true, maxlength: 100 },
    repositories: { type: [repoSchema], default: [] },
    webhookSecretPrefix: { type: String, default: null, maxlength: 24 },
    webhookSecretEncrypted: { type: String, default: null, select: false },
    isEnabled: { type: Boolean, default: true },
    lastReceivedAt: { type: Date, default: null },
    lastError: { type: String, default: null, maxlength: 500 },
    lastErrorAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        const record = ret as Record<string, unknown>;
        delete record.webhookSecretEncrypted;
        return record;
      },
    },
  },
);

export const GitHubIntegrationModel =
  (mongoose.models.GitHubIntegration as mongoose.Model<GitHubIntegrationDocument> | undefined) ??
  mongoose.model<GitHubIntegrationDocument>('GitHubIntegration', githubIntegrationSchema);
