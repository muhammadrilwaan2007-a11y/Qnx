import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import env from './config/env.js';
import logger from './utils/logger.js';
import { apiRateLimiter } from './middleware/rateLimiter.js';
import { notFoundHandler } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

import systemRoutes from './routes/systemRoutes.js';
import telemetryRoutes from './routes/telemetryRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import eventRoutes from './routes/eventRoutes.js';
import recorderRoutes from './routes/recorderRoutes.js';
import incidentRoutes from './routes/incidentRoutes.js';
import faultRoutes from './routes/faultRoutes.js';
import reportRoutes from './routes/reportRoutes.js';

export function createApp() {
  const app = express();

  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (env.ALLOWED_ORIGINS.includes(normalized)) return callback(null, true);
        return callback(null, false);
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-control-token'],
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use('/api', apiRateLimiter);

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      if (env.NODE_ENV !== 'test') {
        logger.debug('HTTP request', {
          method: req.method,
          path: req.originalUrl,
          status: res.statusCode,
          durationMs: Date.now() - start,
        });
      }
    });
    next();
  });

  app.use('/api', systemRoutes);
  app.use('/api', telemetryRoutes);
  app.use('/api', taskRoutes);
  app.use('/api', eventRoutes);
  app.use('/api', recorderRoutes);
  app.use('/api', reportRoutes);
  app.use('/api', incidentRoutes);
  app.use('/api', faultRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
