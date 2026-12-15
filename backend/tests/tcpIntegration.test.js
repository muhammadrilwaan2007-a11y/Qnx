import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { startServer } from '../src/server.js';
import { targetService } from '../src/services/targetService.js';
import env from '../src/config/env.js';

describe('TCP Ingestion & Native Command-Ack Flow', () => {
  let runtime;
  let baseUrl;
  let tcpPort;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    targetService.setMode('live');
    runtime = await startServer({
      httpPort: 0,
      httpHost: '127.0.0.1',
      tcpPort: 0,
      tcpHost: '127.0.0.1',
      dbPath: ':memory:',
      enableSimLoop: false,
    });
    const httpAddr = runtime.httpServer.address();
    baseUrl = `http://127.0.0.1:${httpAddr.port}`;
    const health = await request(baseUrl).get('/api/health').expect(200);
    tcpPort = health.body.data.tcpListener.port;
    targetService.setMode('live');
  });

  afterAll(async () => {
    if (runtime) {
      await runtime.stop();
    }
  });

  it('authenticates target over TCP, ingests QNX events/incident, handles command ack, and disconnects cleanly', async () => {
    const socket = net.createConnection({ host: '127.0.0.1', port: tcpPort });
    await new Promise((resolve) => socket.once('connect', resolve));

    const ackPromise = new Promise((resolve) => {
      socket.once('data', (chunk) => resolve(chunk.toString('utf8')));
    });

    socket.write(
      JSON.stringify({
        protocolVersion: '1.0',
        type: 'hello',
        targetId: 'QNX-800-REAL-01',
        sessionId: 'SES-QNX-REAL-01',
        sequenceNumber: 1,
        payload: {
          token: env.QNX_TARGET_TOKEN,
          osVersion: 'QNX Neutrino 8.0.0',
          architecture: 'x86_64',
          clockFrequency: 2400000000,
          bufferCapacity: 4096,
          capabilities: ['ClockCycles', 'MsgSend', 'PTHREAD_PRIO_INHERIT'],
        },
      }) + '\n'
    );

    const helloAck = await ackPromise;
    expect(helloAck).toContain('Handshake authenticated');

    // Verify status reflects live QNX target connection
    const statusRes = await request(baseUrl).get('/api/system/status').expect(200);
    expect(statusRes.body.data.targetConnected).toBe(true);
    expect(statusRes.body.data.targetId).toBe('QNX-800-REAL-01');

    // Stream event_batch + duplicate event sequence + incident (including unfinished null completion)
    socket.write(
      JSON.stringify({
        protocolVersion: '1.0',
        type: 'event_batch',
        targetId: 'QNX-800-REAL-01',
        sessionId: 'SES-QNX-REAL-01',
        sequenceNumber: 2,
        payload: {
          nativeDeadlineDetection: true,
          events: [
            {
              id: 'QNX-E1',
              sequenceNumber: 1,
              taskId: 'T-CTRL',
              jobId: 'J-QNX-1',
              timestampUs: 1000,
              type: 'TASK_START',
              priority: 50,
              deadlineUs: 600,
            },
            {
              id: 'QNX-E2',
              sequenceNumber: 2,
              taskId: 'T-CTRL',
              jobId: 'J-QNX-1',
              timestampUs: 1750,
              type: 'DEADLINE_MISS',
              priority: 50,
              deadlineUs: 600,
              durationUs: 750,
            },
            {
              id: 'QNX-E1-DUP',
              sequenceNumber: 1,
              taskId: 'T-CTRL',
              jobId: 'J-QNX-1',
              timestampUs: 1000,
              type: 'TASK_START',
              priority: 50,
              deadlineUs: 600,
            },
          ],
        },
      }) + '\n'
    );

    socket.write(
      JSON.stringify({
        protocolVersion: '1.0',
        type: 'incident',
        targetId: 'QNX-800-REAL-01',
        sessionId: 'SES-QNX-REAL-01',
        sequenceNumber: 3,
        payload: {
          faultType: 'execution_delay',
          affectedTaskId: 'T-CTRL',
          affectedJobId: 'J-QNX-1',
          expectedDeadlineUs: 600,
          actualCompletionUs: 750,
          overrunUs: 150,
          events: [
            {
              id: 'QNX-E1',
              sequenceNumber: 1,
              taskId: 'T-CTRL',
              jobId: 'J-QNX-1',
              timestampUs: 1000,
              type: 'TASK_START',
              priority: 50,
              deadlineUs: 600,
            },
            {
              id: 'QNX-E2',
              sequenceNumber: 2,
              taskId: 'T-CTRL',
              jobId: 'J-QNX-1',
              timestampUs: 1750,
              type: 'DEADLINE_MISS',
              priority: 50,
              deadlineUs: 600,
              durationUs: 750,
            },
          ],
        },
      }) + '\n'
    );

    // Unfinished timeout incident (actualCompletionUs: null, overrunUs: null)
    socket.write(
      JSON.stringify({
        protocolVersion: '1.0',
        type: 'incident',
        targetId: 'QNX-800-REAL-01',
        sessionId: 'SES-QNX-REAL-01',
        sequenceNumber: 4,
        payload: {
          faultType: 'ipc_timeout',
          affectedTaskId: 'T-IPC',
          affectedJobId: 'J-QNX-UNFIN',
          expectedDeadlineUs: 500,
          actualCompletionUs: null,
          overrunUs: null,
          events: [
            {
              id: 'QNX-E3',
              sequenceNumber: 3,
              taskId: 'T-IPC',
              jobId: 'J-QNX-UNFIN',
              timestampUs: 2200,
              type: 'IPC_SEND',
              priority: 35,
              channelId: 'CH-QNX-SYNC',
            },
          ],
        },
      }) + '\n'
    );

    await new Promise((r) => setTimeout(r, 150));

    // Duplicate sequenceNumber=1 must be deduplicated cleanly (only 2 unique events in SES-QNX-REAL-01)
    const evRes = await request(baseUrl)
      .get('/api/events?sessionId=SES-QNX-REAL-01')
      .expect(200);
    expect(evRes.body.data.length).toBe(2);

    const incRes = await request(baseUrl).get('/api/incidents?source=qnx').expect(200);
    expect(incRes.body.data.length).toBe(2);
    const unfinishedInc = incRes.body.data.find((i) => i.affectedJobId === 'J-QNX-UNFIN');
    expect(unfinishedInc).toBeDefined();
    expect(unfinishedInc.actualCompletionUs).toBeNull();
    expect(unfinishedInc.overrunUs).toBeNull();
    const qnxInc = incRes.body.data[0];
    expect(qnxInc.source).toBe('qnx');

    // Ensure QNX incident cannot be deleted via REST
    await request(baseUrl).delete(`/api/incidents/${qnxInc.id}`).expect(403);

    // Ensure healthy comparison returns unavailable when no QNX healthy reference trace exists
    const cmpRes = await request(baseUrl).get(`/api/incidents/${qnxInc.id}/compare`).expect(200);
    expect(cmpRes.body.data.available).toBe(false);

    // Test command -> command_ack flow for live recorder pause
    socket.on('data', (chunk) => {
      const lines = chunk.toString('utf8').split('\n').filter(Boolean);
      for (const line of lines) {
        const msg = JSON.parse(line);
        if (msg.type === 'command') {
          socket.write(
            JSON.stringify({
              protocolVersion: '1.0',
              type: 'command_ack',
              targetId: 'QNX-800-REAL-01',
              sessionId: 'SES-QNX-REAL-01',
              sequenceNumber: 4,
              payload: {
                commandId: msg.payload.commandId,
                accepted: true,
                recordingState:
                  msg.payload.action === 'pause_recording' ? 'paused' : 'recording',
              },
            }) + '\n'
          );
        }
      }
    });

    // Regression test (Phase 1 Task 3): Unauthenticated socket B connects and sends invalid auth
    const socketB = net.createConnection({ host: '127.0.0.1', port: tcpPort });
    await new Promise((resolve) => socketB.once('connect', resolve));

    // Unauthenticated event_batch must be rejected with UNAUTHENTICATED before hello
    const unauthBatchErrPromise = new Promise((resolve) => {
      socketB.once('data', (chunk) => resolve(chunk.toString('utf8')));
    });
    socketB.write(
      JSON.stringify({
        protocolVersion: '1.0',
        type: 'event_batch',
        targetId: 'ROGUE-NODE',
        sessionId: 'SES-ROGUE',
        sequenceNumber: 1,
        payload: { events: [] },
      }) + '\n'
    );
    const unauthBatchErr = await unauthBatchErrPromise;
    expect(unauthBatchErr).toContain('UNAUTHENTICATED');

    // While socketB is connected (unauthenticated), socketA must stay active
    const midStatus = await request(baseUrl).get('/api/system/status').expect(200);
    expect(midStatus.body.data.targetConnected).toBe(true);
    expect(midStatus.body.data.targetId).toBe('QNX-800-REAL-01');

    const socketBErrPromise = new Promise((resolve) => {
      socketB.once('data', (chunk) => resolve(chunk.toString('utf8')));
    });
    socketB.write(
      JSON.stringify({
        protocolVersion: '1.0',
        type: 'hello',
        targetId: 'ROGUE-NODE',
        sessionId: 'SES-ROGUE',
        sequenceNumber: 1,
        payload: { token: 'bad-token-attempt' },
      }) + '\n'
    );
    const socketBErr = await socketBErrPromise;
    expect(socketBErr).toContain('UNAUTHORIZED_TARGET');
    await new Promise((r) => setTimeout(r, 60));

    // Socket A must STILL receive and acknowledge commands after Socket B failed & closed
    const pauseRes = await request(baseUrl)
      .post('/api/recorder/pause')
      .set('x-control-token', env.CONTROL_API_TOKEN)
      .expect(200);
    expect(pauseRes.body.data.acknowledged).toBe(true);
    expect(pauseRes.body.data.recordingState).toBe('paused');

    // Second valid target connection C attempting to connect while A is open is rejected
    const socketC = net.createConnection({ host: '127.0.0.1', port: tcpPort });
    await new Promise((resolve) => socketC.once('connect', resolve));
    const socketCErrPromise = new Promise((resolve) => {
      socketC.once('data', (chunk) => resolve(chunk.toString('utf8')));
    });
    socketC.write(
      JSON.stringify({
        protocolVersion: '1.0',
        type: 'hello',
        targetId: 'QNX-800-SECOND',
        sessionId: 'SES-QNX-SECOND',
        sequenceNumber: 1,
        payload: { token: env.QNX_TARGET_TOKEN },
      }) + '\n'
    );
    const socketCErr = await socketCErrPromise;
    expect(socketCErr).toContain('TARGET_ALREADY_CONNECTED');
    await new Promise((r) => setTimeout(r, 60));

    // Socket A still remains the active target
    const resumeRes = await request(baseUrl)
      .post('/api/recorder/start')
      .set('x-control-token', env.CONTROL_API_TOKEN)
      .expect(200);
    expect(resumeRes.body.data.acknowledged).toBe(true);

    socket.end();
    await new Promise((r) => setTimeout(r, 100));

    const afterDisconnect = await request(baseUrl).get('/api/system/status').expect(200);
    expect(afterDisconnect.body.data.targetConnected).toBe(false);

    // Once Socket A disconnects, a new valid target Socket D can connect cleanly
    const socketD = net.createConnection({ host: '127.0.0.1', port: tcpPort });
    await new Promise((resolve) => socketD.once('connect', resolve));
    const socketDAckPromise = new Promise((resolve) => {
      socketD.once('data', (chunk) => resolve(chunk.toString('utf8')));
    });
    socketD.write(
      JSON.stringify({
        protocolVersion: '1.0',
        type: 'hello',
        targetId: 'QNX-800-RECONNECTED',
        sessionId: 'SES-QNX-RECONN',
        sequenceNumber: 1,
        payload: { token: env.QNX_TARGET_TOKEN },
      }) + '\n'
    );
    const socketDAck = await socketDAckPromise;
    expect(socketDAck).toContain('Handshake authenticated');
    socketD.end();
    await new Promise((r) => setTimeout(r, 100));
  });
});
