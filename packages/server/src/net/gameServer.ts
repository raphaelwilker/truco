import { randomBytes, randomInt } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { mulberry32, partnerOf, SUIT_ORDER, type Seat, type Shuffler, type Suit } from '@truco/engine';
import type { Ack, ClientToServerEvents, GameUpdate, ServerToClientEvents } from '@truco/protocol';
import type { Room } from '../rooms/Room';
import { ChatLog, cleanChatText, toChatMessage } from '../rooms/ChatLog';
import { RoomRegistry } from '../rooms/RoomRegistry';
import { generateRoomCode } from '../rooms/roomCode';
import { MatchRunner, type BotPolicy, type MatchTiming } from '../game/MatchRunner';
import { describeError, type Scheduler } from '../game/scheduler';
import {
  ALREADY_IN_ROOM,
  CHAT_TOO_FAST,
  FIELD_CODE,
  FIELD_NAME,
  FIELD_SESSION,
  INTERNAL_ERROR,
  INVALID_SESSION,
  INVALID_SIGNAL,
  INVALID_TEXT,
  MATCH_NOT_RUNNING,
  NO_HAND_IN_PROGRESS,
  NOT_IN_ROOM,
  ROOM_GONE,
  ROOM_NOT_FOUND,
  SIGNAL_TOO_FAST,
  TOO_MANY_ATTEMPTS,
  TOO_MANY_MESSAGES,
  failureCode,
} from '../messages';
import { ConnectionLimiter } from './connectionLimiter';
import {
  BadInput,
  MAX_CHAT_INPUT,
  MAX_CODE_INPUT,
  MAX_NAME_INPUT,
  MAX_TOKEN_INPUT,
  requireObject,
  requireString,
} from './input';
import { SlidingWindowCounter } from './rateLimit';

export { MAX_CONNECTIONS_PER_IP } from './connectionLimiter';

export interface GameServerOptions extends MatchTiming {
  scheduler: Scheduler;
  shuffler: Shuffler;
  roomTtlMs: number;
  /** See RoomRegistryDeps.maxRooms. */
  maxRooms?: number;
  /** Trusted reverse proxies in front of the server (see `clientIpFrom`); 0 = the TCP peer address. */
  trustProxyHops?: number;
  /** Log each connection's chosen address and raw `x-forwarded-for` (to confirm TRUST_PROXY_HOPS after a deploy). */
  logClientIp?: boolean;
  /** Clock for rate limits and room idleness; injectable so tests don't wait. */
  now?: () => number;
  /** Bot policy override (tests). */
  chooseBotAction?: BotPolicy;
}

type IoServer = Server<ClientToServerEvents, ServerToClientEvents>;
type IoSocket = Socket<ClientToServerEvents, ServerToClientEvents>;
type HandlerResult = Ack<Record<string, unknown>>;
type AckCallback = (a: HandlerResult) => void;

interface Binding {
  code: string;
  token: string;
}

interface RoomEntry {
  room: Room;
  runner: MatchRunner | null;
  /** token -> the one socket currently holding that seat. */
  sockets: Map<string, IoSocket>;
  /** The room's recent chat; lives (and dies) with the room, so a rematch keeps it. */
  chat: ChatLog;
}

/** Every client event counts against this per-socket budget. */
export const MESSAGES_PER_SECOND = 40;
const MESSAGE_WINDOW_MS = 1000;
export const MAX_FAILED_ATTEMPTS_PER_MINUTE = 30;
/** Chat messages per person (seat token, so reconnecting does not reset it) per window. */
const CHAT_PER_WINDOW = 1;
const CHAT_WINDOW_MS = 1000;
/** Partner signals per person (seat token) per window. */
const SIGNALS_PER_WINDOW = 1;
const SIGNAL_WINDOW_MS = 2000;
const ATTEMPT_WINDOW_MS = 60_000;
/** Events whose failures count toward the per-IP guessing limit (room codes and tokens). */
const GUARDED_EVENTS = new Set(['joinRoom', 'rejoin']);
const MIN_SWEEP_INTERVAL_MS = 10;
const MAX_SWEEP_INTERVAL_MS = 30_000;
/** Session tokens: 128 random bits, hex encoded. */
const TOKEN_BYTES = 16;
/** Bot randomness is not security sensitive; any 31-bit seed will do. */
const BOT_SEED_RANGE = 2 ** 31;

