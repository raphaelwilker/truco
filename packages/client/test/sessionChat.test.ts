import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage, SignalMessage } from '@truco/protocol';
import { NetworkSession } from '../src/network/NetworkSession';
import { FakeSocket } from './fakeSocket';
import { memoryStorage } from './helpers';

const msg = (text: string, mine = false): ChatMessage => ({ from: 1, name: 'Bia', text, at: 1, mine });

/** A session that created room BCDF on a fake socket. */
async function inRoom(): Promise<{ socket: FakeSocket; session: NetworkSession }> {
  const socket = new FakeSocket();
  const session = new NetworkSession({ socketFactory: () => socket });
  await session.connect();
  const created = session.createRoom('Ana');
  socket.lastAck('createRoom')({ ok: true, code: 'BCDF', token: 'tok', seat: 0 });
  await created;
  return { socket, session };
}

beforeEach(() => {
  memoryStorage();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('NetworkSession chat', () => {
  it('a chat message from the server lands in session.chat and counts as unread', async () => {
    const { socket, session } = await inRoom();
    socket.fire('chat', msg('oi'));
    expect(session.chat.messages.map((m) => m.text)).toEqual(['oi']);
    expect(session.chat.unread).toBe(1);
  });

  it('chatHistory replaces the messages and is not unread', async () => {
    const { socket, session } = await inRoom();
    socket.fire('chatHistory', [msg('a'), msg('b')]);
    expect(session.chat.messages.map((m) => m.text)).toEqual(['a', 'b']);
    expect(session.chat.unread).toBe(0);
  });

  it('sendChat emits chat {text} and resolves with the ack', async () => {
    const { socket, session } = await inRoom();
    const sent = session.sendChat('oi');
    expect(socket.emitted.at(-1)?.event).toBe('chat');
    expect(socket.emitted.at(-1)?.args[0]).toEqual({ text: 'oi' });
    socket.lastAck('chat')({ ok: false, reason: 'calma', code: 'CHAT_TOO_FAST' });
    await expect(sent).resolves.toEqual({ ok: false, reason: 'calma', code: 'CHAT_TOO_FAST' });
  });

  it('leave() empties the chat', async () => {
    const { socket, session } = await inRoom();
    socket.fire('chat', msg('oi'));
    session.chat.setOpen(true);
    session.leave();
    expect(session.chat.messages).toEqual([]);
    expect(session.chat.unread).toBe(0);
    expect(session.chat.open).toBe(false);
  });

  it('the chat object stays the same for the whole session', async () => {
    const { socket, session } = await inRoom();
    const chat = session.chat;
    socket.fire('chat', msg('oi'));
    expect(session.chat).toBe(chat);
  });
});

describe('NetworkSession signals', () => {
  it('sendSignal emits signal {suit} and resolves with the ack', async () => {
    const { socket, session } = await inRoom();
    const sent = session.sendSignal('hearts');
    expect(socket.emitted.at(-1)?.event).toBe('signal');
    expect(socket.emitted.at(-1)?.args[0]).toEqual({ suit: 'hearts' });
    socket.lastAck('signal')({ ok: true });
    await expect(sent).resolves.toEqual({ ok: true });
  });

  it('a signal from the server reaches onSignal listeners until they unsubscribe', async () => {
    const { socket, session } = await inRoom();
    const got: SignalMessage[] = [];
    const off = session.onSignal((m) => got.push(m));
    socket.fire('signal', { from: 2, suit: 'clubs' });
    off();
    socket.fire('signal', { from: 2, suit: 'spades' });
    expect(got).toEqual([{ from: 2, suit: 'clubs' }]);
  });
});
