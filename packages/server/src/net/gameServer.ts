import { randomBytes, randomInt } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { mulberry32, type Seat, type Shuffler } from '@truco/engine';
import type { Ack, ClientToServerEvents, ServerToClientEvents } from '@truco/protocol';
import { Room } from '../rooms/Room';
import { RoomRegistry } from '../rooms/RoomRegistry';
import { generateRoomCode } from '../rooms/roomCode';
import { MatchRunner } from '../game/MatchRunner';
import type { Scheduler } from '../game/scheduler';

export interface GameServerOptions {
  scheduler: Scheduler;
  shuffler: Shuffler;
  botDelayMs: number;
  partnerWaitMs: number;
  nextHandDelayMs: number;
  roomTtlMs: number;
  now?: () => number;
}

type IoServer = Server<ClientToServerEvents, ServerToClientEvents>;
type IoSocket = Socket<ClientToServerEvents, ServerToClientEvents>;
type AnyAck = (a: Ack<Record<string, unknown>>) => void;

interface Binding {
  code: string;
  token: string;
}

interface RoomEntry {
  room: Room;
  runner: MatchRunner | null;
  /** token -> the one socket currently holding that seat. */
  sockets: Map<string, IoSocket>;
}

const MAX_NAME_INPUT = 100;
const MAX_CODE_INPUT = 16;
const MAX_TOKEN_INPUT = 100;
export const ACTIONS_PER_SECOND = 40;
const RATE_WINDOW_MS = 1000;

class BadInput extends Error {}

/** Runs `fn` after the current handler (so its ack goes out first), never letting it throw out of the loop. */
function defer(label: string, fn: () => void): void {
  setImmediate(() => {
    try {
      fn();
    } catch (e) {
      console.error(`GameServer: ${label} failed`, e);
    }
  });
}

const isObject = (p: unknown): p is Record<string, unknown> => typeof p === 'object' && p !== null && !Array.isArray(p);

function str(p: Record<string, unknown>, key: string, max: number, label: string): string {
  const v = p[key];
  if (typeof v !== 'string') throw new BadInput(`${label} inválido.`);
  if (v.length > max) throw new BadInput(`${label} grande demais.`);
  return v;
}

function payload(p: unknown): Record<string, unknown> {
  if (!isObject(p)) throw new BadInput('Mensagem inválida.');
  return p;
}

/**
 * Socket.io handlers: maps each socket to `{code, token}` (in memory only), keeps `roomState` in sync and runs one
 * `MatchRunner` per room. Tokens leave the server only in the ack of `createRoom`/`joinRoom`, to their owner.
 */
export class GameServer {
  private readonly registry: RoomRegistry;
  private readonly entries = new Map<string, RoomEntry>();
  private readonly bindings = new Map<string, Binding>(); // socket.id -> binding
  private readonly actionTimes = new Map<string, number[]>(); // socket.id -> recent action timestamps
  private readonly now: () => number;
  private cancelSweep: (() => void) | null = null;
  private closed = false;

  constructor(private readonly io: IoServer, private readonly opts: GameServerOptions) {
    this.now = opts.now ?? Date.now;
    this.registry = new RoomRegistry({ randomCode: () => generateRoomCode(), now: this.now, ttlMs: opts.roomTtlMs });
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
    const every = Math.max(10, Math.min(this.opts.roomTtlMs, 30_000));
    this.cancelSweep = this.opts.scheduler.setTimeout(() => {
      this.sweep();
      this.armSweep();
    }, every);
  }

  private sweep(): void {
    try {
      for (const code of this.registry.sweep()) {
        const entry = this.entries.get(code);
        entry?.runner?.stop();
        for (const socket of entry?.sockets.values() ?? []) this.unbind(socket);
        this.entries.delete(code);
      }
    } catch (e) {
      console.error('GameServer: sweep failed', e);
    }
  }

