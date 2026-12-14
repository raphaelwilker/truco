import { io, type Socket } from 'socket.io-client';
import type { Action, Seat, Suit } from '@truco/engine';
import type {
  Ack,
  ChatMessage,
  ClientToServerEvents,
  FailureCode,
  GameUpdate,
  RoomStateMessage,
  ServerToClientEvents,
  SignalMessage,
} from '@truco/protocol';
import { ChatState } from './ChatState';
import { ACK_TIMEOUT_MS, NetworkTransport, type TransportLink } from './NetworkTransport';
import { LOST_CONNECTION, NOT_CONNECTED, NO_ANSWER, isConnectionFailure } from './connectionErrors';
import { Listeners } from './listeners';
import { normalizeRoomCode } from './roomCode';
import { serverUrl } from './serverUrl';
import { clearSession, loadSession, saveSession } from './storedSession';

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
export type JoinResult = Ack<{ code: string; token: string; seat: Seat }>;

/** Updates kept while no transport is attached (the lobby may switch scenes on the first one). */
const MAX_UNCLAIMED = 64;
/** After a drop, how long "Reconectando…" may last before the session gives up. */
export const RECONNECT_GIVE_UP_MS = 30_000;
const GAVE_UP = 'Não foi possível reconectar ao servidor.';
const BAD_ANSWER = 'resposta inválida do servidor';
const SEND_FAILED = 'falha ao enviar';
/** socket.io disconnect reasons: our own `disconnect()`, and the server closing this connection. */
const CLIENT_CLOSED = 'io client disconnect';
const SERVER_CLOSED = 'io server disconnect';
const TAKEN_OVER = 'Sua vaga na sala foi aberta em outra aba ou janela.';

/** Failure codes meaning the stored seat token will never work again. */
const DEAD_SEAT: ReadonlySet<FailureCode | undefined> = new Set<FailureCode | undefined>(['INVALID_SESSION', 'ROOM_GONE']);

/** Message after a lobby drop cost the seat and entering again failed. */
export const lobbyDroppedMessage = (code: string): string =>
  `Sua conexão caiu e você saiu da sala ${code}. Entre de novo com o código.`;

/**
 * The connection as the scenes show it: in the room, trying to get back in, or out for good (with why, and a
 * room code the menu can prefill).
 */
export type SessionStatus =
  | { kind: 'online' }
  | { kind: 'reconnecting' }
  | { kind: 'lost'; reason: string; prefillCode?: string };

/** Result of `recoverSeat`: back in the room, or why not (`dead`: the stored token was dropped). */
export type Recovery = { ok: true } | { ok: false; reason: string; dead: boolean; prefillCode?: string };

function defaultSocket(): SessionSocket {
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(serverUrl(), { autoConnect: false });
  // Typed event names do not widen to `string`; the payloads are kept typed by `request`.
  return socket as unknown as SessionSocket;
}

/** One connection to the game server: room requests, `roomState`, and the match updates its transport shows. */
export class NetworkSession implements TransportLink {
  /** This player's server seat (from acks and `roomState`), or null outside a room. */
  seat: Seat | null = null;
  /** The latest `roomState` (scenes opened later read the room from here). */
  lastRoom: RoomStateMessage | null = null;
  /** The room chat (kept across scenes; emptied on `leave`). */
  readonly chat = new ChatState();
  private _status: SessionStatus = { kind: 'online' };
  /** The room this session holds a seat in, so a dropped connection can `rejoin` it. */
  private membership: { code: string; token: string; name: string } | null = null;
  private giveUpTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly statusListeners = new Listeners<SessionStatus>('NetworkSession');
  private socket: SessionSocket | null = null;
  private readonly factory: () => SessionSocket;
  private readonly roomStateListeners = new Listeners<RoomStateMessage>('NetworkSession');
  private readonly updateListeners = new Listeners<GameUpdate>('NetworkSession');
  private readonly disconnectListeners = new Listeners<string>('NetworkSession');
  private readonly signalListeners = new Listeners<SignalMessage>('NetworkSession');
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

  get status(): SessionStatus {
    return this._status;
  }

  /** Code of the room this session is in, or null. */
  get code(): string | null {
    return this.membership?.code ?? null;
  }

  /** Updates waiting for a table transport to claim them. */
  get hasUnclaimedUpdates(): boolean {
    return this.unclaimed.length > 0;
  }

