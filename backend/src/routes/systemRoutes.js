import { Router } from 'express';
import {
  getConnectionInfo,
  getHealth,
  getSystemStatus,
  getTargets,
  setSystemMode,
} from '../controllers/systemController.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { sensitiveControlLimiter } from '../middleware/rateLimiter.js';
import { requireProductionModeAuth } from '../middleware/targetAuth.js';
import { ModeSwitchSchema } from '../schemas/telemetrySchema.js';

const router = Router();

router.get('/health', getHealth);
router.get('/system/status', getSystemStatus);
router.get('/system/targets', getTargets);
router.post(
  '/system/mode',
  sensitiveControlLimiter,
  validateRequest({ body: ModeSwitchSchema }),
  requireProductionModeAuth,
  setSystemMode
);
router.get('/system/connection', getConnectionInfo);

export default router;
