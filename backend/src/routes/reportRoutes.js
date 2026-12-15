import { Router } from 'express';
import { exportIncident, getIncidentReport } from '../controllers/reportController.js';

const router = Router();

router.get('/incidents/:id/export', exportIncident);
router.get('/incidents/:id/report', getIncidentReport);

export default router;
