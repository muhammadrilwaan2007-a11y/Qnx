import { beforeEach, describe, expect, it } from '@jest/globals';
import { NdjsonParser } from '../src/transport/ndjsonParser.js';
import { TargetProtocolHandler } from '../src/transport/targetProtocol.js';
import env from '../src/config/env.js';

describe('NDJSON Protocol Parser & Target Auth', () => {
  it('parses a valid NDJSON message', () => {
    const parser = new NdjsonParser(4096);
    const { messages, errors } = parser.push('{"type":"heartbeat","sequenceNumber":1}\n');
    expect(errors).toHaveLength(0);
    expect(messages).toHaveLength(1);
    expect(messages[0].type).toBe('heartbeat');
  });

  it('reassembles a partial TCP message split across chunks', () => {
    const parser = new NdjsonParser(4096);
    const part1 = parser.push('{"protocolVersion":"1.0","type":"hello",');
    expect(part1.messages).toHaveLength(0);
    expect(part1.errors).toHaveLength(0);

    const part2 = parser.push('"targetId":"QNX-1","sessionId":"S1","sequenceNumber":1}\n');
    expect(part2.errors).toHaveLength(0);
    expect(part2.messages).toHaveLength(1);
    expect(part2.messages[0].targetId).toBe('QNX-1');
  });

  it('splits multiple messages packed into one TCP chunk', () => {
    const parser = new NdjsonParser(4096);
    const { messages, errors } = parser.push('{"a":1}\n{"b":2}\n{"c":3}\n');
    expect(errors).toHaveLength(0);
    expect(messages).toHaveLength(3);
    expect(messages.map((m) => Object.keys(m)[0])).toEqual(['a', 'b', 'c']);
  });

  it('rejects malformed JSON without crashing', () => {
    const parser = new NdjsonParser(4096);
    const { messages, errors } = parser.push('{bad json}\n{"ok":true}\n');
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('MALFORMED_JSON');
    expect(messages).toHaveLength(1);
    expect(messages[0].ok).toBe(true);
  });

  it('rejects oversized messages', () => {
    const parser = new NdjsonParser(64);
    // Line > 64 bytes and <= 128 bytes -> returned in errors
    const oversizedLine = JSON.stringify({ data: 'x'.repeat(80) }) + '\n';
    const { errors } = parser.push(oversizedLine);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].code).toBe('OVERSIZED_MESSAGE');

    // Chunk > 2 * maxMessageBytes -> throws NdjsonParseError
    const hugeChunk = JSON.stringify({ data: 'x'.repeat(200) }) + '\n';
    expect(() => parser.push(hugeChunk)).toThrow(/exceeded maximum allowed size/);
  });

  describe('TargetProtocolHandler authentication', () => {
    let handler;
    let fakeSocket;
    let written;

    beforeEach(() => {
      handler = new TargetProtocolHandler();
      written = [];
      fakeSocket = {
        destroyed: false,
        write: (data) => written.push(data),
        end: () => {
          fakeSocket.destroyed = true;
        },
      };
      handler.attachSocket(fakeSocket);
    });

    it('rejects messages prior to authenticated hello', () => {
      const state = { authenticated: false };
      const res = handler.handleMessage(
        {
          protocolVersion: '1.0',
          type: 'heartbeat',
          targetId: 'QNX-1',
          sessionId: 'S1',
          sequenceNumber: 1,
          payload: {},
        },
        fakeSocket,
        state
      );
      expect(res.ok).toBe(false);
      expect(res.code).toBe('UNAUTHENTICATED');
    });

    it('rejects invalid authentication token on hello', () => {
      const state = { authenticated: false };
      const res = handler.handleMessage(
        {
          protocolVersion: '1.0',
          type: 'hello',
          targetId: 'QNX-1',
          sessionId: 'S1',
          sequenceNumber: 1,
          payload: { token: 'wrong-token' },
        },
        fakeSocket,
        state
      );
      expect(res.ok).toBe(false);
      expect(res.code).toBe('UNAUTHORIZED_TARGET');
      expect(state.authenticated).toBe(false);
    });

    it('accepts valid authentication token on hello', () => {
      const state = { authenticated: false };
      const res = handler.handleMessage(
        {
          protocolVersion: '1.0',
          type: 'hello',
          targetId: 'QNX-1',
          sessionId: 'S1',
          sequenceNumber: 1,
          payload: {
            token: env.QNX_TARGET_TOKEN,
            osVersion: 'QNX Neutrino 8.0.0',
            architecture: 'x86_64',
          },
        },
        fakeSocket,
        state
      );
      expect(res.ok).toBe(true);
      expect(state.authenticated).toBe(true);
      expect(handler.activeSocket).toBe(fakeSocket);
    });

    it('prevents unauthenticated or second valid socket from hijacking activeSocket', () => {
      const stateA = { authenticated: false, rejected: false };
      const resA = handler.handleMessage(
        {
          protocolVersion: '1.0',
          type: 'hello',
          targetId: 'QNX-A',
          sessionId: 'SA',
          sequenceNumber: 1,
          payload: { token: env.QNX_TARGET_TOKEN },
        },
        fakeSocket,
        stateA
      );
      expect(resA.ok).toBe(true);
      expect(handler.activeSocket).toBe(fakeSocket);

      const secondWrites = [];
      const socketB = {
        destroyed: false,
        write: (d) => secondWrites.push(d),
        end: () => {
          socketB.destroyed = true;
        },
      };
      handler.attachSocket(socketB);
      expect(handler.activeSocket).toBe(fakeSocket);
      expect(handler.authenticatedTargetId).toBe('QNX-A');

      const stateB = { authenticated: false, rejected: false };
      const resBad = handler.handleMessage(
        {
          protocolVersion: '1.0',
          type: 'hello',
          targetId: 'QNX-ROGUE',
          sessionId: 'SB',
          sequenceNumber: 1,
          payload: { token: 'invalid-secret' },
        },
        socketB,
        stateB
      );
      expect(resBad.ok).toBe(false);
      expect(resBad.code).toBe('UNAUTHORIZED_TARGET');
      expect(handler.activeSocket).toBe(fakeSocket);
      expect(handler.authenticatedTargetId).toBe('QNX-A');

      // Disconnecting socketB must not affect socketA
      handler.detachSocket(socketB);
      expect(handler.activeSocket).toBe(fakeSocket);

      // Concurrent valid second connection is also rejected cleanly while socketA is open
      const socketC = {
        destroyed: false,
        write: (d) => secondWrites.push(d),
        end: () => {
          socketC.destroyed = true;
        },
      };
      const stateC = { authenticated: false, rejected: false };
      const resDup = handler.handleMessage(
        {
          protocolVersion: '1.0',
          type: 'hello',
          targetId: 'QNX-C',
          sessionId: 'SC',
          sequenceNumber: 1,
          payload: { token: env.QNX_TARGET_TOKEN },
        },
        socketC,
        stateC
      );
      expect(resDup.ok).toBe(false);
      expect(resDup.code).toBe('TARGET_ALREADY_CONNECTED');
      expect(handler.activeSocket).toBe(fakeSocket);
      expect(handler.authenticatedTargetId).toBe('QNX-A');
    });
  });
});
