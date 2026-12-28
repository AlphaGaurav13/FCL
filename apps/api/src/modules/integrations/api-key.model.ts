import mongoose, { Schema, type Types } from 'mongoose';
import { INTEGRATION_KEY_SCOPES, type IntegrationKeyScope } from '@signalbridge/shared';

export interface IntegrationApiKeyDocument {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: IntegrationKeyScope[];
  createdByUserId: Types.ObjectId;
  lastUsedAt?: Date | null;
  revokedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const integrationApiKeySchema = new Schema<IntegrationApiKeyDocument>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    keyPrefix: { type: String, required: true, maxlength: 24 },
    keyHash: { type: String, required: true, unique: true, select: false },
    scopes: {
      type: [String],
      enum: INTEGRATION_KEY_SCOPES,
      required: true,
      default: ['events:ingest'],
    },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    lastUsedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null, index: true },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        const record = ret as Record<string, unknown>;
        delete record.keyHash;
        return record;
      },
    },
  },
);

integrationApiKeySchema.index({ organizationId: 1, revokedAt: 1, createdAt: -1 });

export const IntegrationApiKeyModel =
  (mongoose.models.IntegrationApiKey as mongoose.Model<IntegrationApiKeyDocument> | undefined) ??
  mongoose.model<IntegrationApiKeyDocument>('IntegrationApiKey', integrationApiKeySchema);