/** Runs `fn` after the current handler (so its ack goes out first), never letting it throw out of the loop. */
function defer(label: string, fn: () => void): void {
  setImmediate(() => {
    try {
      fn();
    } catch (e) {
      console.error(`GameServer: ${label} failed:`, describeError(e));
    }
  });
}

const socketKey = (socket: { id: string }): string => `socket:${socket.id}`;

/**
 * Records one event for both the seat token and the connection, only if both are under `limit`. The token survives a
 * reconnect; the connection survives leaving and joining a lobby again (which hands out a new token).
 */
function tryRecordForBoth(counter: SlidingWindowCounter, socket: { id: string }, token: string, limit: number): boolean {
  const keys = [`token:${token}`, socketKey(socket)];
  if (keys.some((key) => counter.count(key) >= limit)) return false;
  for (const key of keys) counter.record(key);
  return true;
}

const isSuit = (v: unknown): v is Suit => typeof v === 'string' && (SUIT_ORDER as readonly string[]).includes(v);

/** socket.io passes the ack callback last; the payload, when present, comes first. */
function splitPayloadAndAck(args: unknown[]): { payload: unknown; ack: AckCallback | null } {
  const last = args[args.length - 1];
  const first = args[0];
  return {
    payload: typeof first === 'function' ? undefined : first,
    ack: typeof last === 'function' ? (last as AckCallback) : null,
  };
}

/**
 * Socket.io handlers: maps each socket to `{code, token}` (in memory only), keeps `roomState` in sync and runs one
 * `MatchRunner` per room. Tokens leave the server only in the ack of `createRoom`/`joinRoom`, to their owner.
 */
export class GameServer {
  private readonly registry: RoomRegistry;
  private readonly entries = new Map<string, RoomEntry>();
  private readonly bindings = new Map<string, Binding>(); // socket.id -> binding
  private readonly connections: ConnectionLimiter;
  private readonly messages: SlidingWindowCounter; // per socket.id
  private readonly failedAttempts: SlidingWindowCounter; // per client address
  private readonly chatSent: SlidingWindowCounter; // per seat token
  private readonly signalsSent: SlidingWindowCounter; // per seat token
  private readonly now: () => number;
  private cancelSweep: (() => void) | null = null;
  private closed = false;

  constructor(private readonly io: IoServer, private readonly opts: GameServerOptions) {
    const now = opts.now ?? Date.now;
    this.now = now;
    this.registry = new RoomRegistry({
      randomCode: () => generateRoomCode(),
      now,
      ttlMs: opts.roomTtlMs,
      maxRooms: opts.maxRooms,
    });
    this.connections = new ConnectionLimiter({ trustProxyHops: opts.trustProxyHops ?? 0, logClientIp: opts.logClientIp });
    this.messages = new SlidingWindowCounter(MESSAGE_WINDOW_MS, now);
    this.failedAttempts = new SlidingWindowCounter(ATTEMPT_WINDOW_MS, now);
    this.chatSent = new SlidingWindowCounter(CHAT_WINDOW_MS, now);
    this.signalsSent = new SlidingWindowCounter(SIGNAL_WINDOW_MS, now);
    io.use((socket, next) => this.connections.admit(socket, next));
    io.on('connection', (socket) => this.onConnection(socket));
    this.armSweep();
  }

  /** Stops the sweep and every match. */
  close(): void {
    this.closed = true;
    this.cancelSweep?.();
    this.cancelSweep = null;
    for (const entry of this.entries.values()) entry.runner?.stop();
    this.entries.clear();
  }

  private armSweep(): void {
    if (this.closed) return;
    const every = Math.max(MIN_SWEEP_INTERVAL_MS, Math.min(this.opts.roomTtlMs, MAX_SWEEP_INTERVAL_MS));
    this.cancelSweep = this.opts.scheduler.setTimeout(() => {
      this.sweep();
      this.armSweep();
    }, every);
  }

