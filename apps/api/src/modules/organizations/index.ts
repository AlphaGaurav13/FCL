import { defineModuleBoundary } from '../types.js';

export const organizationsModule = defineModuleBoundary('organizations');

export { OrganizationModel, type OrganizationDocument } from './organization.model.js';
export {
  slugifyOrganizationName,
  toOrganizationSummary,
  createOrganizationRecord,
  findOrganizationById,
  findOrganizationsByIds,
  updateOrganizationRecord,
  deactivateOrganizationRecord,
} from './organization.service.js';
