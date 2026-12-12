/** Presentation-only clamp: the engine score can pass 12 (11 + 3), the screen never shows more. */
export function displayScore(n: number): number {
  return Math.min(12, n);
}
