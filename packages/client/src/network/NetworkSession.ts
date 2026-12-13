import { io, type Socket } from 'socket.io-client';
import type { Action, Seat } from '@truco/engine';
import type { Ack, ClientToServerEvents, GameUpdate, RoomStateMessage, ServerToClientEvents } from '@truco/protocol';
import { ACK_TIMEOUT_MS, NetworkTransport, type TransportLink } from './NetworkTransport';
import { serverUrl } from './serverUrl';
import { clearSession, saveSession } from './storedSession';

/**
 * The part of a socket.io client socket the session uses (a fake one in tests). The real socket is
 * `Socket<ServerToClientEvents, ClientToServerEvents>`; payloads are typed by `request` below.
 */
// Listener arguments are whatever the server sent; each handler below declares the protocol type it expects.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SocketListener = (...args: any[]) => void;

export interface SessionSocket {
  readonly connected: boolean;
  on(event: string, fn: SocketListener): unknown;
  off(event: string, fn?: SocketListener): unknown;
  emit(event: string, ...args: unknown[]): unknown;
  connect(): unknown;
  disconnect(): unknown;
}

export interface NetworkSessionOptions {
  /** Builds the (not yet connected) socket; defaults to socket.io on `serverUrl()`. */
  socketFactory?: () => SessionSocket;
}

type C2S = ClientToServerEvents;
type Last<T extends unknown[]> = T extends [...unknown[], infer L] ? L : never;
type AckResult<E extends keyof C2S> = NonNullable<Last<Parameters<C2S[E]>>> extends (a: infer R) => void ? R : never;
type PayloadArgs<E extends keyof C2S> = Parameters<C2S[E]> extends [infer P, unknown] ? [P] : [];
type JoinResult = Ack<{ code: string; token: string; seat: Seat }>;

/** Updates kept while no transport is attached (the lobby may switch scenes on the first one). */
const MAX_UNCLAIMED = 64;
const LOST_CONNECTION = 'conexão com o servidor perdida';
const NO_ANSWER = 'o servidor não respondeu';

function defaultSocket(): SessionSocket {
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(serverUrl(), { autoConnect: false });
  // Typed event names do not widen to `string`; the payloads are kept typed by `request`.
  return socket as unknown as SessionSocket;
}

/** One connection to the game server: room requests, `roomState`, and the match updates its transport shows. */
export class NetworkSession implements TransportLink {
  /** This player's server seat (from acks and `roomState`), or null outside a room. */
  seat: Seat | null = null;
  private socket: SessionSocket | null = null;
  private readonly factory: () => SessionSocket;
  private roomStateListeners: Array<(s: RoomStateMessage) => void> = [];
  private updateListeners: Array<(u: GameUpdate) => void> = [];
  private disconnectListeners: Array<(reason: string) => void> = [];
  private attached: NetworkTransport | null = null;
  private unclaimed: GameUpdate[] = [];
  /** Settles every request still waiting for an ack (on disconnect). */
  private readonly pendingAcks = new Set<(reason: string) => void>();

  constructor(opts: NetworkSessionOptions = {}) {
    this.factory = opts.socketFactory ?? defaultSocket;
  }

  get connected(): boolean {
    return this.socket?.connected ?? false;
  }

