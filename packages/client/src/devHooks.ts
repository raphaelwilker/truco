/** Read-only hooks on `window` for the browser checks (Playwright); every function here is a no-op outside DEV. */
type DevWindow = Record<string, unknown>;

/** Puts `value` on `window[key]` (dev builds only). */
export function devExpose(key: string, value: unknown): void {
  if (!import.meta.env.DEV) return;
  (window as unknown as DevWindow)[key] = value;
}

/** Adds one to the number on `window[key]` (dev builds only). */
export function devCount(key: string): void {
  if (!import.meta.env.DEV) return;
  const w = window as unknown as DevWindow;
  w[key] = (typeof w[key] === 'number' ? (w[key] as number) : 0) + 1;
}

/** Records the scene on screen in `window.__trucoScene` (dev builds only). */
export function markScene(name: string): void {
  devExpose('__trucoScene', name);
}

/** Appends `entry` to a debug log (dev builds only; production keeps the log empty). */
export function devLog<T>(log: T[], entry: T): void {
  if (import.meta.env.DEV) log.push(entry);
}
