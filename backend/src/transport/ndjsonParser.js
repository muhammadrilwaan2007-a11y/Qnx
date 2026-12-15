export class NdjsonParseError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class NdjsonParser {
  constructor(maxMessageBytes = 2097152) {
    this.maxMessageBytes = maxMessageBytes;
    this.buffer = '';
  }

  push(chunk) {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    if (Buffer.byteLength(this.buffer, 'utf8') + Buffer.byteLength(text, 'utf8') > this.maxMessageBytes * 2) {
      this.buffer = '';
      throw new NdjsonParseError(
        'OVERSIZED_MESSAGE',
        `Incoming NDJSON buffer exceeded maximum allowed size (${this.maxMessageBytes} bytes).`
      );
    }

    this.buffer += text;
    const messages = [];
    const errors = [];

    let newlineIdx = this.buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const rawLine = this.buffer.slice(0, newlineIdx).trim();
      this.buffer = this.buffer.slice(newlineIdx + 1);

      if (rawLine.length > 0) {
        if (Buffer.byteLength(rawLine, 'utf8') > this.maxMessageBytes) {
          errors.push(
            new NdjsonParseError(
              'OVERSIZED_MESSAGE',
              `NDJSON line exceeded maxMessageBytes (${this.maxMessageBytes}).`
            )
          );
        } else {
          try {
            const parsed = JSON.parse(rawLine);
            messages.push(parsed);
          } catch (err) {
            errors.push(
              new NdjsonParseError('MALFORMED_JSON', `Invalid JSON frame: ${err.message}`)
            );
          }
        }
      }

      newlineIdx = this.buffer.indexOf('\n');
    }

    if (Buffer.byteLength(this.buffer, 'utf8') > this.maxMessageBytes) {
      this.buffer = '';
      errors.push(
        new NdjsonParseError(
          'OVERSIZED_MESSAGE',
          `Unterminated NDJSON message exceeded maxMessageBytes (${this.maxMessageBytes}).`
        )
      );
    }

    return { messages, errors };
  }

  reset() {
    this.buffer = '';
  }
}
