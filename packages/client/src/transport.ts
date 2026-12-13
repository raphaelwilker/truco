import type { Action } from '@truco/engine';
import type { GameUpdate } from '@truco/protocol';

export type { GameUpdate };

/** Outcome of an action: accepted, or refused with a reason (illegal, server error, timeout...). */
/** Refusal of an action sent after the transport stopped. */
export const MATCH_CLOSED = 'partida encerrada';

export type SendResult = { ok: true } | { ok: false; reason: string };

export interface GameTransport {
  start(): void;
  /** Never rejects: failures resolve `{ ok: false, reason }`. */
  send(action: Action): Promise<SendResult>;
  /** Stops timers and drops listeners; nothing is delivered afterwards. */
  stop(): void;
  onUpdate(cb: (u: GameUpdate) => void): void;
}
