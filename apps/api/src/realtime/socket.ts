import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import type { FastifyBaseLogger } from 'fastify';
import {
  SOCKET_EVENTS,
  type RoomJoinAck,
  type RoomJoinPayload,
} from '@dukaanmitra/shared';
import { SESSION_COOKIE_NAME, verifySessionToken, type SessionPayload } from '../lib/session.js';

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

export class SocketService {
  private readonly io: SocketIOServer;

  constructor(
    httpServer: HttpServer,
    corsOrigins: string[],
    logger: FastifyBaseLogger,
    sessionSecret: string,
  ) {
    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin: corsOrigins,
        credentials: true,
      },
      path: '/socket.io',
      connectionStateRecovery: {
        maxDisconnectionDuration: 2 * 60 * 1000,
        skipMiddlewares: false,
      },
    });

    // Authenticate every socket handshake via HTTP-only session cookie
    this.io.use((socket, next) => {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      if (!token) {
        return next(new Error('Authentication required'));
      }
      const session = verifySessionToken(token, sessionSecret);
      if (!session) {
        return next(new Error('Invalid or expired session'));
      }
      socket.data.session = session;
      return next();
    });

    this.io.on('connection', (socket) => {
      const session = socket.data.session as SessionPayload;
      // Always join the server-verified store room — never trust a client-supplied storeId
      void socket.join(`store:${session.storeId}`);
      logger.debug({ socketId: socket.id, storeId: session.storeId }, 'Socket.IO authenticated');

      socket.on(
        SOCKET_EVENTS.ROOM_JOIN,
        (payload: RoomJoinPayload, ack?: (res: RoomJoinAck) => void) => {
          void socket.join(`store:${session.storeId}`);
          if (payload?.conversationId) {
            void socket.join(`conversation:${payload.conversationId}`);
          }
          if (payload?.supplierId) {
            void socket.join(`supplier:${payload.supplierId}`);
          }
          const response: RoomJoinAck = {
            ok: true,
            storeId: session.storeId,
            conversationId: payload?.conversationId ?? null,
            supplierId: payload?.supplierId ?? null,
          };
          socket.emit(SOCKET_EVENTS.ROOM_JOINED, response);
          if (typeof ack === 'function') {
            ack(response);
          }
        },
      );

      socket.on('disconnect', (reason) => {
        logger.debug({ socketId: socket.id, reason }, 'Socket.IO client disconnected');
      });
    });
  }

  emitToStore<T extends Record<string, unknown>>(
    storeId: string,
    event: string,
    payload: T,
    correlationId?: string,
  ): void {
    this.io.to(`store:${storeId}`).emit(event, {
      eventId: randomUUID(),
      correlationId,
      timestamp: new Date().toISOString(),
      ...payload,
    });
  }

  emitToConversation<T extends Record<string, unknown>>(
    conversationId: string,
    event: string,
    payload: T,
    correlationId?: string,
  ): void {
    this.io.to(`conversation:${conversationId}`).emit(event, {
      eventId: randomUUID(),
      correlationId,
      timestamp: new Date().toISOString(),
      ...payload,
    });
  }

  emitToSupplier<T extends Record<string, unknown>>(
    supplierId: string,
    event: string,
    payload: T,
    correlationId?: string,
  ): void {
    this.io.to(`supplier:${supplierId}`).emit(event, {
      eventId: randomUUID(),
      correlationId,
      timestamp: new Date().toISOString(),
      ...payload,
    });
  }

  getConnectedCount(): number {
    return this.io.engine.clientsCount;
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.io.close(() => resolve());
    });
  }
}
