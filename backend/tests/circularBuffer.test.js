import { describe, expect, it } from '@jest/globals';
import { CircularBuffer } from '../src/engine/circularBuffer.js';

describe('CircularBuffer', () => {
  it('handles an empty buffer cleanly', () => {
    const buf = new CircularBuffer(4);
    expect(buf.size()).toBe(0);
    expect(buf.toArray()).toEqual([]);
    expect(buf.fillPercentage()).toBe(0);
    const snap = buf.snapshot();
    expect(snap.storedEvents).toBe(0);
    expect(snap.overwrittenEvents).toBe(0);
    expect(snap.nextWritePos).toBe(0);
  });

  it('inserts items up to capacity without overwriting', () => {
    const buf = new CircularBuffer(3);
    buf.pushMany(['a', 'b', 'c']);
    expect(buf.size()).toBe(3);
    expect(buf.toArray()).toEqual(['a', 'b', 'c']);
    expect(buf.fillPercentage()).toBe(100);
    expect(buf.snapshot().overwrittenEvents).toBe(0);
  });

  it('wraps around cleanly and preserves chronological snapshot order', () => {
    const buf = new CircularBuffer(4);
    buf.pushMany([10, 20, 30, 40, 50, 60]);
    expect(buf.size()).toBe(4);
    expect(buf.toArray()).toEqual([30, 40, 50, 60]);
    const snap = buf.snapshot();
    expect(snap.overwrittenEvents).toBe(2);
    expect(snap.nextWritePos).toBe(2);
    expect(snap.totalInserted).toBe(6);
  });

  it('clears state and counters', () => {
    const buf = new CircularBuffer(2);
    buf.pushMany([1, 2, 3]);
    buf.clear();
    expect(buf.size()).toBe(0);
    expect(buf.toArray()).toEqual([]);
    expect(buf.snapshot().overwrittenEvents).toBe(0);
  });
});