  private onConnection(socket: IoSocket): void {
    const on = (event: string, fn: (p: unknown) => Ack<Record<string, unknown>> | void) => {
      (socket as unknown as Socket).on(event, (...args: unknown[]) => {
        const last = args[args.length - 1];
        const ack = typeof last === 'function' ? (last as AnyAck) : null;
        const first = args[0];
        let result: Ack<Record<string, unknown>> | void;
        try {
          result = fn(typeof first === 'function' ? undefined : first);
        } catch (e) {
          if (!(e instanceof BadInput)) console.error(`GameServer: ${event} failed`, e);
          result = { ok: false, reason: e instanceof BadInput ? e.message : 'Erro interno do servidor.' };
        }
        if (ack && result) {
          try {
            ack(result);
          } catch (e) {
            console.error(`GameServer: ack of ${event} failed`, e);
          }
        }
      });
    };

    on('createRoom', (p) => this.createRoom(socket, payload(p)));
    on('joinRoom', (p) => this.joinRoom(socket, payload(p)));
    on('rejoin', (p) => this.rejoin(socket, payload(p)));
    on('leaveRoom', () => this.leaveRoom(socket));
    on('startMatch', () => this.startMatch(socket));
    on('rematch', () => this.rematch(socket));
    on('action', (p) => this.action(socket, p));
    socket.on('disconnect', () => {
      try {
        this.detach(socket);
        this.actionTimes.delete(socket.id);
      } catch (e) {
        console.error('GameServer: disconnect failed', e);
      }
    });
  }

  private newToken(): string {
    return randomBytes(16).toString('hex');
  }

  private requireFree(socket: IoSocket): void {
    if (this.bindings.has(socket.id)) throw new BadInput('Você já está em uma sala.');
  }

  private createRoom(socket: IoSocket, p: Record<string, unknown>): Ack<Record<string, unknown>> {
    const name = str(p, 'name', MAX_NAME_INPUT, 'Nome');
    this.requireFree(socket);
    const room = this.registry.create();
    const entry: RoomEntry = { room, runner: null, sockets: new Map() };
    this.entries.set(room.code, entry);
    const joined = room.join(name, () => this.newToken());
    if ('error' in joined) return { ok: false, reason: joined.error };
    this.bind(socket, entry, joined.token);
    this.broadcastRoom(entry);
    return { ok: true, code: room.code, token: joined.token, seat: joined.seat };
  }

  private joinRoom(socket: IoSocket, p: Record<string, unknown>): Ack<Record<string, unknown>> {
    const code = str(p, 'code', MAX_CODE_INPUT, 'Código');
    const name = str(p, 'name', MAX_NAME_INPUT, 'Nome');
    this.requireFree(socket);
    const entry = this.entryFor(code);
    if (!entry) return { ok: false, reason: 'Sala não encontrada.' };
    const joined = entry.room.join(name, () => this.newToken());
    if ('error' in joined) return { ok: false, reason: joined.error };
    this.bind(socket, entry, joined.token);
    this.broadcastRoom(entry);
    return { ok: true, code: entry.room.code, token: joined.token, seat: joined.seat };
  }

  private rejoin(socket: IoSocket, p: Record<string, unknown>): Ack<Record<string, unknown>> {
    const code = str(p, 'code', MAX_CODE_INPUT, 'Código');
    const token = str(p, 'token', MAX_TOKEN_INPUT, 'Sessão');
    const entry = this.entryFor(code);
    if (!entry) return { ok: false, reason: 'Sala não encontrada. Ela pode ter sido encerrada.' };
    const seat = token === '' ? null : entry.room.seatOf(token);
    if (seat === null) return { ok: false, reason: 'Sessão inválida para esta sala.' };
    const current = this.bindings.get(socket.id);
    if (current && !(current.code === entry.room.code && current.token === token)) {
      throw new BadInput('Você já está em uma sala.');
    }
    // Take the seat over: drop the old socket's binding first so its disconnect handler is a no-op.
    const old = entry.sockets.get(token);
    if (old && old.id !== socket.id) {
      this.unbind(old);
      old.disconnect(true);
    }
    this.bind(socket, entry, token);
    entry.room.markConnected(token, true);
    entry.runner?.connectionChanged(seat);
    this.broadcastRoom(entry);
    const runner = entry.runner;
    if (runner) {
      // After the ack, so the client learns its seat before the view arrives.
      defer('rejoin update', () => {
        if (entry.sockets.get(token) === socket && entry.runner === runner) {
          socket.emit('update', { view: runner.viewFor(seat), events: [] });
        }
      });
    }
    return { ok: true, seat };
  }

  private leaveRoom(socket: IoSocket): Ack<Record<string, unknown>> {
    this.detach(socket);
    return { ok: true };
  }

  private startMatch(socket: IoSocket): Ack<Record<string, unknown>> {
    const { entry, binding } = this.requireBinding(socket);
    const r = entry.room.begin(binding.token);
    if ('error' in r) return { ok: false, reason: r.error };
    const runner = this.createRunner(entry);
    entry.runner = runner;
    this.broadcastRoom(entry);
    defer('start', () => runner.start());
    return { ok: true };
  }

  private rematch(socket: IoSocket): Ack<Record<string, unknown>> {
    const { entry, binding } = this.requireBinding(socket);
    const r = entry.room.restart(binding.token);
    if ('error' in r) return { ok: false, reason: r.error };
    this.broadcastRoom(entry);
    const runner = entry.runner;
    if (runner) defer('restart', () => runner.restart());
    return { ok: true };
  }

