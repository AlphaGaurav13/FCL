import { defineModuleBoundary } from '../types.js';

export const membershipsModule = defineModuleBoundary('memberships');

export { MembershipModel, type MembershipDocument } from './membership.model.js';
export {
  findMembership,
  listUserOrganizations,
  createOrganizationWithOwner,
  listOrganizationMembers,
  addMemberByEmail,
  updateMemberRole,
  removeMember,
} from './membership.service.js';