  private sweep(): void {
    try {
      for (const code of this.registry.sweep()) this.dropRoom(code);
      this.failedAttempts.prune();
      this.chatSent.prune();
      this.signalsSent.prune();
    } catch (e) {
      console.error('GameServer: sweep failed:', describeError(e));
    }
  }

  /** Forgets a room: stops its match and unbinds whoever is still mapped to it. */
  private dropRoom(code: string): void {
    const entry = this.entries.get(code);
    entry?.runner?.stop();
    for (const socket of [...(entry?.sockets.values() ?? [])]) this.unbind(socket);
    this.entries.delete(code);
    this.registry.delete(code);
  }

  private onConnection(socket: IoSocket): void {
    const on = (event: string, fn: (p: unknown) => HandlerResult) => {
      (socket as unknown as Socket).on(event, (...args: unknown[]) => {
        const { payload, ack } = splitPayloadAndAck(args);
        const result = this.handle(socket, event, () => fn(payload));
        if (!ack) return;
        try {
          ack(result.ok ? result : { ok: false, reason: result.reason, code: failureCode(result.reason) });
        } catch (e) {
          console.error(`GameServer: ack of ${event} failed:`, describeError(e));
        }
      });
    };

    on('createRoom', (p) => this.createRoom(socket, requireObject(p)));
    on('joinRoom', (p) => this.joinRoom(socket, requireObject(p)));
    on('rejoin', (p) => this.rejoin(socket, requireObject(p)));
    on('leaveRoom', () => this.leaveRoom(socket));
    on('startMatch', () => this.startMatch(socket));
    on('rematch', () => this.rematch(socket));
    on('action', (p) => this.action(socket, p));
    on('chat', (p) => this.chat(socket, requireObject(p)));
    on('signal', (p) => this.signal(socket, requireObject(p)));
    socket.on('disconnect', () => {
      try {
        this.detach(socket);
        this.messages.delete(socket.id);
        this.chatSent.delete(socketKey(socket));
        this.signalsSent.delete(socketKey(socket));
      } catch (e) {
        console.error('GameServer: disconnect failed:', describeError(e));
      }
    });
  }

  /** Applies the per-socket and per-address limits, then runs the handler; never throws. */
  private handle(socket: IoSocket, event: string, run: () => HandlerResult): HandlerResult {
    try {
      if (!this.messages.tryRecord(socket.id, MESSAGES_PER_SECOND)) return { ok: false, reason: TOO_MANY_MESSAGES };
      if (!GUARDED_EVENTS.has(event)) return this.runHandler(event, run);
      const ip = this.connections.ipOf(socket.id);
      if (this.isAttemptLimited(ip)) return { ok: false, reason: TOO_MANY_ATTEMPTS };
      const result = this.runHandler(event, run);
      if (!result.ok) this.failedAttempts.record(ip);
      return result;
    } catch (e) {
      console.error(`GameServer: ${event} failed:`, describeError(e));
      return { ok: false, reason: INTERNAL_ERROR };
    }
  }

  /** Runs a handler, turning BadInput into its reason and any other exception into INTERNAL_ERROR. */
  private runHandler(event: string, run: () => HandlerResult): HandlerResult {
    try {
      return run();
    } catch (e) {
      if (e instanceof BadInput) return { ok: false, reason: e.message };
      console.error(`GameServer: ${event} failed:`, describeError(e));
      return { ok: false, reason: INTERNAL_ERROR };
    }
  }

  private isAttemptLimited(ip: string): boolean {
    return this.failedAttempts.count(ip) >= MAX_FAILED_ATTEMPTS_PER_MINUTE;
  }

  private newToken(): string {
    return randomBytes(TOKEN_BYTES).toString('hex');
  }

  private requireFree(socket: IoSocket): void {
    if (this.bindings.has(socket.id)) throw new BadInput(ALREADY_IN_ROOM);
  }

