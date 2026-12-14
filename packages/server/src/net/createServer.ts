import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import type { Shuffler } from '@truco/engine';
import type { ClientToServerEvents, ServerToClientEvents } from '@truco/protocol';
import { cryptoShuffler } from '../game/cryptoShuffler';
import { realScheduler, type Scheduler } from '../game/scheduler';
import type { BotPolicy, MatchTiming } from '../game/MatchRunner';
import { GameServer } from './gameServer';

export interface GameServerConfig extends Partial<MatchTiming> {
  port: number;
  corsOrigin: string | string[];
  scheduler?: Scheduler;
  roomTtlMs?: number;
  shuffler?: Shuffler;
  /** See RoomRegistryDeps.maxRooms. */
  maxRooms?: number;
  /** Trusted reverse proxies in front of the server (default 0: the TCP peer address); see `clientIpFrom`. */
  trustProxyHops?: number;
  /** See GameServerOptions.logClientIp. */
  logClientIp?: boolean;
  /** Clock for rate limits and room idleness (tests). */
  now?: () => number;
  /** Bot policy override (tests). */
  chooseBotAction?: BotPolicy;
}

export const DEFAULT_BOT_DELAY_MS = 700;
export const DEFAULT_PARTNER_WAIT_MS = 10_000;
export const DEFAULT_NEXT_HAND_DELAY_MS = 1800;
export const DEFAULT_TURN_TIMEOUT_MS = 30_000;
export const DEFAULT_BOT_SIGNAL_SPACING_MS = 1200;
export const DEFAULT_ROOM_TTL_MS = 5 * 60 * 1000;
/** Largest socket.io message accepted; bigger ones close that connection only. */
export const MAX_MESSAGE_BYTES = 10 * 1024;

/**
 * Whether a handshake from `origin` may connect. CORS headers only bind browsers on HTTP polling; a WebSocket
 * upgrade carries `Origin` but is not checked by CORS, so it is checked here. No `Origin` (not a browser) passes.
 */
export function originAllowed(origin: string | undefined, allowed: string | string[]): boolean {
  if (origin === undefined || origin === '') return true;
  const list = Array.isArray(allowed) ? allowed : [allowed];
  return list.includes('*') || list.includes(origin);
}

/** HTTP server with `GET /healthz` and the game's socket.io endpoint. Port `0` picks a free port. */
export function createGameServer(opts: GameServerConfig): { port: number; close(): Promise<void> } {
  const http = createHttpServer((req, res) => {
    if (req.method === 'GET' && req.url?.split('?')[0] === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
      return;
    }
    // socket.io answers its own path before this handler runs.
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, {
    cors: { origin: opts.corsOrigin },
    allowRequest: (req, callback) => callback(null, originAllowed(req.headers.origin, opts.corsOrigin)),
    maxHttpBufferSize: MAX_MESSAGE_BYTES,
  });
  const game = new GameServer(io, {
    scheduler: opts.scheduler ?? realScheduler,
    shuffler: opts.shuffler ?? cryptoShuffler(),
    botDelayMs: opts.botDelayMs ?? DEFAULT_BOT_DELAY_MS,
    partnerWaitMs: opts.partnerWaitMs ?? DEFAULT_PARTNER_WAIT_MS,
    nextHandDelayMs: opts.nextHandDelayMs ?? DEFAULT_NEXT_HAND_DELAY_MS,
    turnTimeoutMs: opts.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS,
    botSignalSpacingMs: opts.botSignalSpacingMs ?? DEFAULT_BOT_SIGNAL_SPACING_MS,
    roomTtlMs: opts.roomTtlMs ?? DEFAULT_ROOM_TTL_MS,
    maxRooms: opts.maxRooms,
    trustProxyHops: opts.trustProxyHops ?? 0,
    logClientIp: opts.logClientIp,
    now: opts.now,
    chooseBotAction: opts.chooseBotAction,
  });
  // No host argument: the bind is synchronous, so the chosen port is known right away.
  http.listen(opts.port);
  const address = http.address() as AddressInfo | null;
  if (!address || typeof address !== 'object') throw new Error('createGameServer: could not read the bound port');
  return {
    port: address.port,
    close: () =>
      new Promise<void>((resolve) => {
        game.close();
        io.close(() => resolve());
      }),
  };
}
