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
  IncidentIdParamSchema,
  IncidentListQuerySchema,
  IncidentUpdateSchema,
  ReferenceTraceCreateSchema,
} from '../schemas/incidentSchema.js';

const router = Router();

router.get('/incidents', validateRequest({ query: IncidentListQuerySchema }), listIncidents);
router.get('/incidents/:id', validateRequest({ params: IncidentIdParamSchema }), getIncident);
router.get('/incidents/:id/events', validateRequest({ params: IncidentIdParamSchema }), getIncidentEvents);
router.get('/incidents/:id/timeline', validateRequest({ params: IncidentIdParamSchema }), getIncidentTimeline);
router.get('/incidents/:id/dna', validateRequest({ params: IncidentIdParamSchema }), getIncidentDna);
router.get('/incidents/:id/causality', validateRequest({ params: IncidentIdParamSchema }), getIncidentCausality);
router.get('/incidents/:id/compare', validateRequest({ params: IncidentIdParamSchema }), compareIncident);
router.post('/incidents/:id/analyze', validateRequest({ params: IncidentIdParamSchema }), analyzeIncident);
router.patch(
  '/incidents/:id',
  validateRequest({ params: IncidentIdParamSchema, body: IncidentUpdateSchema }),
  updateIncident
);
router.delete('/incidents/:id', validateRequest({ params: IncidentIdParamSchema }), deleteIncident);

router.get('/traces', listTraces);
router.post(
  '/traces/reference',
  validateRequest({ body: ReferenceTraceCreateSchema }),
  createReferenceTrace
);

export default router;
