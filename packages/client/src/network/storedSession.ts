/** The online seat this browser holds, kept so a reload can `rejoin` with the secret token. */
export interface StoredSession {
  code: string;
  token: string;
  name: string;
}

const KEY = 'truco.session';

export function loadSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const s: unknown = JSON.parse(raw);
    if (typeof s !== 'object' || s === null) return null;
    const { code, token, name } = s as Record<string, unknown>;
    if (typeof code !== 'string' || typeof token !== 'string' || typeof name !== 'string') return null;
    return { code, token, name };
  } catch {
    return null;
  }
}

export function saveSession(s: StoredSession): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code: s.code, token: s.token, name: s.name }));
  } catch {
    // storage unavailable (private mode, quota): the session just won't survive a reload
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
