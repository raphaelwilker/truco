import type { Action, GameEvent, PlayerView } from '@truco/engine';

export interface GameUpdate {
  view: PlayerView;
  events: GameEvent[];
}

export interface GameTransport {
  start(): void;
  send(action: Action): void;
  /** Stops timers and drops listeners; nothing is delivered afterwards. */
  stop(): void;
  onUpdate(cb: (u: GameUpdate) => void): void;
}