  private createRoom(socket: IoSocket, p: Record<string, unknown>): HandlerResult {
    const name = requireString(p, 'name', MAX_NAME_INPUT, FIELD_NAME);
    this.requireFree(socket);
    const created = this.registry.create();
    if (!created.ok) return created;
    const { room } = created;
    const entry: RoomEntry = { room, runner: null, sockets: new Map(), chat: new ChatLog() };
    this.entries.set(room.code, entry);
    const joined = room.join(name, () => this.newToken());
    if (!joined.ok) {
      this.dropRoom(room.code);
      return joined;
    }
    this.bind(socket, entry, joined.token);
    this.broadcastRoom(entry);
    this.sendChatHistory(entry, joined.token, socket);
    return { ok: true, code: room.code, token: joined.token, seat: joined.seat };
  }

  private joinRoom(socket: IoSocket, p: Record<string, unknown>): HandlerResult {
    const code = requireString(p, 'code', MAX_CODE_INPUT, FIELD_CODE);
    const name = requireString(p, 'name', MAX_NAME_INPUT, FIELD_NAME);
    this.requireFree(socket);
    const entry = this.entryFor(code);
    if (!entry) return { ok: false, reason: ROOM_NOT_FOUND };
    const joined = entry.room.join(name, () => this.newToken());
    if (!joined.ok) return joined;
    this.bind(socket, entry, joined.token);
    this.broadcastRoom(entry);
    this.sendChatHistory(entry, joined.token, socket);
    return { ok: true, code: entry.room.code, token: joined.token, seat: joined.seat };
  }

  private rejoin(socket: IoSocket, p: Record<string, unknown>): HandlerResult {
    const code = requireString(p, 'code', MAX_CODE_INPUT, FIELD_CODE);
    const token = requireString(p, 'token', MAX_TOKEN_INPUT, FIELD_SESSION);
    const entry = this.entryFor(code);
    if (!entry) return { ok: false, reason: ROOM_GONE };
    const seat = token === '' ? null : entry.room.seatOf(token);
    if (seat === null) return { ok: false, reason: INVALID_SESSION };
    const current = this.bindings.get(socket.id);
    if (current && !(current.code === entry.room.code && current.token === token)) throw new BadInput(ALREADY_IN_ROOM);
    // Take the seat over: drop the old socket's binding first so its disconnect handler is a no-op.
    const old = entry.sockets.get(token);
    if (old && old.id !== socket.id) {
      this.unbind(old);
      old.disconnect(true);
    }
    this.bind(socket, entry, token);
    entry.room.markConnected(token, true);
    entry.runner?.connectionChanged();
    this.broadcastRoom(entry);
    this.sendChatHistory(entry, token, socket);
    const runner = entry.runner;
    if (runner) {
      // After the ack, so the client learns its seat before the view arrives.
      defer('rejoin update', () => {
        if (this.holdsSeat(entry, token, socket) && entry.runner === runner) {
          socket.emit('update', { view: runner.viewFor(seat), events: [] });
        }
      });
    }
    return { ok: true, seat };
  }

  private leaveRoom(socket: IoSocket): HandlerResult {
    this.detach(socket);
    return { ok: true };
  }

  private startMatch(socket: IoSocket): HandlerResult {
    const { entry, binding } = this.requireBinding(socket);
    const begun = entry.room.begin(binding.token);
    if (!begun.ok) return begun;
    this.startFreshRunner(entry);
    this.broadcastRoom(entry);
    return { ok: true };
  }

  private rematch(socket: IoSocket): HandlerResult {
    const { entry, binding } = this.requireBinding(socket);
    const restarted = entry.room.restart(binding.token);
    if (!restarted.ok) return restarted;
    this.broadcastRoom(entry);
    const runner = entry.runner;
    if (runner && !runner.isStopped()) defer('restart', () => runner.restart());
    // The previous match was stopped by an error: start a fresh one in the same seats.
    else this.startFreshRunner(entry);
    return { ok: true };
  }

  private action(socket: IoSocket, p: unknown): HandlerResult {
    const { entry, binding } = this.requireBinding(socket);
    const body = requireObject(p);
    const seat = entry.room.seatOf(binding.token);
    if (seat === null || !entry.runner || entry.room.phase === 'lobby') return { ok: false, reason: MATCH_NOT_RUNNING };
    return entry.runner.submit(seat, body.action);
  }

