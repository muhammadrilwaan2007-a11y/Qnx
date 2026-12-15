import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { io as createClient } from 'socket.io-client';
import request from 'supertest';
import { startServer } from '../src/server.js';
import { targetService } from '../src/services/targetService.js';

describe('Socket.IO Real-Time Communication', () => {
  let runtime;
  let baseUrl;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    targetService.setMode('demo');
    runtime = await startServer({
      httpPort: 0,
      httpHost: '127.0.0.1',
      tcpPort: 0,
      tcpHost: '127.0.0.1',
      dbPath: ':memory:',
      enableSimLoop: false,
    });
    const addr = runtime.httpServer.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (runtime) {
      await runtime.stop();
    }
  });

  it('delivers initial state snapshot on connection and broadcasts telemetry + incident notifications', async () => {
    const client = createClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
    });

    const received = {
      status: null,
      telemetry: [],
      incidents: [],
    };

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
      client.on('system:status', (payload) => {
        received.status = payload;
        if (received.telemetry.length > 0) {
          clearTimeout(timeout);
          resolve();
        }
      });
      client.on('telemetry:update', (payload) => {
        received.telemetry.push(payload);
        if (received.status) {
          clearTimeout(timeout);
          resolve();
        }
      });
      client.on('incident:detected', (inc) => {
        received.incidents.push(inc);
      });
      client.on('connect_error', reject);
    });

    expect(received.status.mode).toBe('demo');
    expect(received.telemetry.length).toBeGreaterThanOrEqual(1);

    // Trigger fault injection over REST and verify Socket.IO incident:detected event
    const incidentPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Did not receive incident:detected')), 4000);
      client.once('incident:detected', (inc) => {
        clearTimeout(timer);
        resolve(inc);
      });
    });

    await request(baseUrl)
      .post('/api/faults/inject')
      .send({
        authorizedApp: 'socket-test',
        confirmed: true,
        config: {
          category: 'ipc_timeout',
          ipcTimeout: {
            senderTaskId: 'T-CTRL',
            receiverTaskId: 'T-IPC',
            expectedResponseUs: 150,
            simulatedDelayUs: 700,
            timeoutThresholdUs: 500,
          },
        },
      })
      .expect(200);

    const detected = await incidentPromise;
    expect(detected.faultType).toBe('ipc_timeout');
    expect(detected.overrunUs).toBeGreaterThan(0);

    client.disconnect();
    await new Promise((r) => setTimeout(r, 100));
  });
});