  /** Whether an unclaimed update belongs to a match still being played (a rematch has started). */
  get hasRunningMatchUpdate(): boolean {
    return this.unclaimed.some((u) => u.view.phase !== 'matchOver');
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
    const ack = await this.request('createRoom', { name });
    if (ack.ok) this.enterRoom(ack, name);
    return ack;
  }

  async joinRoom(code: string, name: string): Promise<JoinResult> {
    const ack = await this.request('joinRoom', { code, name });
    if (ack.ok) this.enterRoom(ack, name);
    return ack;
  }

  /** `name` is kept for re-entering a lobby (see `recoverSeat`). */
  async rejoin(code: string, token: string, name = this.membership?.name ?? ''): Promise<Ack<{ seat: Seat }>> {
    const ack = await this.request('rejoin', { code, token });
    if (ack.ok) {
      this.seat = ack.seat;
      this.membership = { code: normalizeRoomCode(code), token, name };
    }
    return ack;
  }

  /**
   * Gets the seat back with the stored token. A lobby seat is freed by a drop, so with `rejoinLobbyByName` when the server
   * says the session is invalid, enters the room again with the same name. The stored session is cleared only
   * when the server says the token is dead (INVALID_SESSION, ROOM_GONE); any other failure keeps it.
   */
  async recoverSeat(rawCode: string, token: string, name: string, opts: { rejoinLobbyByName: boolean }): Promise<Recovery> {
    const code = normalizeRoomCode(rawCode);
    const rejoined = await this.rejoin(code, token, name);
    if (rejoined.ok) return { ok: true };
    const dead = DEAD_SEAT.has(rejoined.code);
    if (dead) forgetStoredToken(token);
    if (rejoined.code === 'INVALID_SESSION' && opts.rejoinLobbyByName) {
      const joined = await this.joinRoom(code, name);
      if (joined.ok) return { ok: true };
      if (isConnectionFailure(joined.reason)) return { ok: false, reason: joined.reason, dead };
      if (joined.code === 'MATCH_ALREADY_STARTED') return { ok: false, reason: rejoined.reason, dead };
      return { ok: false, reason: lobbyDroppedMessage(code), dead, prefillCode: code };
    }
    return { ok: false, reason: rejoined.reason, dead };
  }

  startMatch(): Promise<Ack> {
    return this.request('startMatch');
  }

  rematch(): Promise<Ack> {
    return this.request('rematch');
  }

  sendChat(text: string): Promise<Ack> {
    return this.request('chat', { text });
  }

  /** Tells the partner "I hold the manilha of this suit". */
  sendSignal(suit: Suit): Promise<Ack> {
    return this.request('signal', { suit });
  }

  /** Leaves the room for good: tells the server, disconnects and forgets the stored session. */
  leave(): void {
    this.forgetRoom();
    const socket = this.socket;
    if (socket?.connected) socket.emit('leaveRoom');
    socket?.disconnect();
    clearSession();
    this.seat = null;
    this.unclaimed = [];
    this.chat.clear();
  }

  /** Drops the connection but keeps the stored session (it can be resumed from the menu). */
  close(): void {
    this.forgetRoom();
    this.socket?.disconnect();
  }

  onStatus(cb: (s: SessionStatus) => void): () => void {
    return this.statusListeners.add(cb);
  }

  /** Dev/test only: closes the underlying transport as a network failure would, so socket.io reconnects. */
  debugDropConnection(): void {
    (this.socket as { io?: { engine?: { close(): void } } } | null)?.io?.engine?.close();
  }

  onRoomState(cb: (s: RoomStateMessage) => void): () => void {
    return this.roomStateListeners.add(cb);
  }

  onUpdate(cb: (u: GameUpdate) => void): () => void {
    return this.updateListeners.add(cb);
  }

  onDisconnect(cb: (reason: string) => void): () => void {
    return this.disconnectListeners.add(cb);
  }