  /** A chat line from the socket's seat to everyone in the room, in any phase. */
  private chat(socket: IoSocket, p: Record<string, unknown>): HandlerResult {
    const { entry, binding } = this.requireBinding(socket);
    const raw = p.text;
    const text = typeof raw === 'string' && raw.length <= MAX_CHAT_INPUT ? cleanChatText(raw) : null;
    if (text === null) return { ok: false, reason: INVALID_TEXT };
    const seat = entry.room.seatOf(binding.token);
    if (seat === null) throw new BadInput(NOT_IN_ROOM);
    if (!tryRecordForBoth(this.chatSent, socket, binding.token, CHAT_PER_WINDOW)) return { ok: false, reason: CHAT_TOO_FAST };
    const line = { token: binding.token, from: seat, name: entry.room.snapshot().seats[seat]!.name, text, at: this.now() };
    entry.chat.add(line);
    for (const [token, s] of entry.sockets) s.emit('chat', toChatMessage(line, token));
    return { ok: true };
  }

  /**
   * A secret signal to the sender's partner, during a hand (on the sender's turn or not). A partner who is a bot or
   * disconnected gets nothing, and the sender still gets ok: the signal is simply lost, as at a real table.
   */
  private signal(socket: IoSocket, p: Record<string, unknown>): HandlerResult {
    const { entry, binding } = this.requireBinding(socket);
    const seat = entry.room.seatOf(binding.token);
    if (seat === null) throw new BadInput(NOT_IN_ROOM);
    if (entry.room.phase !== 'playing' || !entry.runner?.handInProgress) return { ok: false, reason: NO_HAND_IN_PROGRESS };
    const suit = p.suit;
    if (!isSuit(suit)) return { ok: false, reason: INVALID_SIGNAL };
    if (!tryRecordForBoth(this.signalsSent, socket, binding.token, SIGNALS_PER_WINDOW)) {
      return { ok: false, reason: SIGNAL_TOO_FAST };
    }
    this.sendSignal(entry, partnerOf(seat), seat, suit);
    return { ok: true };
  }

  /** Delivers a signal to `to` only, and only while that seat is a connected human. */
  private sendSignal(entry: RoomEntry, to: Seat, from: Seat, suit: Suit): void {
    const info = entry.room.snapshot().seats[to];
    if (info?.kind !== 'human' || !info.connected) return;
    this.socketForSeat(entry, to)?.emit('signal', { from, suit });
  }

  /** After the ack: the room's recent chat to the socket that just took `token`'s seat. */
  private sendChatHistory(entry: RoomEntry, token: string, socket: IoSocket): void {
    defer('chat history', () => {
      if (this.holdsSeat(entry, token, socket)) socket.emit('chatHistory', entry.chat.viewFor(token));
    });
  }

  /** New runner for the room; it deals after the current handler's ack has gone out. */
  private startFreshRunner(entry: RoomEntry): void {
    const runner = this.createRunner(entry);
    entry.runner = runner;
    defer('start', () => runner.start());
  }

  private createRunner(entry: RoomEntry): MatchRunner {
    const seatInfo = (seat: Seat) => entry.room.snapshot().seats[seat];
    const runner: MatchRunner = new MatchRunner({
      shuffler: this.opts.shuffler,
      scheduler: this.opts.scheduler,
      botRng: mulberry32(randomInt(BOT_SEED_RANGE)),
      botDelayMs: this.opts.botDelayMs,
      partnerWaitMs: this.opts.partnerWaitMs,
      nextHandDelayMs: this.opts.nextHandDelayMs,
      turnTimeoutMs: this.opts.turnTimeoutMs,
      botSignalSpacingMs: this.opts.botSignalSpacingMs,
      chooseBotAction: this.opts.chooseBotAction,
      isHuman: (seat) => seatInfo(seat)?.kind === 'human',
      isConnected: (seat) => seatInfo(seat)?.connected === true,
      emit: (seat, update) => this.emitUpdate(entry, seat, update),
      signal: (to, from, suit) => this.sendSignal(entry, to, from, suit),
      onError: () => this.onRunnerError(entry, runner),
    });
    return runner;
  }

