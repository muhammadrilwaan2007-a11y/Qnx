const REDACTED_KEYS = new Set([
  'QNX_TARGET_TOKEN',
  'CONTROL_API_TOKEN',
  'GEMINI_API_KEY',
  'token',
  'authToken',
  'authorization',
  'x-control-token',
  'password',
  'secret',
  'apiKey',
]);

function sanitize(value) {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(sanitize);

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (REDACTED_KEYS.has(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = sanitize(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

class Logger {
  constructor(context = 'timevault-rt') {
    this.context = context;
  }

  child(subContext) {
    return new Logger(`${this.context}:${subContext}`);
  }

  write(level, message, meta = undefined) {
    if (process.env.NODE_ENV === 'test' && level === 'debug') return;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      context: this.context,
      message,
      ...(meta !== undefined ? { meta: sanitize(meta) } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') {
      process.stderr.write(`${line}\n`);
    } else if (process.env.NODE_ENV !== 'test' || level === 'warn') {
      process.stdout.write(`${line}\n`);
    }
  }

  debug(msg, meta) {
    this.write('debug', msg, meta);
  }
  info(msg, meta) {
    this.write('info', msg, meta);
  }
  warn(msg, meta) {
    this.write('warn', msg, meta);
  }
  error(msg, meta) {
    this.write('error', msg, meta);
  }
}

export const logger = new Logger();
export default logger;
