import type { GameEvent, PlayerView, Seat, Suit } from '@truco/engine';

/**
 * Stable reason codes on failed acks, so the client can decide without reading the (pt-BR) message.
 * Only INVALID_SESSION and ROOM_GONE mean the stored seat token is dead.
 */
export type FailureCode =
  | 'INVALID_SESSION'
  | 'ROOM_GONE'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'MATCH_ALREADY_STARTED'
  | 'TOO_MANY_ATTEMPTS'
  | 'TOO_MANY_MESSAGES'
  | 'SERVER_FULL'
  | 'INTERNAL_ERROR'
  | 'CHAT_TOO_FAST'
  | 'INVALID_TEXT'
  | 'SIGNAL_TOO_FAST'
  | 'INVALID_SIGNAL'
  | 'NO_HAND_IN_PROGRESS'
  | 'OTHER';

/** `code` is set on every failure the server sends; failures made on the client (timeouts) have none. */
export type Ack<T = {}> = ({ ok: true } & T) | { ok: false; reason: string; code?: FailureCode };

export interface RoomSeatInfo {
  seat: Seat;
  name: string;
  kind: 'human' | 'bot' | 'empty';
  connected: boolean;
}

export interface RoomSnapshot {
  code: string;
  phase: 'lobby' | 'playing' | 'finished';
  creatorSeat: Seat;
  seats: RoomSeatInfo[];
}

/** `roomState` as sent to one socket: the snapshot plus that socket's own seat (it moves when the lobby shifts). */
export interface RoomStateMessage extends RoomSnapshot {
  yourSeat: Seat | null;
}

/** What one seat receives after every change: its own view plus the events filtered for it. */
export interface GameUpdate {
  view: PlayerView;
  events: GameEvent[];
  /** Set when this change was made by the bot for a connected human whose time to act ran out. */
  timedOutSeat?: Seat;
}

/** One line of the room chat, as sent to one socket. */
export interface ChatMessage {
  /** The sender's seat when it was sent (informative only: lobby seats shift). */
  from: Seat;
  name: string;
  /** Plain text, never HTML. */
  text: string;
  /** Server time, epoch ms. */
  at: number;
  /** Whether the receiving socket's seat sent it (decided by the server per recipient). */
  mine: boolean;
}

/** A partner's secret signal: "I hold the manilha of this suit". Sent only to the sender's partner. */
export interface SignalMessage {
  from: Seat;
  suit: Suit;
}

type JoinAck = (a: Ack<{ code: string; token: string; seat: Seat }>) => void;

export interface ClientToServerEvents {
  createRoom(p: { name: string }, ack: JoinAck): void;
  joinRoom(p: { code: string; name: string }, ack: JoinAck): void;
  rejoin(p: { code: string; token: string }, ack: (a: Ack<{ seat: Seat }>) => void): void;
  leaveRoom(ack?: (a: Ack) => void): void;
  startMatch(ack: (a: Ack) => void): void;
  rematch(ack: (a: Ack) => void): void;
  action(p: { action: unknown }, ack: (a: Ack) => void): void;
  chat(p: { text: string }, ack: (a: Ack) => void): void;
  signal(p: { suit: Suit }, ack: (a: Ack) => void): void;
}

export interface ServerToClientEvents {
  roomState(s: RoomStateMessage): void;
  update(u: GameUpdate): void;
  chat(m: ChatMessage): void;
  /** The room's recent chat, sent after createRoom/joinRoom/rejoin. */
  chatHistory(messages: ChatMessage[]): void;
  signal(m: SignalMessage): void;
}
