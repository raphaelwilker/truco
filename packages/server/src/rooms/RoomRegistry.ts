import { Room } from './Room';

export interface RoomRegistryDeps {
  randomCode: () => string;
  now: () => number;
  ttlMs: number;
}

export class RoomRegistry {
  private rooms = new Map<string, Room>();

  constructor(private deps: RoomRegistryDeps) {}

  create(): Room {
    let code = this.deps.randomCode();
    while (this.rooms.has(code)) code = this.deps.randomCode();
    const room = new Room(code, this.deps.now);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(String(code).toUpperCase());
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
