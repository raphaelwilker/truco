import type { Seat } from '@truco/engine';
import type { ChatMessage } from '@truco/protocol';
import { hasVisibleChar, stripUnsafe } from './Room';

/** Messages a room keeps (older ones are dropped). */
export const CHAT_HISTORY_SIZE = 50;
/** Longest chat text, in code points (an emoji counts as one). */
export const MAX_CHAT_TEXT = 200;

/** Chat text as stored and sent: unsafe characters removed, trimmed, something visible, at most MAX_CHAT_TEXT code points; null if not. */
export function cleanChatText(raw: string): string | null {
  const text = stripUnsafe(raw).trim();
  const length = Array.from(text).length;
  return !hasVisibleChar(text) || length > MAX_CHAT_TEXT ? null : text;
}

export interface ChatEntry {
  /** The sender's seat token; never leaves the server. */
  token: string;
  from: Seat;
  name: string;
  text: string;
  at: number;
}

/** A room's recent chat, in memory only, in the order it was said. */
export class ChatLog {
  private readonly entries: ChatEntry[] = [];

  constructor(private readonly max = CHAT_HISTORY_SIZE) {}

  add(entry: ChatEntry): void {
    this.entries.push({ ...entry });
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
  }

  /** Every kept message as `token`'s socket sees it (`mine` on its own), as fresh copies. */
  viewFor(token: string): ChatMessage[] {
    return this.entries.map((e) => toChatMessage(e, token));
  }
}

/** The message as sent to the holder of `token`; built field by field so the sender's token never goes out. */
export function toChatMessage(entry: ChatEntry, token: string): ChatMessage {
  return { from: entry.from, name: entry.name, text: entry.text, at: entry.at, mine: entry.token === token };
}
