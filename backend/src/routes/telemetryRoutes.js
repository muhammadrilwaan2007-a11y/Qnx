import { Router } from 'express';
import { getTelemetry, getTelemetryHistory } from '../controllers/telemetryController.js';

const router = Router();

router.get('/telemetry', getTelemetry);
router.get('/telemetry/history', getTelemetryHistory);

export default router;
