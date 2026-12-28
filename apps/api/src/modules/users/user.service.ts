import mongoose from 'mongoose';
import type { PublicUser } from '@signalbridge/shared';
import { UserModel, type UserDocument } from './user.model.js';

export function toPublicUser(
  doc: Pick<
    UserDocument,
    '_id' | 'name' | 'email' | 'isActive' | 'emailVerifiedAt' | 'createdAt' | 'updatedAt'
  >,
): PublicUser {
  return {
    id: doc._id.toString(),
    name: doc.name,
    email: doc.email,
    isActive: doc.isActive,
    emailVerifiedAt: doc.emailVerifiedAt != null ? doc.emailVerifiedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function findUserByEmailWithPassword(email: string): Promise<UserDocument | null> {
  return UserModel.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash').lean();
}

export async function findUserByEmail(email: string): Promise<UserDocument | null> {
  return UserModel.findOne({ email: email.trim().toLowerCase() }).select('+googleSub').lean();
}

export async function findUserByGoogleSub(googleSub: string): Promise<UserDocument | null> {
  return UserModel.findOne({ googleSub }).select('+googleSub').lean();
}

export async function findUserById(userId: string): Promise<UserDocument | null> {
  if (!mongoose.isValidObjectId(userId)) {
    return null;
  }
  return UserModel.findById(userId).lean();
}

export async function findUserByIdWithPassword(userId: string): Promise<UserDocument | null> {
  if (!mongoose.isValidObjectId(userId)) {
    return null;
  }
  return UserModel.findById(userId).select('+passwordHash').lean();
}

export async function findUsersByIds(userIds: readonly string[]): Promise<UserDocument[]> {
  const validIds = userIds
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));
  if (validIds.length === 0) {
    return [];
  }
  return UserModel.find({ _id: { $in: validIds } }).lean();
}

export async function createUserRecord(input: {
  name: string;
  email: string;
  passwordHash?: string | null;
  googleSub?: string | null;
  emailVerifiedAt?: Date | null;
}): Promise<UserDocument> {
  const created = await UserModel.create({
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    passwordHash: input.passwordHash ?? null,
    googleSub: input.googleSub ?? null,
    passwordChangedAt: input.passwordHash != null ? new Date() : null,
    emailVerifiedAt: input.emailVerifiedAt ?? null,
  });
  return created.toObject();
}

export async function linkGoogleSubToUser(
  userId: string,
  googleSub: string,
  verifyEmail: boolean,
): Promise<UserDocument | null> {
  const updates: Record<string, unknown> = { googleSub };
  if (verifyEmail) {
    updates.emailVerifiedAt = new Date();
  }
  return UserModel.findOneAndUpdate(
    { _id: new mongoose.Types.ObjectId(userId) },
    { $set: updates },
    { new: true },
  )
    .select('+googleSub')
    .lean();
}

export async function updateUserPasswordHash(userId: string, passwordHash: string): Promise<void> {
  await UserModel.updateOne(
    { _id: new mongoose.Types.ObjectId(userId) },
    { $set: { passwordHash, passwordChangedAt: new Date() } },
  );
}
