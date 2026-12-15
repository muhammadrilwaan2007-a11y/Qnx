import crypto from 'node:crypto';
import env from '../config/env.js';
import { targetService } from '../services/targetService.js';

function tokenMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Protects live recorder & live fault injection endpoints with CONTROL_API_TOKEN.
 * In Demo Mode, commands route strictly to the local simulation engine and are permitted.
 */
export function requireLiveControlAuth(req, res, next) {
  const status = targetService.getSystemStatus();
  if (status.mode === 'demo') {
    return next();
  }

  const headerToken =
    req.get('x-control-token') ||
    (req.get('authorization')?.startsWith('Bearer ')
      ? req.get('authorization').slice(7).trim()
      : null);

  if (!headerToken || !tokenMatch(headerToken, env.CONTROL_API_TOKEN)) {
    return res.status(401).json({
      success: false,
      error: {
        code: 'UNAUTHORIZED_LIVE_CONTROL',
        message: 'Valid control authorization token is required for Live QNX Mode control.',
      },
    });
  }

  return next();
}

export function requireLiveFaultInjectionEnabled(req, res, next) {
  const status = targetService.getSystemStatus();
  if (status.mode === 'demo') {
    return next();
  }

  if (!env.ENABLE_LIVE_FAULT_INJECTION) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'LIVE_FAULT_INJECTION_DISABLED',
        message:
          'Live QNX fault injection is disabled by server configuration (ENABLE_LIVE_FAULT_INJECTION=false).',
      },
    });
  }

  return next();
}

/**
 * In production, switching operating mode (e.g. demo <-> live) requires CONTROL_API_TOKEN
 * so anonymous visitors cannot lock a shared public Demo backend into Live Mode.
 * Idempotent requests matching the current mode (e.g. Demo Mode syncs) pass through cleanly.
 */
export function requireProductionModeAuth(req, res, next) {
  const status = targetService.getSystemStatus();
  const requestedMode = req.validatedBody?.mode;

  if (requestedMode && requestedMode === status.mode) {
    return next();
  }

  const runtimeEnv = process.env.NODE_ENV || env.NODE_ENV;
  if (runtimeEnv !== 'production' && status.mode !== 'live') {
    return next();
  }

  const headerToken =
    req.get('x-control-token') ||
    (req.get('authorization')?.startsWith('Bearer ')
      ? req.get('authorization').slice(7).trim()
      : null);

  if (!headerToken || !tokenMatch(headerToken, env.CONTROL_API_TOKEN)) {
    return res.status(401).json({
      success: false,
      error: {
        code: 'UNAUTHORIZED_MODE_SWITCH',
        message:
          'Valid control authorization token is required to switch system mode in Live QNX Mode or production.',
      },
    });
  }

  return next();
}
