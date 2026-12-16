import { afterEach, expect } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { Action, PlayerView, Seat } from '@truco/engine';
import type { ChatMessage, GameUpdate, RoomStateMessage, SignalMessage } from '@truco/protocol';
import { createGameServer } from '../src/net/createServer';
import { failureCode, TOO_MANY_MESSAGES } from '../src/messages';
import { sequenceShuffler } from './helpers';

/**
 * Socket.io test harness for the integration tests. Importing it registers an `afterEach` that closes every client
 * and server it made.
 */

export type AckResult = { ok: boolean; reason?: string; code?: string; token?: string; seat?: Seat };

export interface Client {
  socket: Socket;
  updates: GameUpdate[];
  states: RoomStateMessage[];
  chats: ChatMessage[];
  histories: ChatMessage[][];
  signals: SignalMessage[];
  /** Every message received, serialized, to look for leaked tokens. */
  raw: string[];
  disconnected: boolean;
  emit(event: string, ...args: unknown[]): Promise<AckResult>;
}

const ACK_TIMEOUT_MS = 3000;
/** Wait after a rate-limited action before retrying: just past the one-second message window. */
const RATE_LIMIT_RETRY_MS = 1100;
/** Matches with bots on a zero delay finish in well under this. */
export const MATCH_TIMEOUT_MS = 30_000;
export const FULL_MATCH_TEST_TIMEOUT_MS = 60_000;

/** The ack of a successful handler with no payload, and of a failure with its stable code. */
export const ok = { ok: true };
export const fail = (reason: string) => ({ ok: false, reason, code: failureCode(reason) });

const servers: Array<{ close(): Promise<void> }> = [];
const clients: Client[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.socket.disconnect();
  for (const s of servers.splice(0)) await s.close();
});

/** Real time plus an offset the test can move forward, so rate windows pass without waiting. */
export function testClock() {
  let offset = 0;
  return { now: () => Date.now() + offset, advance: (ms: number) => (offset += ms) };
}

export function startServer(extra: Partial<Parameters<typeof createGameServer>[0]> = {}) {
  const server = createGameServer({
    port: 0,
    corsOrigin: '*',
    botDelayMs: 0,
    nextHandDelayMs: 0,
    partnerWaitMs: 0,
    shuffler: sequenceShuffler(11),
    // Bot partner signals off unless a test turns them on, so they never mix with a human's signals.
    botSignalSpacingMs: 0,
    ...extra,
  });
  servers.push(server);
  return server;
}

export async function connect(port: number, headers?: Record<string, string>): Promise<Client> {
  const socket = ioClient(`http://localhost:${port}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: headers,
  });
  const c: Client = {
    socket,
    updates: [],
    states: [],
    chats: [],
    histories: [],
    signals: [],
    raw: [],
    disconnected: false,
    emit: (event, ...args) => socket.timeout(ACK_TIMEOUT_MS).emitWithAck(event, ...args) as Promise<AckResult>,
  };
  const record = <T>(event: string, into: T[]) =>
    socket.on(event, (m: T) => {
      into.push(m);
      c.raw.push(JSON.stringify(m));
    });
  record('update', c.updates);
  record('roomState', c.states);
  record('chat', c.chats);
  record('chatHistory', c.histories);
  record('signal', c.signals);
  socket.on('disconnect', () => {
    c.disconnected = true;
  });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });
  return c;
}

export async function waitFor(pred: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > ms) throw new Error('waitFor: condition never reached');
    await new Promise((r) => setTimeout(r, 5));
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const lastState = (c: Client) => c.states[c.states.length - 1];
export const lastView = (c: Client) => c.updates[c.updates.length - 1]?.view;

/** Room with a creator ('Ana') plus `others` more humans ('P1', 'P2', ...). */
export async function roomWith(port: number, others: number) {
  const creator = await connect(port);
  const created = await creator.emit('createRoom', { name: 'Ana' });
  expect(created.ok).toBe(true);
  const code = created.code!;
  const acks: AckResult[] = [created];
  const all = [creator];
  for (let i = 0; i < others; i++) {
    const c = await connect(port);
    const a = await c.emit('joinRoom', { code, name: `P${i + 1}` });
    acks.push(a);
    all.push(c);
  }
  return { code, clients: all, acks };
}

/** Plays legal actions from `view.legal` (never `nextHand`, `requestBet` or `fold`). */
export function autoPlay(c: Client): void {
  const pick = (v: PlayerView): Action | undefined =>
    v.legal.find((a) => a.type === 'play' || a.type === 'playBlind') ??
    v.legal.find((a) => a.type === 'respondBet' && a.response === 'accept') ??
    v.legal.find((a) => a.type === 'decideEleven' && a.play);
  const act = (v: PlayerView) => {
    const a = pick(v);
    if (!a) return;
    c.emit('action', { action: a })
      .then((r) => {
        if (!r.ok && r.reason === TOO_MANY_MESSAGES) setTimeout(() => act(lastView(c)!), RATE_LIMIT_RETRY_MS);
      })
      .catch(() => undefined);
  };
  c.socket.on('update', (u: GameUpdate) => act(u.view));
}
