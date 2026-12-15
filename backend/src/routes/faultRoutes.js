import { Router } from 'express';
import {
  getFaultStatus,
  injectFault,
  listScenarios,
  resetFaults,
} from '../controllers/faultController.js';
import { sensitiveControlLimiter } from '../middleware/rateLimiter.js';
import {
  requireLiveControlAuth,
  requireLiveFaultInjectionEnabled,
} from '../middleware/targetAuth.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { FaultInjectRequestSchema } from '../schemas/faultSchema.js';

const router = Router();

router.get('/faults/scenarios', listScenarios);
router.get('/faults/status', getFaultStatus);
router.post(
  '/faults/inject',
  sensitiveControlLimiter,
  requireLiveControlAuth,
  requireLiveFaultInjectionEnabled,
  validateRequest({ body: FaultInjectRequestSchema }),
  injectFault
);
router.post(
  '/faults/reset',
  sensitiveControlLimiter,
  requireLiveControlAuth,
  resetFaults
);

export default router;
