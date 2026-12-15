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
    });
  });
});
