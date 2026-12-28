import mongoose, { Schema, type Types } from 'mongoose';

export interface WebhookEndpointDocument {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  endpointToken: string;
  secretPrefix: string;
  secretEncrypted: string;
  isEnabled: boolean;
  lastReceivedAt?: Date | null;
  lastError?: string | null;
  lastErrorAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const webhookEndpointSchema = new Schema<WebhookEndpointDocument>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      unique: true,
    },
    endpointToken: { type: String, required: true, unique: true, maxlength: 64 },
    secretPrefix: { type: String, required: true, maxlength: 24 },
    secretEncrypted: { type: String, required: true, select: false },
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
        delete record.secretEncrypted;
        return record;
      },
    },
  },
);

export const WebhookEndpointModel =
  (mongoose.models.WebhookEndpoint as mongoose.Model<WebhookEndpointDocument> | undefined) ??
  mongoose.model<WebhookEndpointDocument>('WebhookEndpoint', webhookEndpointSchema);
