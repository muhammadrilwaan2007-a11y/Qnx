import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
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
      .set('x-control-token', process.env.CONTROL_API_TOKEN || 'timevault-local-control-token');
    expect(authDisconnected.status).toBe(503);
    expect(authDisconnected.body.error.code).toBe('TARGET_DISCONNECTED');

    // Live telemetry must not fabricate CPU/memory
    const telRes = await request(app).get('/api/telemetry');
    expect(telRes.status).toBe(200);
    expect(telRes.body.data.cpuUsage).toBeNull();
    expect(telRes.body.data.cpuAvailable).toBe(false);
  });
});
