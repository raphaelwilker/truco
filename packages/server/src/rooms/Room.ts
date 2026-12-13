import type { Seat } from '@truco/engine';
import type { RoomSnapshot } from '@truco/protocol';

interface Slot {
  name: string;
  token: string;
  kind: 'human' | 'bot';
  connected: boolean;
}

const SEATS: Seat[] = [0, 1, 2, 3];
const MAX_NAME = 12;

export function normalizeName(raw: string): string {
  const name = String(raw ?? '').trim().slice(0, MAX_NAME).trim();
  return name === '' ? 'Jogador' : name;
}

export class Room {
  phase: RoomSnapshot['phase'] = 'lobby';
  private slots: (Slot | null)[] = [null, null, null, null];
  private idleSince: number;

  constructor(readonly code: string, private now: () => number = Date.now) {
    this.idleSince = now();
  }

  /** Instante em que a sala ficou sem humano conectado (ou null se tem alguém). */
  idleSinceMs(): number | null {
    return this.isIdle() ? this.idleSince : null;
  }

  private touch(wasIdle: boolean): void {
    if (!wasIdle && this.isIdle()) this.idleSince = this.now();
  }

  private findSlot(token: string): number {
    return this.slots.findIndex((s) => s !== null && s.kind === 'human' && s.token === token);
  }

  private creatorSeat(): Seat {
    const i = this.slots.findIndex((s) => s !== null && s.kind === 'human');
    return (i === -1 ? 0 : i) as Seat;
  }

  snapshot(): RoomSnapshot {
    return {
      code: this.code,
      phase: this.phase,
      creatorSeat: this.creatorSeat(),
      seats: SEATS.map((seat) => {
        const s = this.slots[seat];
        if (!s) return { seat, name: '', kind: 'empty' as const, connected: false };
        return { seat, name: s.name, kind: s.kind, connected: s.kind === 'human' && s.connected };
      }),
    };
  }

  join(name: string, newToken: () => string): { seat: Seat; token: string } | { error: string } {
    if (this.phase !== 'lobby') return { error: 'A partida já começou.' };
    const i = this.slots.findIndex((s) => s === null);
    if (i === -1) return { error: 'A sala está cheia.' };
    const wasIdle = this.isIdle();
    const token = newToken();
    this.slots[i] = { name: normalizeName(name), token, kind: 'human', connected: true };
    if (wasIdle) this.idleSince = this.now();
    return { seat: i as Seat, token };
  }

  leaveLobby(token: string): void {
    if (this.phase !== 'lobby') return;
    const i = this.findSlot(token);
    if (i === -1) return;
    const wasIdle = this.isIdle();
    this.slots.splice(i, 1);
    this.slots.push(null);
    this.touch(wasIdle);
  }

  markConnected(token: string, connected: boolean): Seat | null {
    const i = this.findSlot(token);
    if (i === -1) return null;
    const wasIdle = this.isIdle();
    this.slots[i]!.connected = connected;
    if (connected && wasIdle) this.idleSince = this.now();
    this.touch(wasIdle);
    return i as Seat;
  }

  seatOf(token: string): Seat | null {
    const i = this.findSlot(token);
    return i === -1 ? null : (i as Seat);
  }

  creatorToken(): string | null {
    const i = this.slots.findIndex((s) => s !== null && s.kind === 'human');
    return i === -1 ? null : this.slots[i]!.token;
  }

  begin(token: string): { ok: true } | { error: string } {
    if (this.phase !== 'lobby') return { error: 'A partida já começou.' };
    if (token !== this.creatorToken() || this.findSlot(token) === -1) {
      return { error: 'Só quem criou a sala pode iniciar.' };
    }
    for (let i = 0; i < 4; i++) {
      if (this.slots[i] === null) {
        this.slots[i] = { name: `Bot ${i + 1}`, token: '', kind: 'bot', connected: false };
      }
    }
    this.phase = 'playing';
    return { ok: true };
  }

  finish(): void {
    if (this.phase === 'playing') this.phase = 'finished';
  }

  restart(token: string): { ok: true } | { error: string } {
    if (this.phase !== 'finished') return { error: 'A partida ainda não terminou.' };
    if (token !== this.creatorToken()) return { error: 'Só quem criou a sala pode jogar de novo.' };
    this.phase = 'playing';
    return { ok: true };
  }

  isIdle(): boolean {
    return !this.slots.some((s) => s !== null && s.kind === 'human' && s.connected);
  }
}
