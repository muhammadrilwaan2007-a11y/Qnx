export class CircularBuffer {
  constructor(capacity = 4096) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error('CircularBuffer capacity must be a positive integer');
    }
    this.capacity = capacity;
    this.buffer = new Array(capacity);
    this.writeIndex = 0;
    this.count = 0;
    this.overwrittenCount = 0;
    this.totalInserted = 0;
  }

  push(item) {
    if (this.count === this.capacity) {
      this.overwrittenCount += 1;
    } else {
      this.count += 1;
    }
    this.buffer[this.writeIndex] = item;
    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    this.totalInserted += 1;
  }

  pushMany(items) {
    for (const item of items) {
      this.push(item);
    }
  }

  toArray() {
    if (this.count === 0) return [];
    const result = new Array(this.count);
    const start = this.count < this.capacity ? 0 : this.writeIndex;
    for (let i = 0; i < this.count; i += 1) {
      const idx = (start + i) % this.capacity;
      result[i] = this.buffer[idx];
    }
    return result;
  }

  snapshot() {
    return {
      events: this.toArray(),
      capacity: this.capacity,
      storedEvents: this.count,
      overwrittenEvents: this.overwrittenCount,
      nextWritePos: this.writeIndex,
      totalInserted: this.totalInserted,
    };
  }

  latest(n) {
    if (n <= 0) return [];
    const all = this.toArray();
    return all.slice(-n);
  }

  size() {
    return this.count;
  }

  fillPercentage() {
    return Math.round((this.count / this.capacity) * 100);
  }

  getStats() {
    return {
      capacity: this.capacity,
      storedEvents: this.count,
      overwrittenEvents: this.overwrittenCount,
      nextWritePos: this.writeIndex,
      totalInserted: this.totalInserted,
      fillPercentage: this.fillPercentage(),
    };
  }

  clear() {
    this.buffer = new Array(this.capacity);
    this.writeIndex = 0;
    this.count = 0;
    this.overwrittenCount = 0;
    this.totalInserted = 0;
  }
}
