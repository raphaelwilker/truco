import { vi } from 'vitest';
import { createMatch, viewFor, type Seat } from '@truco/engine';
import type { GameUpdate } from '@truco/protocol';
import { NetworkSession } from '../src/network/NetworkSession';
import type { NetworkTransport } from '../src/network/NetworkTransport';
import { FakeSocket } from './fakeSocket';

/** Replaces `localStorage` with an in-memory one (undo with `vi.unstubAllGlobals()`); returns its backing map. */
export function memoryStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  return store;
}

/** A real update as the server sends it to `seat`. */
export function serverUpdate(seat: Seat = 0, seed = 1): GameUpdate {
  return { view: viewFor(createMatch({ seed }).state, seat), events: [] };
}

/** A session connected on a fake socket. */
export async function connectedSession(): Promise<{ socket: FakeSocket; session: NetworkSession }> {
  const socket = new FakeSocket();
  const session = new NetworkSession({ socketFactory: () => socket });
  await session.connect();
  return { socket, session };
}

/** A started transport of `session`, with every update it delivers collected in `got`. */
export function startedTransport(session: NetworkSession): { t: NetworkTransport; got: GameUpdate[] } {
  const t = session.transport();
  const got: GameUpdate[] = [];
  t.onUpdate((u) => got.push(u));
  t.start();
  return { t, got };
}
