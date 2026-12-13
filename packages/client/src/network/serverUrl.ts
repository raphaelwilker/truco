const DEFAULT_SERVER_URL = 'http://localhost:3001';

/** Game server address: `VITE_SERVER_URL` at build time, `http://localhost:3001` otherwise (dev). */
export function serverUrl(): string {
  const url = import.meta.env.VITE_SERVER_URL?.trim();
  return url ? url : DEFAULT_SERVER_URL;
}
