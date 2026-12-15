import net from 'node:net';
import env from '../config/env.js';
import logger from '../utils/logger.js';
import { NdjsonParser } from './ndjsonParser.js';
import { targetProtocol } from './targetProtocol.js';

class TcpIngestionServer {
  constructor() {
    this.server = null;
    this.sockets = new Set();
    this.listening = false;
  }

  start({ host = env.TCP_HOST, port = env.TCP_PORT } = {}) {
    if (this.server) return Promise.resolve(this.server.address());

    return new Promise((resolve, reject) => {
      const server = net.createServer((socket) => {
        this._handleConnection(socket);
      });

      server.on('error', (err) => {
        logger.error('TCP ingestion server error', { error: err.message });
        if (!this.listening) reject(err);
      });

      server.listen(port, host, () => {
        this.server = server;
        this.listening = true;
        const addr = server.address();
        logger.info('QNX TCP ingestion server listening', {
          host: addr?.address || host,
          port: addr?.port || port,
        });
        resolve(addr);
      });
    });
  }

  _handleConnection(socket) {
    this.sockets.add(socket);
    const parser = new NdjsonParser(env.MAX_MESSAGE_BYTES);
    const connectionState = {
      authenticated: false,
      rejected: false,
      targetId: null,
      sessionId: null,
      remoteAddress: socket.remoteAddress,
    };

    logger.info('Inbound TCP connection on QNX ingestion port', {
      remoteAddress: socket.remoteAddress,
      remotePort: socket.remotePort,
    });

    // Close idle unauthenticated sockets after handshake timeout
    const authTimer = setTimeout(() => {
      if (!connectionState.authenticated && !socket.destroyed) {
        logger.warn('Closing unauthenticated QNX TCP socket after handshake timeout', {
          remoteAddress: socket.remoteAddress,
        });
        targetProtocol._sendError(socket, 'AUTH_TIMEOUT', 'Target handshake timeout');
        socket.end();
      }
    }, Math.max(2000, env.HEARTBEAT_TIMEOUT_MS));
    if (typeof authTimer.unref === 'function') authTimer.unref();

    socket.on('data', (chunk) => {
      try {
        const { messages, errors } = parser.push(chunk);
        for (const err of errors) {
          logger.warn('NDJSON frame error', { code: err.code, message: err.message });
          targetProtocol._sendError(socket, err.code, err.message);
        }
        for (const msg of messages) {
          targetProtocol.handleMessage(msg, socket, connectionState);
          if (connectionState.authenticated) {
            clearTimeout(authTimer);
          }
        }
      } catch (err) {
        logger.error('Fatal NDJSON parser error, closing socket', {
          code: err.code,
          message: err.message,
        });
        targetProtocol._sendError(socket, err.code || 'PARSE_ERROR', err.message);
        socket.destroy();
      }
    });

    socket.on('close', () => {
      clearTimeout(authTimer);
      this.sockets.delete(socket);
      targetProtocol.detachSocket(socket);
      logger.info('TCP target socket closed', { remoteAddress: socket.remoteAddress });
    });

    socket.on('error', (err) => {
      logger.warn('TCP target socket error', { error: err.message });
    });
  }

  isListening() {
    return Boolean(this.server && this.listening);
  }

  getStatus() {
    const addr = this.server?.address();
    return {
      enabled: env.TCP_ENABLED,
      listening: this.isListening(),
      host: addr && typeof addr === 'object' ? addr.address : env.TCP_HOST,
      port: addr && typeof addr === 'object' ? addr.port : env.TCP_PORT,
      activeConnections: this.sockets.size,
    };
  }

  close() {
    return new Promise((resolve) => {
      for (const sock of this.sockets) {
        sock.destroy();
      }
      this.sockets.clear();
      if (!this.server) {
        this.listening = false;
        resolve();
        return;
      }
      this.server.close(() => {
        this.server = null;
        this.listening = false;
        resolve();
      });
    });
  }
}

export const tcpServer = new TcpIngestionServer();
