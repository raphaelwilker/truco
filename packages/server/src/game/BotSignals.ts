import { partnerOf, SEATS, type Seat, type Suit } from '@truco/engine';
import type { Scheduler } from './scheduler';

export interface BotSignalsDeps {
  scheduler: Scheduler;
  /** Gap before each of a bot's signals (the i-th goes at `spacingMs * (i + 1)`); 0 = bots never signal. */
  spacingMs: number;
  /** Manilha suits `from` should signal this hand ([] if it is not a bot now, or on a mão de ferro). */
  suitsOf(from: Seat): Suit[];
  /** Checked when a signal is due: whether it may still go out (same hand, `from` still a bot, `to` a connected human). */
  stillValid(from: Seat, to: Seat): boolean;
  send(to: Seat, from: Seat, suit: Suit): void;
}

/**
 * The bot partner's signals: at each deal, one signal per manilha a bot holds, spaced out, to its partner. Pending
 * signals belong to one hand only: a new deal or `cancel()` drops them.
 */
export class BotSignals {
  private pending: Array<() => void> = [];

  constructor(private readonly deps: BotSignalsDeps) {}

  /** Drops anything pending and schedules this hand's signals. */
  startHand(): void {
    this.cancel();
    const { scheduler, spacingMs } = this.deps;
    if (spacingMs <= 0) return;
    for (const from of SEATS) {
      this.deps.suitsOf(from).forEach((suit, i) => {
        this.pending.push(scheduler.setTimeout(() => this.fire(from, suit), spacingMs * (i + 1)));
      });
    }
  }

  cancel(): void {
    for (const cancel of this.pending) cancel();
    this.pending = [];
  }

  private fire(from: Seat, suit: Suit): void {
    const to = partnerOf(from);
    if (this.deps.stillValid(from, to)) this.deps.send(to, from, suit);
  }
}
