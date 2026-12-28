import { defineModuleBoundary } from '../types.js';

export const usersModule = defineModuleBoundary('users');

export { UserModel, type UserDocument } from './user.model.js';
export {
  toPublicUser,
  findUserByEmail,
  findUserByEmailWithPassword,
  findUserByGoogleSub,
  findUserById,
  findUserByIdWithPassword,
  findUsersByIds,
  createUserRecord,
  linkGoogleSubToUser,
  updateUserPasswordHash,
} from './user.service.js';
