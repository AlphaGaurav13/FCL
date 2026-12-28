import mongoose, { Schema, type Types } from 'mongoose';
import { ORG_ROLES, type OrgRole } from '@signalbridge/shared';

export interface MembershipDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  organizationId: Types.ObjectId;
  role: OrgRole;
  createdAt: Date;
  updatedAt: Date;
}

const membershipSchema = new Schema<MembershipDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ORG_ROLES,
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

membershipSchema.index({ organizationId: 1, userId: 1 }, { unique: true });

export const MembershipModel =
  (mongoose.models.Membership as mongoose.Model<MembershipDocument> | undefined) ??
  mongoose.model<MembershipDocument>('Membership', membershipSchema);
