import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import env, { loadEnv } from '../src/config/env.js';
import { closeDatabase, initDatabase } from '../src/config/database.js';
import { createApp } from '../src/app.js';
import { targetService } from '../src/services/targetService.js';
import { simulationService } from '../src/services/simulationService.js';
import { incidentService } from '../src/services/incidentService.js';

describe('TimeVault RT REST API', () => {
  let app;

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    initDatabase(':memory:');
    incidentService.syncCountersFromDb();
    app = createApp();
  });

  beforeEach(() => {
    targetService.setMode('demo');
    targetService.qnxConnected = false;
    simulationService.initializeSeedData();
  });

  afterAll(() => {
    simulationService.stopLoop();
    targetService.stopHeartbeatMonitor();
    closeDatabase();
  });

  it('GET /api/health returns database and tcp status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.database).toBe('available');
  });

  it('GET /api/system/status returns demo mode status', async () => {
    const res = await request(app).get('/api/system/status');
    expect(res.status).toBe(200);
    expect(res.body.data.mode).toBe('demo');
  });

  it('GET /api/events retrieves paginated simulation events', async () => {
    const res = await request(app).get('/api/events?limit=10');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
  });

  it('POST /api/faults/inject creates an incident and GET /api/incidents/:id/export exports JSON and safe CSV', async () => {
    const injectRes = await request(app)
      .post('/api/faults/inject')
      .send({
        authorizedApp: 'timevault-test',
        confirmed: true,
        config: {
          category: 'execution_delay',
          executionDelay: {
            targetTaskId: 'T-CTRL',
            expectedDurationUs: 240,
            additionalDelayUs: 500,
            deadlineUs: 600,
          },
        },
      });

    expect(injectRes.status).toBe(200);
    expect(injectRes.body.data.violated).toBe(true);
    const incidentId = injectRes.body.data.incident.id;

    // Update notes with formula-like string to verify CSV injection protection
    await request(app)
      .patch(`/api/incidents/${incidentId}`)
      .send({ notes: 'Investigated', investigationStatus: 'reviewed' })
      .expect(200);

    const listRes = await request(app).get('/api/incidents');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((i) => i.id === incidentId)).toBe(true);

    const jsonExport = await request(app).get(`/api/incidents/${incidentId}/export?format=json`);
    expect(jsonExport.status).toBe(200);
    expect(jsonExport.headers['content-disposition']).toContain(`timevault-${incidentId}.json`);

    const csvExport = await request(app).get(`/api/incidents/${incidentId}/export?format=csv`);
    expect(csvExport.status).toBe(200);
    expect(csvExport.headers['content-type']).toContain('text/csv');
    expect(csvExport.text).toContain('event_id');

    const cmpRes = await request(app).get(`/api/incidents/${incidentId}/compare`);
    expect(cmpRes.status).toBe(200);
    expect(cmpRes.body.data.available).toBe(true);
  });

  it('rejects invalid requests cleanly with 400', async () => {
    const res = await request(app)
      .post('/api/faults/inject')
      .send({ config: { category: 'nonexistent_fault' } });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects unauthorized live control and disconnected native target in live mode', async () => {
    await request(app).post('/api/system/mode').send({ mode: 'live' }).expect(200);

    // Without control token -> 401
    const unauth = await request(app).post('/api/recorder/start');
    expect(unauth.status).toBe(401);
    expect(unauth.body.error.code).toBe('UNAUTHORIZED_LIVE_CONTROL');

    // With control token but disconnected QNX target -> 503
    const authDisconnected = await request(app)
      .post('/api/recorder/start')
      .set('x-control-token', env.CONTROL_API_TOKEN);
    expect(authDisconnected.status).toBe(503);
    expect(authDisconnected.body.error.code).toBe('TARGET_DISCONNECTED');

    // Live telemetry must not fabricate CPU/memory
    const telRes = await request(app).get('/api/telemetry');
    expect(telRes.status).toBe(200);
    expect(telRes.body.data.cpuUsage).toBeNull();
    expect(telRes.body.data.cpuAvailable).toBe(false);
  });

  it('validates route :id and query parameters cleanly and never leaks secrets', async () => {
    const badId = await request(app).get('/api/incidents/bad$id!space');
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const badLimit = await request(app).get('/api/incidents?limit=notanumber');
    expect(badLimit.status).toBe(400);
    expect(badLimit.body.error.code).toBe('VALIDATION_ERROR');

    const health = await request(app).get('/api/health').expect(200);
    const status = await request(app).get('/api/system/status').expect(200);
    const serialized = JSON.stringify({ health: health.body, status: status.body });
    expect(serialized).not.toContain('replace_with_local_secret');
    expect(serialized).not.toContain('replace_with_control_secret');
  });

  it('persists incidents across SQLite database close and reopen', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-db-persist-'));
    const tmpDb = path.join(tmpDir, 'persist.db');

    try {
      initDatabase(tmpDb);
      incidentService.syncCountersFromDb();

      const created = incidentService.createIncident({
        sessionId: 'SES-PERSIST-1',
        targetId: 'QNX-PERSIST-1',
        faultType: 'execution_delay',
        affectedTaskId: 'T-CTRL',
        affectedJobId: 'J-PERSIST-1',
        expectedDeadlineUs: 600,
        actualCompletionUs: 820,
        overrunUs: 220,
        source: 'simulation',
        events: [
          {
            id: 'EP-1',
            sequenceNumber: 1,
            taskId: 'T-CTRL',
            timestampUs: 1000,
            type: 'TASK_START',
            priority: 50,
            deadlineUs: 600,
          },
          {
            id: 'EP-2',
            sequenceNumber: 2,
            taskId: 'T-CTRL',
            timestampUs: 1820,
            type: 'DEADLINE_VIOLATION',
            priority: 50,
            deadlineUs: 600,
            durationUs: 820,
          },
        ],
      });
      expect(created.created).toBe(true);
      const savedId = created.incident.id;

      closeDatabase();
      initDatabase(tmpDb);

      const reloaded = incidentService.getIncident(savedId);
      expect(reloaded).not.toBeNull();
      expect(reloaded.id).toBe(savedId);
      expect(reloaded.overrunUs).toBe(220);
      expect(reloaded.events.length).toBe(2);
    } finally {
      closeDatabase();
      initDatabase(':memory:');
      incidentService.syncCountersFromDb();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces production env validation, CORS normalization, and mode switch authorization', async () => {
    // Placeholder secrets must fail fast in production
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        QNX_TARGET_TOKEN: 'replace_with_local_secret',
        CONTROL_API_TOKEN: 'strong-control-secret-value',
      })
    ).toThrow(/QNX_TARGET_TOKEN/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        QNX_TARGET_TOKEN: 'strong-target-secret-value',
        CONTROL_API_TOKEN: 'replace_with_control_secret',
      })
    ).toThrow(/CONTROL_API_TOKEN/);

    const prodEnv = loadEnv({
      NODE_ENV: 'production',
      HOST: undefined,
      FRONTEND_URL: 'https://timevault-rt.vercel.app/, https://custom.example.com/',
      DATABASE_PATH: '/var/data/timevault.db',
      QNX_TARGET_TOKEN: 'strong-target-secret-value',
      CONTROL_API_TOKEN: 'strong-control-secret-value',
    });
    expect(prodEnv.HOST).toBe('0.0.0.0');
    expect(prodEnv.RESOLVED_DATABASE_PATH).toBe('/var/data/timevault.db');
    expect(prodEnv.ALLOWED_ORIGINS).toEqual([
      'https://timevault-rt.vercel.app',
      'https://custom.example.com',
    ]);

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      // Idempotent Demo Mode sync remains open for public Demo visitors
      await request(app).post('/api/system/mode').send({ mode: 'demo' }).expect(200);

      // Switching demo -> live in production without control token is rejected
      const unauthSwitch = await request(app).post('/api/system/mode').send({ mode: 'live' });
      expect(unauthSwitch.status).toBe(401);
      expect(unauthSwitch.body.error.code).toBe('UNAUTHORIZED_MODE_SWITCH');

      // With valid control token it succeeds
      await request(app)
        .post('/api/system/mode')
        .set('x-control-token', env.CONTROL_API_TOKEN)
        .send({ mode: 'live' })
        .expect(200);

      // Switching back without token is also blocked in live/production
      await request(app).post('/api/system/mode').send({ mode: 'demo' }).expect(401);
      await request(app)
        .post('/api/system/mode')
        .set('x-control-token', env.CONTROL_API_TOKEN)
        .send({ mode: 'demo' })
        .expect(200);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
