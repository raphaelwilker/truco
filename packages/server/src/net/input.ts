import { fieldTooLong, INVALID_MESSAGE, invalidField } from '../messages';

/** Longest raw strings accepted from a client (names are cut to 12 characters later). */
export const MAX_NAME_INPUT = 100;
export const MAX_CODE_INPUT = 16;
export const MAX_TOKEN_INPUT = 100;
/** Chat text is cut down to its own limit (200 characters) after cleaning. */
export const MAX_CHAT_INPUT = 1000;

/** Rejected client input; its message goes back to the client as the ack reason. */
export class BadInput extends Error {}

const isObject = (p: unknown): p is Record<string, unknown> => typeof p === 'object' && p !== null && !Array.isArray(p);

/** The payload as a plain object, or BadInput. */
export function requireObject(p: unknown): Record<string, unknown> {
  if (!isObject(p)) throw new BadInput(INVALID_MESSAGE);
  return p;
}

/** `p[key]` as a string of at most `max` characters, or BadInput naming the field by `label`. */
export function requireString(p: Record<string, unknown>, key: string, max: number, label: string): string {
  const v = p[key];
  if (typeof v !== 'string') throw new BadInput(invalidField(label));
  if (v.length > max) throw new BadInput(fieldTooLong(label));
  return v;
}
