import env from '../config/env.js';
import logger from '../utils/logger.js';

export class ApiError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(err, req, res, _next) {
  const status = err.status || err.statusCode || 500;
  const code = err.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  const message =
    status >= 500 && env.NODE_ENV === 'production'
      ? 'An internal server error occurred.'
      : err.message || 'Request failed';

  logger.error('HTTP request error', {
    method: req.method,
    path: req.originalUrl,
    status,
    code,
    error: err.message,
  });

  res.status(status).json({
    success: false,
    error: {
      code,
      message,
      ...(err.details ? { details: err.details } : {}),
    },
  });
}
