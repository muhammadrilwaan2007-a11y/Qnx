import { Router } from 'express';
import { exportIncident, getIncidentReport } from '../controllers/reportController.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { IncidentIdParamSchema } from '../schemas/incidentSchema.js';

const router = Router();

router.get('/incidents/:id/export', validateRequest({ params: IncidentIdParamSchema }), exportIncident);
router.get('/incidents/:id/report', validateRequest({ params: IncidentIdParamSchema }), getIncidentReport);

export default router;
