import type { ChatMessage } from '@truco/protocol';
import { Listeners } from './listeners';

/** How many chat lines are kept (the server keeps as many). */
export const CHAT_HISTORY_LIMIT = 50;

/**
 * The room chat as this player sees it: the latest messages, how many arrived from others while the chat was
 * closed, and whether it is open. One per session, so it survives scene changes (lobby, table, end, rematch).
 */
export class ChatState {
  readonly messages: ChatMessage[] = [];
  unread = 0;
  open = false;
  private readonly changes = new Listeners<void>('ChatState');

  /** The room's recent chat (after entering or rejoining): replaces the list; never counted as unread. */
  setHistory(messages: ChatMessage[]): void {
    this.messages.splice(0, this.messages.length, ...messages);
    this.keepNewest();
    this.changes.emit();
  }

  /** A new line: counted as unread only when someone else sent it and the chat is closed. */
  receive(m: ChatMessage): void {
    this.messages.push(m);
    this.keepNewest();
    if (!m.mine && !this.open) this.unread++;
    this.changes.emit();
  }

  /** Opening the chat marks everything as read. */
  setOpen(open: boolean): void {
    this.open = open;
    if (open) this.unread = 0;
    this.changes.emit();
  }

  /** Out of the room: nothing kept. */
  clear(): void {
    this.messages.length = 0;
    this.unread = 0;
    this.open = false;
    this.changes.emit();
  }

  onChange(cb: () => void): () => void {
    return this.changes.add(cb);
  }

  /** Drops the oldest messages beyond CHAT_HISTORY_LIMIT. */
  private keepNewest(): void {
    const extra = this.messages.length - CHAT_HISTORY_LIMIT;
    if (extra > 0) this.messages.splice(0, extra);
  }
}