  private action(socket: IoSocket, p: unknown): Ack<Record<string, unknown>> {
    if (!this.allowAction(socket.id)) return { ok: false, reason: 'Muitas ações por segundo. Aguarde um pouco.' };
    const { entry, binding } = this.requireBinding(socket);
    const body = payload(p);
    const seat = entry.room.seatOf(binding.token);
    if (seat === null || !entry.runner || entry.room.phase === 'lobby') {
      return { ok: false, reason: 'A partida não está em andamento.' };
    }
    return entry.runner.submit(seat, body.action);
  }

  /** Sliding window: at most ACTIONS_PER_SECOND `action` messages per socket in any second. */
  private allowAction(socketId: string): boolean {
    const now = this.now();
    const times = (this.actionTimes.get(socketId) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (times.length >= ACTIONS_PER_SECOND) {
      this.actionTimes.set(socketId, times);
      return false;
    }
    times.push(now);
    this.actionTimes.set(socketId, times);
    return true;
  }

  private createRunner(entry: RoomEntry): MatchRunner {
    const seatInfo = (seat: Seat) => entry.room.snapshot().seats[seat];
    return new MatchRunner({
      shuffler: this.opts.shuffler,
      scheduler: this.opts.scheduler,
      botRng: mulberry32(randomInt(2 ** 31)),
      botDelayMs: this.opts.botDelayMs,
      partnerWaitMs: this.opts.partnerWaitMs,
      nextHandDelayMs: this.opts.nextHandDelayMs,
      isHuman: (seat) => seatInfo(seat)?.kind === 'human',
      isConnected: (seat) => seatInfo(seat)?.connected === true,
      emit: (seat, update) => {
        this.socketForSeat(entry, seat)?.emit('update', update);
        if (update.view.phase === 'matchOver' && entry.room.phase === 'playing') {
          // After the runner has sent the final update to every seat.
          queueMicrotask(() => {
            try {
              if (entry.room.phase !== 'playing' || entry.runner?.phase !== 'matchOver') return;
              entry.room.finish();
              this.broadcastRoom(entry);
            } catch (e) {
              console.error('GameServer: finish failed', e);
            }
          });
        }
      },
    });
  }

  private socketForSeat(entry: RoomEntry, seat: Seat): IoSocket | undefined {
    for (const [token, socket] of entry.sockets) if (entry.room.seatOf(token) === seat) return socket;
    return undefined;
  }

  private entryFor(code: string): RoomEntry | undefined {
    const room = this.registry.get(code);
    return room ? this.entries.get(room.code) : undefined;
  }

  private requireBinding(socket: IoSocket): { entry: RoomEntry; binding: Binding } {
    const binding = this.bindings.get(socket.id);
    const entry = binding && this.entries.get(binding.code);
    if (!binding || !entry || entry.sockets.get(binding.token) !== socket) throw new BadInput('Você não está em uma sala.');
    return { entry, binding };
  }

  private bind(socket: IoSocket, entry: RoomEntry, token: string): void {
    this.bindings.set(socket.id, { code: entry.room.code, token });
    entry.sockets.set(token, socket);
    void socket.join(entry.room.code);
  }

  /** Forgets the socket's binding without touching the room. */
  private unbind(socket: IoSocket): Binding | null {
    const binding = this.bindings.get(socket.id);
    if (!binding) return null;
    this.bindings.delete(socket.id);
    const entry = this.entries.get(binding.code);
    if (entry?.sockets.get(binding.token) === socket) entry.sockets.delete(binding.token);
    void socket.leave(binding.code);
    return binding;
  }

  /** The socket left (disconnect or leaveRoom): frees its lobby seat or hands its seat to a bot. */
  private detach(socket: IoSocket): void {
    const binding = this.bindings.get(socket.id);
    if (!binding) return;
    const entry = this.entries.get(binding.code);
    const holdsSeat = entry?.sockets.get(binding.token) === socket;
    this.unbind(socket);
    if (!entry || !holdsSeat) return;
    const { room } = entry;
    if (room.phase === 'lobby') {
      room.leaveLobby(binding.token);
    } else {
      const seat = room.markConnected(binding.token, false);
      if (seat !== null) entry.runner?.connectionChanged(seat);
    }
    this.broadcastRoom(entry);
  }

  private broadcastRoom(entry: RoomEntry): void {
    this.io.to(entry.room.code).emit('roomState', entry.room.snapshot());
  }
}
