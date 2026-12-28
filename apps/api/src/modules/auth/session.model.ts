import mongoose, { Schema, type Types } from 'mongoose';

export interface SessionDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenFamily: string;
  refreshTokenHash: string;
  replacedBySessionId?: Types.ObjectId | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt?: Date | null;
  revokedReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const sessionSchema = new Schema<SessionDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenFamily: { type: String, required: true, index: true },
    refreshTokenHash: { type: String, required: true, unique: true, select: false },
    replacedBySessionId: { type: Schema.Types.ObjectId, ref: 'Session', default: null },
    userAgent: { type: String, default: null, maxlength: 512 },
    ipAddress: { type: String, default: null, maxlength: 64 },
    lastUsedAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null, index: true },
    revokedReason: { type: String, default: null, maxlength: 100 },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        const record = ret as Record<string, unknown>;
        delete record.refreshTokenHash;
        return record;
      },
    },
  },
);

// Automatically remove sessions only after expiry.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });

export const SessionModel =
  (mongoose.models.Session as mongoose.Model<SessionDocument> | undefined) ??
  mongoose.model<SessionDocument>('Session', sessionSchema);
