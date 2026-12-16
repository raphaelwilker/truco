/** The server's chat limit, in code points (an emoji counts as one). */
export const CHAT_MAX_CHARS = 200;

/** `text` cut to at most `max` code points (never splitting a surrogate pair). */
export function capCodePoints(text: string, max: number): string {
  const points = Array.from(text);
  return points.length <= max ? text : points.slice(0, max).join('');
}
