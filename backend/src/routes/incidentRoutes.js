import { Router } from 'express';
import {
  analyzeIncident,
  compareIncident,
  createReferenceTrace,
  deleteIncident,
  getIncident,
  getIncidentCausality,
  getIncidentDna,
  getIncidentEvents,
  getIncidentTimeline,
  listIncidents,
  listTraces,
  updateIncident,
} from '../controllers/incidentController.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  IncidentUpdateSchema,
  ReferenceTraceCreateSchema,
} from '../schemas/incidentSchema.js';

const router = Router();

router.get('/incidents', listIncidents);
router.get('/incidents/:id', getIncident);
router.get('/incidents/:id/events', getIncidentEvents);
router.get('/incidents/:id/timeline', getIncidentTimeline);
router.get('/incidents/:id/dna', getIncidentDna);
router.get('/incidents/:id/causality', getIncidentCausality);
router.get('/incidents/:id/compare', compareIncident);
router.post('/incidents/:id/analyze', analyzeIncident);
router.patch(
  '/incidents/:id',
  validateRequest({ body: IncidentUpdateSchema }),
  updateIncident
);
router.delete('/incidents/:id', deleteIncident);

router.get('/traces', listTraces);
router.post(
  '/traces/reference',
  validateRequest({ body: ReferenceTraceCreateSchema }),
  createReferenceTrace
);

export default router;