  /** The partner's signals (the server sends them to this seat only). */
  onSignal(cb: (m: SignalMessage) => void): () => void {
    return this.signalListeners.add(cb);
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

  private enterRoom(joined: { code: string; token: string; seat: Seat }, name: string): void {
    this.seat = joined.seat;
    this.unclaimed = [];
    this.membership = { code: joined.code, token: joined.token, name };
    saveSession({ code: joined.code, token: joined.token, name });
  }

  private createSocket(): SessionSocket {
    const socket = this.factory();
    this.socket = socket;
    socket.on('roomState', (s: RoomStateMessage) => {
      // A match starting (also a rematch) makes whatever the previous one left unclaimed stale.
      if (s.phase === 'playing' && this.lastRoom?.phase !== 'playing') this.unclaimed = [];
      this.lastRoom = s;
      this.seat = s.yourSeat;
      this.roomStateListeners.emit(s);
    });
    socket.on('update', (u: GameUpdate) => this.onServerUpdate(u));
    socket.on('chat', (m: ChatMessage) => this.chat.receive(m));
    socket.on('chatHistory', (messages: ChatMessage[]) => this.chat.setHistory(messages));
    socket.on('signal', (m: SignalMessage) => this.signalListeners.emit(m));
    socket.on('disconnect', (reason: string) => {
      for (const settle of [...this.pendingAcks]) settle(LOST_CONNECTION);
      this.onDropped(String(reason));
      this.disconnectListeners.emit(String(reason));
    });
    socket.on('connect', () => this.onConnected());
    return socket;
  }

  private onDropped(reason: string): void {
    if (!this.membership || reason === CLIENT_CLOSED) return;
    // The server closed this connection itself: another tab took the seat over. Rejoining would steal it back.
    if (reason === SERVER_CLOSED) return this.lose(TAKEN_OVER);
    if (this._status.kind === 'reconnecting') return;
    this.giveUpTimer = setTimeout(() => this.lose(GAVE_UP), RECONNECT_GIVE_UP_MS);
    this.setStatus({ kind: 'reconnecting' });
  }

  /** socket.io reconnected on its own: the new connection holds no seat until it rejoins. */
  private onConnected(): void {
    const room = this.membership;
    if (!room || this._status.kind !== 'reconnecting') return;
    const rejoinLobbyByName = this.lastRoom?.phase === 'lobby';
    void this.recoverSeat(room.code, room.token, room.name, { rejoinLobbyByName }).then((recovery) => {
      if (!this.membership) return; // left or lost meanwhile
      // Fell again before the answer: the next reconnection tries again (the give-up timer still runs).
      const droppedBeforeAnswer = !recovery.ok && (recovery.reason === LOST_CONNECTION || recovery.reason === NOT_CONNECTED);
      if (recovery.ok) {
        this.clearGiveUp();
        this.setStatus({ kind: 'online' });
      } else if (!droppedBeforeAnswer) this.lose(recovery.reason, recovery.prefillCode);
    });
  }

  private lose(reason: string, prefillCode?: string): void {
    this.forgetRoom();
    this.socket?.disconnect();
    this.setStatus(prefillCode ? { kind: 'lost', reason, prefillCode } : { kind: 'lost', reason });
  }

  private forgetRoom(): void {
    this.membership = null;
    this.clearGiveUp();
  }

  private clearGiveUp(): void {
    if (this.giveUpTimer !== null) clearTimeout(this.giveUpTimer);
    this.giveUpTimer = null;
  }

  private setStatus(s: SessionStatus): void {
    this._status = s;
    this.statusListeners.emit(s);
  }

  private onServerUpdate(u: GameUpdate): void {
    // Hand it to the transport (or hold it) before the listeners run, so a transport created by one gets it.
    if (this.attached) this.attached.receive(u);
    else {
      this.unclaimed.push(u);
      if (this.unclaimed.length > MAX_UNCLAIMED) this.unclaimed.shift();
    }
    this.updateListeners.emit(u);
  }

  /** Emits `event` and resolves with its ack, or `{ok:false}` on timeout or disconnect; never rejects. */
  private request<E extends keyof C2S>(event: E, ...payload: PayloadArgs<E>): Promise<AckResult<E>> {
    type R = AckResult<E>;
    const socket = this.socket;
    if (!socket?.connected) return Promise.resolve({ ok: false, reason: NOT_CONNECTED } as R);
    return new Promise<R>((resolve) => {
      let done = false;
      const settle = (result: R): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.pendingAcks.delete(fail);
        resolve(result);
      };
      const fail = (reason: string): void => settle({ ok: false, reason } as R);
      const timer = setTimeout(() => fail(NO_ANSWER), ACK_TIMEOUT_MS);
      this.pendingAcks.add(fail);
      try {
        socket.emit(event, ...payload, (ack: R) => {
          if (typeof ack !== 'object' || ack === null || typeof (ack as { ok?: unknown }).ok !== 'boolean') {
            fail(BAD_ANSWER);
          } else settle(ack);
        });
      } catch (e) {
        console.error(`NetworkSession: ${String(event)} failed`, e);
        fail(SEND_FAILED);
      }
    });
  }
}

/** Drops the stored session only if it still holds this token (another tab may have stored a different one). */
function forgetStoredToken(token: string): void {
  if (loadSession()?.token === token) clearSession();
}
