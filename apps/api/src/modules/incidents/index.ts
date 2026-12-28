import { defineModuleBoundary } from '../types.js';

export const incidentsModule = defineModuleBoundary('incidents');

export {
  IncidentModel,
  IncidentEvidenceModel,
  type IncidentDocument,
  type IncidentEvidenceDocument,
} from './incident.model.js';
export {
  IncidentCorrelationService,
  CorrelationEventProcessor,
  computeEventFingerprint,
} from './correlation.service.js';
