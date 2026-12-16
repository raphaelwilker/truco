import { describe, expect, it } from 'vitest';
import { SEAT_COUNT } from '@truco/engine';
import { CHAT_TOO_FAST, INVALID_TEXT, NOT_IN_ROOM, ROOM_GONE } from '../src/messages';
import {
  autoPlay,
  connect,
  fail,
  FULL_MATCH_TEST_TIMEOUT_MS,
  MATCH_TIMEOUT_MS,
  ok,
  lastState,
  lastView,
  roomWith,
  startServer,
  testClock,
  waitFor,
  type Client,
} from './socketHarness';

/** Just past the one-second chat window. */
const CHAT_WINDOW_PASSED_MS = 1001;
const MAX_CHAT_LENGTH = 200;

describe('chat da sala', () => {
  it('no lobby chega a todos com mine so no remetente; ack ok; nenhum token vaza', async () => {
    const server = startServer();
    const { clients: cs, acks } = await roomWith(server.port, SEAT_COUNT - 1);
    const [a] = cs as [Client];
    expect(await a.emit('chat', { text: 'oi pessoal' })).toEqual(ok);
    for (const c of cs) await waitFor(() => c.chats.length === 1);
    cs.forEach((c, i) => {
      expect(c.chats[0]).toMatchObject({ from: 0, name: 'Ana', text: 'oi pessoal', mine: i === 0 });
      expect(typeof c.chats[0]!.at).toBe('number');
    });
    const tokens = acks.map((x) => x.token!);
    for (const c of cs) for (const msg of c.raw) for (const t of tokens) expect(msg).not.toContain(t);
  });

  it('funciona com partida em andamento e depois do fim', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { clients: cs } = await roomWith(server.port, 0);
    const [a] = cs as [Client];
    autoPlay(a);
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => a.updates.length > 0);
    expect(await a.emit('chat', { text: 'durante' })).toEqual(ok);
    await waitFor(() => lastState(a)?.phase === 'finished' && lastView(a)?.phase === 'matchOver', MATCH_TIMEOUT_MS);
    clock.advance(CHAT_WINDOW_PASSED_MS);
    expect(await a.emit('chat', { text: 'depois' })).toEqual(ok);
    await waitFor(() => a.chats.length === 2);
    expect(a.chats.map((m) => m.text)).toEqual(['durante', 'depois']);
  }, FULL_MATCH_TEST_TIMEOUT_MS);

  it('texto vazio e recusado; 200 caracteres (inclusive 200 emoji) passam; 201 nao', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { clients: cs } = await roomWith(server.port, 0);
    const [a] = cs as [Client];
    expect(await a.emit('chat', { text: '' })).toEqual(fail(INVALID_TEXT));
    expect(await a.emit('chat', { text: '   ' })).toEqual(fail(INVALID_TEXT));
    expect(await a.emit('chat', { text: 'x'.repeat(MAX_CHAT_LENGTH + 1) })).toEqual(fail(INVALID_TEXT));
    expect(await a.emit('chat', { text: '😛'.repeat(MAX_CHAT_LENGTH + 1) })).toEqual(fail(INVALID_TEXT));
    expect(await a.emit('chat', { text: 'x'.repeat(MAX_CHAT_LENGTH) })).toEqual(ok);
    clock.advance(CHAT_WINDOW_PASSED_MS);
    expect(await a.emit('chat', { text: `  ${'😛'.repeat(MAX_CHAT_LENGTH)}  ` })).toEqual(ok);
    await waitFor(() => a.chats.length === 2);
    expect(a.chats[1]!.text).toBe('😛'.repeat(MAX_CHAT_LENGTH));
  });

  it('payload malformado e recusado sem derrubar o socket', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 0);
    const [a] = cs as [Client];
    expect(await a.emit('chat', { text: 42 })).toEqual(fail(INVALID_TEXT));
    expect(await a.emit('chat', {})).toEqual(fail(INVALID_TEXT));
    expect(await a.emit('chat', { text: 'x'.repeat(5000) })).toEqual(fail(INVALID_TEXT));
    expect((await a.emit('chat', 'lixo')).ok).toBe(false);
    expect(await a.emit('chat', { text: 'segue' })).toEqual(ok);
  });

  it('remove controle e bidi; HTML chega literal', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect(await a.emit('chat', { text: 'a\u0007b‮c\nd⁦e' })).toEqual(ok);
    clock.advance(CHAT_WINDOW_PASSED_MS);
    expect(await a.emit('chat', { text: '<b>oi</b><script>x()</script>' })).toEqual(ok);
    clock.advance(CHAT_WINDOW_PASSED_MS);
    expect(await a.emit('chat', { text: '\u0007‮\n' })).toEqual(fail(INVALID_TEXT));
    await waitFor(() => b.chats.length === 2);
    expect(b.chats.map((m) => m.text)).toEqual(['abcde', '<b>oi</b><script>x()</script>']);
  });

  it('remove caracteres de formato (LRM, RLM, ALM, zero-width, BOM); so formato vira INVALID_TEXT', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect(await a.emit('chat', { text: 'a\u200Eb\u200Fc\u061Cd\u200Be\u200Cfg\uFEFFh\u2060i' })).toEqual(ok);
    clock.advance(CHAT_WINDOW_PASSED_MS);
    expect(await a.emit('chat', { text: '\u200E\u200F\u061C\u200B\u200C\u200D\uFEFF \u2060' })).toEqual(fail(INVALID_TEXT));
    await waitFor(() => b.chats.length === 1);
    expect(b.chats[0]!.text).toBe('abcdefghi');
  });

  it('emoji com ZWJ e com tags chegam inteiros; so ZWJ e outros invisiveis viram INVALID_TEXT', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    const rainbow = '\u{1F3F3}\uFE0F\u200D\u{1F308}';
    const england = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}';
    expect(await a.emit('chat', { text: `${family} ${rainbow} ${england}` })).toEqual(ok);
    clock.advance(CHAT_WINDOW_PASSED_MS);
    for (const text of ['\u200D\u200D', '\u200D \u200B', '\u{E0067}\u{E007F}']) {
      expect(await a.emit('chat', { text })).toEqual(fail(INVALID_TEXT));
    }
    await waitFor(() => b.chats.length === 1);
    expect(b.chats[0]!.text).toBe(`${family} ${rainbow} ${england}`);
  });

  it('sair e entrar de novo no lobby pela mesma conexao nao renova o limite', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { code, clients: cs } = await roomWith(server.port, 1);
    const [, b] = cs as [Client, Client];
    expect(await b.emit('chat', { text: 'um' })).toEqual(ok);
    for (let i = 0; i < 3; i++) {
      expect((await b.emit('leaveRoom')).ok).toBe(true);
      expect((await b.emit('joinRoom', { code, name: 'Bia' })).ok).toBe(true);
      expect(await b.emit('chat', { text: `de novo ${i}` })).toEqual(fail(CHAT_TOO_FAST));
    }
    clock.advance(CHAT_WINDOW_PASSED_MS);
    expect(await b.emit('chat', { text: 'agora sim' })).toEqual(ok);
  });

  it('1 mensagem por segundo por pessoa, mesmo trocando de socket; os outros nao sao afetados', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { code, clients: cs, acks } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect(await a.emit('chat', { text: 'um' })).toEqual(ok);
    expect(await a.emit('chat', { text: 'dois' })).toEqual(fail(CHAT_TOO_FAST));
    expect(await b.emit('chat', { text: 'eu posso' })).toEqual(ok);
    const again = await connect(server.port);
    expect(await again.emit('rejoin', { code, token: acks[0]!.token })).toEqual({ ok: true, seat: 0 });
    expect(await again.emit('chat', { text: 'tres' })).toEqual(fail(CHAT_TOO_FAST));
    clock.advance(CHAT_WINDOW_PASSED_MS);
    expect(await again.emit('chat', { text: 'quatro' })).toEqual(ok);
  });

  it('quem nao esta em sala recebe NOT_IN_ROOM', async () => {
    const server = startServer();
    const outside = await connect(server.port);
    expect(await outside.emit('chat', { text: 'oi' })).toEqual(fail(NOT_IN_ROOM));
  });

  it('createRoom, joinRoom e rejoin recebem o historico com mine correto', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { code, clients: cs, acks } = await roomWith(server.port, 0);
    const [a] = cs as [Client];
    await waitFor(() => a.histories.length === 1);
    expect(a.histories[0]).toEqual([]);
    expect(await a.emit('chat', { text: 'primeira' })).toEqual(ok);

    const b = await connect(server.port);
    expect((await b.emit('joinRoom', { code, name: 'Bia' })).ok).toBe(true);
    await waitFor(() => b.histories.length === 1);
    expect(b.histories[0]).toMatchObject([{ from: 0, name: 'Ana', text: 'primeira', mine: false }]);
    expect(await b.emit('chat', { text: 'segunda' })).toEqual(ok);

    const back = await connect(server.port);
    expect(await back.emit('rejoin', { code, token: acks[0]!.token })).toEqual({ ok: true, seat: 0 });
    await waitFor(() => back.histories.length === 1);
    expect(back.histories[0]!.map((m) => [m.text, m.mine])).toEqual([
      ['primeira', true],
      ['segunda', false],
    ]);
    const tokens = [acks[0]!.token!];
    for (const c of [a, b, back]) for (const msg of c.raw) for (const t of tokens) expect(msg).not.toContain(t);
  });

  it('revanche mantem o historico; sala removida leva o historico junto', async () => {
    const server = startServer();
    const { code, clients: cs, acks } = await roomWith(server.port, 0);
    const [a] = cs as [Client];
    autoPlay(a);
    expect(await a.emit('chat', { text: 'antes' })).toEqual(ok);
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => lastState(a)?.phase === 'finished', MATCH_TIMEOUT_MS);
    expect((await a.emit('rematch')).ok).toBe(true);
    await waitFor(() => lastState(a)?.phase === 'playing');

    const back = await connect(server.port);
    expect(await back.emit('rejoin', { code, token: acks[0]!.token })).toEqual({ ok: true, seat: 0 });
    await waitFor(() => back.histories.length === 1);
    expect(back.histories[0]!.map((m) => m.text)).toEqual(['antes']);

    // A lobby left without humans is dropped at once, chat log included.
    const lone = await connect(server.port);
    const created = await lone.emit('createRoom', { name: 'Solo' });
    expect(await lone.emit('chat', { text: 'some comigo' })).toEqual(ok);
    expect((await lone.emit('leaveRoom')).ok).toBe(true);
    const late = await connect(server.port);
    expect(await late.emit('rejoin', { code: created.code, token: created.token })).toEqual(fail(ROOM_GONE));
  }, FULL_MATCH_TEST_TIMEOUT_MS);
});