  /** Connects (once); rejects if the first attempt fails. */
  connect(): Promise<void> {
    const socket = this.socket ?? this.createSocket();
    if (socket.connected) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        socket.off('connect', onConnect);
        socket.off('connect_error', onError);
      };
      const onConnect = (): void => {
        cleanup();
        resolve();
      };
      const onError = (err: unknown): void => {
        cleanup();
        socket.disconnect(); // no background reconnection after a failed first attempt
        reject(err instanceof Error ? err : new Error(String(err)));
      };
      socket.on('connect', onConnect);
      socket.on('connect_error', onError);
      socket.connect();
    });
  }

  async createRoom(name: string): Promise<JoinResult> {
    const a = await this.request('createRoom', { name });
    if (a.ok) this.enterRoom(a, name);
    return a;
  }

  async joinRoom(code: string, name: string): Promise<JoinResult> {
    const a = await this.request('joinRoom', { code, name });
    if (a.ok) this.enterRoom(a, name);
    return a;
  }

  async rejoin(code: string, token: string): Promise<Ack<{ seat: Seat }>> {
    const a = await this.request('rejoin', { code, token });
    if (a.ok) this.seat = a.seat;
    return a;
  }

  startMatch(): Promise<Ack> {
    return this.request('startMatch');
  }

  rematch(): Promise<Ack> {
    return this.request('rematch');
  }

  /** Leaves the room for good: tells the server, disconnects and forgets the stored session. */
  leave(): void {
    const socket = this.socket;
    if (socket?.connected) socket.emit('leaveRoom');
    socket?.disconnect();
    clearSession();
    this.seat = null;
    this.unclaimed = [];
  }

  onRoomState(cb: (s: RoomStateMessage) => void): () => void {
    this.roomStateListeners.push(cb);
    return () => (this.roomStateListeners = this.roomStateListeners.filter((x) => x !== cb));
  }

  onUpdate(cb: (u: GameUpdate) => void): () => void {
    this.updateListeners.push(cb);
    return () => (this.updateListeners = this.updateListeners.filter((x) => x !== cb));
  }

  onDisconnect(cb: (reason: string) => void): () => void {
    this.disconnectListeners.push(cb);
    return () => (this.disconnectListeners = this.disconnectListeners.filter((x) => x !== cb));
  }

  /** A transport for the table; it receives every update not yet shown (see `attach`). */
  transport(): NetworkTransport {
    return new NetworkTransport(this);
  }

  // TransportLink

  sendAction(action: Action): Promise<Ack> {
    return this.request('action', { action });
  }

  attach(t: NetworkTransport): GameUpdate[] {
    this.attached = t;
    const held = this.unclaimed;
    this.unclaimed = [];
    return held;
  }

  detach(t: NetworkTransport): void {
    if (this.attached === t) this.attached = null;
  }

  private enterRoom(a: { code: string; token: string; seat: Seat }, name: string): void {
    this.seat = a.seat;
    this.unclaimed = [];
    saveSession({ code: a.code, token: a.token, name });
  }

  private createSocket(): SessionSocket {
    const socket = this.factory();
    this.socket = socket;
    socket.on('roomState', (s: RoomStateMessage) => {
      this.seat = s.yourSeat;
      this.notify(this.roomStateListeners, s);
    });
    socket.on('update', (u: GameUpdate) => this.onServerUpdate(u));
    socket.on('disconnect', (reason: string) => {
      for (const settle of [...this.pendingAcks]) settle(LOST_CONNECTION);
      this.notify(this.disconnectListeners, String(reason));
    });
    return socket;
  }

  private onServerUpdate(u: GameUpdate): void {
    // Hand it to the transport (or hold it) before the listeners run, so a transport created by one gets it.
    if (this.attached) this.attached.receive(u);
    else {
      this.unclaimed.push(u);
      if (this.unclaimed.length > MAX_UNCLAIMED) this.unclaimed.shift();
    }
    this.notify(this.updateListeners, u);
  }

  private notify<T>(listeners: Array<(x: T) => void>, x: T): void {
    for (const cb of [...listeners]) {
      try {
        cb(x);
      } catch (e) {
        console.error('NetworkSession listener failed', e);
      }
    }
  }

  /** Emits `event` and resolves with its ack, or `{ok:false}` on timeout or disconnect; never rejects. */
  private request<E extends keyof C2S>(event: E, ...payload: PayloadArgs<E>): Promise<AckResult<E>> {
    type R = AckResult<E>;
    const socket = this.socket;
    if (!socket?.connected) return Promise.resolve({ ok: false, reason: 'sem conexão com o servidor' } as R);
    return new Promise<R>((resolve) => {
      let done = false;
      const settle = (r: R): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.pendingAcks.delete(fail);
        resolve(r);
      };
      const fail = (reason: string): void => settle({ ok: false, reason } as R);
      const timer = setTimeout(() => fail(NO_ANSWER), ACK_TIMEOUT_MS);
      this.pendingAcks.add(fail);
      try {
        socket.emit(event, ...payload, (a: R) => {
          if (typeof a !== 'object' || a === null || typeof (a as { ok?: unknown }).ok !== 'boolean') {
            fail('resposta inválida do servidor');
          } else settle(a);
        });
      } catch (e) {
        console.error(`NetworkSession: ${String(event)} failed`, e);
        fail('falha ao enviar');
      }
    });
  }
}
