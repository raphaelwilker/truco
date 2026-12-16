import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@truco/protocol';
import { CHAT_HISTORY_LIMIT, ChatState } from '../src/network/ChatState';

const msg = (text: string, mine = false): ChatMessage => ({ from: 1, name: 'Bia', text, at: 0, mine });

describe('ChatState unread count', () => {
  it('counts messages from other people', () => {
    const c = new ChatState();
    c.receive(msg('oi'));
    c.receive(msg('tudo bem?'));
    expect(c.unread).toBe(2);
    expect(c.messages.map((m) => m.text)).toEqual(['oi', 'tudo bem?']);
  });

  it('does not count own messages', () => {
    const c = new ChatState();
    c.receive(msg('eu', true));
    expect(c.unread).toBe(0);
    expect(c.messages).toHaveLength(1);
  });

  it('does not count while open, and opening zeroes it', () => {
    const c = new ChatState();
    c.receive(msg('a'));
    c.receive(msg('b'));
    c.setOpen(true);
    expect(c.unread).toBe(0);
    expect(c.open).toBe(true);
    c.receive(msg('c'));
    expect(c.unread).toBe(0);
    c.setOpen(false);
    c.receive(msg('d'));
    expect(c.unread).toBe(1);
  });

  it('history replaces the messages without changing the unread count', () => {
    const c = new ChatState();
    c.receive(msg('antes'));
    c.setHistory([msg('h1'), msg('h2'), msg('h3')]);
    expect(c.unread).toBe(1);
    expect(c.messages.map((m) => m.text)).toEqual(['h1', 'h2', 'h3']);
  });

  it('keeps 50 messages, as the server', () => {
    expect(CHAT_HISTORY_LIMIT).toBe(50);
  });

  it('keeps only the newest messages', () => {
    const c = new ChatState();
    for (let i = 0; i < CHAT_HISTORY_LIMIT + 5; i++) c.receive(msg(`m${i}`));
    expect(c.messages).toHaveLength(CHAT_HISTORY_LIMIT);
    expect(c.messages[0]!.text).toBe('m5');
    expect(c.messages.at(-1)!.text).toBe(`m${CHAT_HISTORY_LIMIT + 4}`);
    c.setHistory(Array.from({ length: CHAT_HISTORY_LIMIT + 10 }, (_, i) => msg(`h${i}`)));
    expect(c.messages).toHaveLength(CHAT_HISTORY_LIMIT);
    expect(c.messages[0]!.text).toBe('h10');
  });

  it('clear empties messages, unread and open', () => {
    const c = new ChatState();
    c.receive(msg('a'));
    c.setOpen(true);
    c.receive(msg('b'));
    c.setOpen(false);
    c.receive(msg('c'));
    c.clear();
    expect(c.messages).toEqual([]);
    expect(c.unread).toBe(0);
    expect(c.open).toBe(false);
  });

  it('onChange fires on every change until unsubscribed', () => {
    const c = new ChatState();
    let calls = 0;
    const off = c.onChange(() => calls++);
    c.receive(msg('a'));
    c.receive(msg('eu', true));
    c.setHistory([msg('h')]);
    c.setOpen(true);
    c.setOpen(false);
    c.clear();
    expect(calls).toBe(6);
    off();
    c.receive(msg('b'));
    expect(calls).toBe(6);
  });
});
