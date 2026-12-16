import { SEAT_COUNT, SEATS, type Seat } from '@truco/engine';
import type { Ack, RoomSnapshot } from '@truco/protocol';
import {
  DEFAULT_PLAYER_NAME,
  MATCH_ALREADY_STARTED,
  MATCH_NOT_OVER,
  ONLY_CREATOR_REMATCHES,
  ONLY_CREATOR_STARTS,
  ROOM_FULL,
} from '../messages';

interface Slot {
  name: string;
  token: string;
  kind: 'human' | 'bot';
  connected: boolean;
}

const MAX_NAME = 12;

/**
 * Control characters, line/paragraph separators and format characters (\p{Cf}): bidi marks, overrides and isolates
 * (text-direction spoofing), zero-width characters and the BOM. The zero-width joiner and the tag characters stay:
 * they hold emoji sequences together (family emoji, rainbow and England flags).
 */
const UNSAFE_CHARS = /[\p{Cc}\u2028\u2029]|(?![\u200D\u{E0020}-\u{E007F}])\p{Cf}/gu;
/** Any character that shows: not whitespace, control or format (which leaves the kept joiner and tags out). */
const VISIBLE_CHAR = /[^\p{White_Space}\p{Cc}\p{Cf}]/u;

/** `raw` without control, line-separator and format characters (names and chat text). */
export function stripUnsafe(raw: string): string {
  return String(raw ?? '').replace(UNSAFE_CHARS, '');
}

/** Whether `text` has at least one character that shows (so it is not blank or only invisible joiners and tags). */
export function hasVisibleChar(text: string): boolean {
  return VISIBLE_CHAR.test(text);
}

export function normalizeName(raw: string): string {
  const clean = stripUnsafe(raw).trim();
  // Array.from counts code points, so a surrogate pair (emoji) is never split by the cut.
  const name = Array.from(clean).slice(0, MAX_NAME).join('').trim();
  return hasVisibleChar(name) ? name : DEFAULT_PLAYER_NAME;
}

const botName = (index: number): string => `Bot ${index + 1}`;

export class Room {
  private _phase: RoomSnapshot['phase'] = 'lobby';
  private slots: (Slot | null)[] = SEATS.map(() => null);
  private idleSince: number;

  constructor(readonly code: string, private now: () => number = Date.now) {
    this.idleSince = now();
  }

  get phase(): RoomSnapshot['phase'] {
    return this._phase;
  }

  /** When the room was left without a connected human (or null while someone is connected). */
  idleSinceMs(): number | null {
    return this.isIdle() ? this.idleSince : null;
  }

  private markIdleStartIfNowIdle(wasIdle: boolean): void {
    if (!wasIdle && this.isIdle()) this.idleSince = this.now();
  }

  private findSlot(token: string): number {
    return this.slots.findIndex((s) => s !== null && s.kind === 'human' && s.token === token);
  }

  /** The creator role: the lowest connected human seat, or the lowest human seat if none is connected. */
  private creatorIndex(): number {
    const connected = this.slots.findIndex((s) => s !== null && s.kind === 'human' && s.connected);
    return connected !== -1 ? connected : this.slots.findIndex((s) => s !== null && s.kind === 'human');
  }

  private creatorSeat(): Seat {
    const i = this.creatorIndex();
    return (i === -1 ? 0 : i) as Seat;
  }

  /** Whether any human still holds a seat (connected or not). */
  hasHumans(): boolean {
    return this.slots.some((s) => s !== null && s.kind === 'human');
  }

  snapshot(): RoomSnapshot {
    return {
      code: this.code,
      phase: this._phase,
      creatorSeat: this.creatorSeat(),
      seats: SEATS.map((seat) => {
        const s = this.slots[seat];
        if (!s) return { seat, name: '', kind: 'empty' as const, connected: false };
        return { seat, name: s.name, kind: s.kind, connected: s.kind === 'human' && s.connected };
      }),
    };
  }

  join(name: string, newToken: () => string): Ack<{ seat: Seat; token: string }> {
    if (this._phase !== 'lobby') return { ok: false, reason: MATCH_ALREADY_STARTED };
    const i = this.slots.findIndex((s) => s === null);
    if (i === -1) return { ok: false, reason: ROOM_FULL };
    const token = newToken();
    this.slots[i] = { name: normalizeName(name), token, kind: 'human', connected: true };
    return { ok: true, seat: i as Seat, token };
  }

  leaveLobby(token: string): void {
    if (this._phase !== 'lobby') return;
    const i = this.findSlot(token);
    if (i === -1) return;
    const wasIdle = this.isIdle();
    this.slots.splice(i, 1);
    this.slots.push(null);
    this.markIdleStartIfNowIdle(wasIdle);
  }

  markConnected(token: string, connected: boolean): Seat | null {
    const i = this.findSlot(token);
    if (i === -1) return null;
    const wasIdle = this.isIdle();
    this.slots[i]!.connected = connected;
    this.markIdleStartIfNowIdle(wasIdle);
    return i as Seat;
  }

  /** The name shown for `seat` ('' when empty). */
  seatName(seat: Seat): string {
    return this.slots[seat]?.name ?? '';
  }

  seatOf(token: string): Seat | null {
    const i = this.findSlot(token);
    return i === -1 ? null : (i as Seat);
  }

  creatorToken(): string | null {
    const i = this.creatorIndex();
    return i === -1 ? null : this.slots[i]!.token;
  }

  begin(token: string): Ack {
    if (this._phase !== 'lobby') return { ok: false, reason: MATCH_ALREADY_STARTED };
    if (token !== this.creatorToken() || this.findSlot(token) === -1) return { ok: false, reason: ONLY_CREATOR_STARTS };
    for (let i = 0; i < SEAT_COUNT; i++) {
      if (this.slots[i] === null) this.slots[i] = { name: botName(i), token: '', kind: 'bot', connected: false };
    }
    this._phase = 'playing';
    return { ok: true };
  }

  finish(): void {
    if (this._phase === 'playing') this._phase = 'finished';
  }

  restart(token: string): Ack {
    if (this._phase !== 'finished') return { ok: false, reason: MATCH_NOT_OVER };
    if (token !== this.creatorToken()) return { ok: false, reason: ONLY_CREATOR_REMATCHES };
    this._phase = 'playing';
    return { ok: true };
  }

  isIdle(): boolean {
    return !this.slots.some((s) => s !== null && s.kind === 'human' && s.connected);
  }
}
