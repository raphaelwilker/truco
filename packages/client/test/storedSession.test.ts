import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSession, loadSession, saveSession } from '../src/network/storedSession';

function memoryStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe('storedSession', () => {
  it('saves, loads and clears under truco.session', () => {
    const store = memoryStorage();
    expect(loadSession()).toBeNull();
    saveSession({ code: 'BCDF', token: 't', name: 'Ana' });
    expect(store.has('truco.session')).toBe(true);
    expect(loadSession()).toEqual({ code: 'BCDF', token: 't', name: 'Ana' });
    clearSession();
    expect(loadSession()).toBeNull();
  });

  it('returns null for malformed data', () => {
    const store = memoryStorage();
    store.set('truco.session', '{not json');
    expect(loadSession()).toBeNull();
    store.set('truco.session', JSON.stringify({ code: 'BCDF', token: 5, name: 'x' }));
    expect(loadSession()).toBeNull();
  });

  it('never throws when localStorage is missing or throws', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(loadSession()).toBeNull();
    expect(() => saveSession({ code: 'A', token: 'b', name: 'c' })).not.toThrow();
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    });
    expect(loadSession()).toBeNull();
    expect(() => saveSession({ code: 'A', token: 'b', name: 'c' })).not.toThrow();
    expect(() => clearSession()).not.toThrow();
  });
});

describe('normalizeRoomCode', () => {
  it('trims and upper-cases', async () => {
    const { normalizeRoomCode } = await import('../src/network/roomCode');
    expect(normalizeRoomCode('  bcdf ')).toBe('BCDF');
  });
});
