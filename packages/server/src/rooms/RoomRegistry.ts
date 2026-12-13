import type { Ack } from '@truco/protocol';
import { SERVER_FULL } from '../messages';
import { Room } from './Room';

export interface RoomRegistryDeps {
  randomCode: () => string;
  now: () => number;
  ttlMs: number;
  /** Most rooms held at once; DEFAULT_MAX_ROOMS when omitted. */
  maxRooms?: number;
}

export const DEFAULT_MAX_ROOMS = 500;
/** Random codes tried before giving up, so a crowded code space can never spin forever. */
const MAX_CODE_ATTEMPTS = 50;

const normalizeCode = (code: string): string => String(code).toUpperCase();

export class RoomRegistry {
  private rooms = new Map<string, Room>();

  constructor(private deps: RoomRegistryDeps) {}

  get size(): number {
    return this.rooms.size;
  }

  create(): Ack<{ room: Room }> {
    if (this.rooms.size >= (this.deps.maxRooms ?? DEFAULT_MAX_ROOMS)) return { ok: false, reason: SERVER_FULL };
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      const code = this.deps.randomCode();
      if (this.rooms.has(code)) continue;
      const room = new Room(code, this.deps.now);
      this.rooms.set(code, room);
      return { ok: true, room };
    }
    return { ok: false, reason: SERVER_FULL };
  }

  get(code: string): Room | undefined {
    return this.rooms.get(normalizeCode(code));
  }

  delete(code: string): void {
    this.rooms.delete(normalizeCode(code));
  }

  sweep(): string[] {
    const removed: string[] = [];
    const now = this.deps.now();
    for (const [code, room] of this.rooms) {
      const since = room.idleSinceMs();
      if (since !== null && now - since > this.deps.ttlMs) {
        this.rooms.delete(code);
        removed.push(code);
      }
    }
    return removed;
  }
}
