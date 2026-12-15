import { Router } from 'express';
import {
  getRecorderStatus,
  pauseRecorder,
  resetRecorder,
  startRecorder,
  stopRecorder,
} from '../controllers/recorderController.js';
import { sensitiveControlLimiter } from '../middleware/rateLimiter.js';
import { requireLiveControlAuth } from '../middleware/targetAuth.js';

const router = Router();

router.get('/recorder/status', getRecorderStatus);
router.post('/recorder/start', sensitiveControlLimiter, requireLiveControlAuth, startRecorder);
router.post('/recorder/pause', sensitiveControlLimiter, requireLiveControlAuth, pauseRecorder);
router.post('/recorder/stop', sensitiveControlLimiter, requireLiveControlAuth, stopRecorder);
router.post('/recorder/reset', sensitiveControlLimiter, requireLiveControlAuth, resetRecorder);

export default router;