  private emitUpdate(entry: RoomEntry, seat: Seat, update: GameUpdate): void {
    this.socketForSeat(entry, seat)?.emit('update', update);
    if (update.view.phase === 'matchOver' && entry.room.phase === 'playing') {
      // After the runner has sent the final update to every seat.
      queueMicrotask(() => this.finishRoomIfMatchOver(entry));
    }
  }

  private finishRoomIfMatchOver(entry: RoomEntry): void {
    try {
      if (entry.room.phase !== 'playing' || entry.runner?.phase !== 'matchOver') return;
      this.finishRoom(entry);
    } catch (e) {
      console.error('GameServer: finish failed:', describeError(e));
    }
  }

  /** The runner stopped itself after an error; park the room where the creator can start a fresh match. */
  private onRunnerError(entry: RoomEntry, runner: MatchRunner): void {
    if (entry.runner !== runner || this.entries.get(entry.room.code) !== entry) return;
    this.finishRoom(entry);
  }

  private finishRoom(entry: RoomEntry): void {
    entry.room.finish();
    this.broadcastRoom(entry);
  }

  private socketForSeat(entry: RoomEntry, seat: Seat): IoSocket | undefined {
    for (const [token, socket] of entry.sockets) if (entry.room.seatOf(token) === seat) return socket;
    return undefined;
  }

  private entryFor(code: string): RoomEntry | undefined {
    const room = this.registry.get(code);
    return room ? this.entries.get(room.code) : undefined;
  }

  /** Whether `socket` is the one connection currently holding `token`'s seat. */
  private holdsSeat(entry: RoomEntry | undefined, token: string, socket: IoSocket): boolean {
    return entry?.sockets.get(token) === socket;
  }

  private requireBinding(socket: IoSocket): { entry: RoomEntry; binding: Binding } {
    const binding = this.bindings.get(socket.id);
    const entry = binding && this.entries.get(binding.code);
    if (!binding || !entry || !this.holdsSeat(entry, binding.token, socket)) throw new BadInput(NOT_IN_ROOM);
    return { entry, binding };
  }

  private bind(socket: IoSocket, entry: RoomEntry, token: string): void {
    this.bindings.set(socket.id, { code: entry.room.code, token });
    entry.sockets.set(token, socket);
  }

  /** Forgets the socket's binding without touching the room. */
  private unbind(socket: IoSocket): Binding | null {
    const binding = this.bindings.get(socket.id);
    if (!binding) return null;
    this.bindings.delete(socket.id);
    const entry = this.entries.get(binding.code);
    if (entry && this.holdsSeat(entry, binding.token, socket)) entry.sockets.delete(binding.token);
    return binding;
  }

  /** The socket left (disconnect or leaveRoom): frees its lobby seat or hands its seat to a bot. */
  private detach(socket: IoSocket): void {
    const binding = this.bindings.get(socket.id);
    if (!binding) return;
    const entry = this.entries.get(binding.code);
    const heldSeat = this.holdsSeat(entry, binding.token, socket);
    this.unbind(socket);
    if (!entry || !heldSeat) return;
    const { room } = entry;
    if (room.phase === 'lobby') {
      room.leaveLobby(binding.token);
      if (!room.hasHumans()) {
        // Nobody left to start it: free the code (and the room budget) right away.
        this.dropRoom(room.code);
        return;
      }
    } else {
      const seat = room.markConnected(binding.token, false);
      if (seat !== null) entry.runner?.connectionChanged();
    }
    this.broadcastRoom(entry);
  }

  /** Sends each socket of the room the snapshot plus its own seat. */
  private broadcastRoom(entry: RoomEntry): void {
    const snapshot = entry.room.snapshot();
    for (const [token, socket] of entry.sockets) {
      socket.emit('roomState', { ...snapshot, yourSeat: entry.room.seatOf(token) });
    }
  }
}
