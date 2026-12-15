export class CircularBuffer<T> {
  private buffer: Array<T | undefined>;
  private head = 0;
  private count = 0;
  public readonly capacity: number;

  constructor(capacity: number) {
    if (capacity <= 0 || !Number.isInteger(capacity)) {
      throw new Error('CircularBuffer capacity must be a positive integer');
    }
    this.capacity = capacity;
    this.buffer = new Array<T | undefined>(capacity);
  }

  push(item: T): void {
    this.buffer[this.head] = item;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count += 1;
    }
  }

  pushMany(items: T[]): void {
    for (const item of items) {
      this.push(item);
    }
  }

  toArray(): T[] {
    if (this.count === 0) return [];
    const result: T[] = [];
    const start = this.count < this.capacity ? 0 : this.head;
    for (let i = 0; i < this.count; i++) {
      const idx = (start + i) % this.capacity;
      const val = this.buffer[idx];
      if (val !== undefined) {
        result.push(val);
      }
    }
    return result;
  }

  latest(n: number): T[] {
    const all = this.toArray();
    if (n <= 0) return [];
    return all.slice(-n);
  }

  size(): number {
    return this.count;
  }

  fillPercentage(): number {
    return Math.round((this.count / this.capacity) * 100);
  }

  clear(): void {
    this.buffer = new Array<T | undefined>(this.capacity);
    this.head = 0;
    this.count = 0;
  }
}
