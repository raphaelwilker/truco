import { describe, expect, it } from 'vitest';
import { normalizeName, Room, stripUnsafe } from '../src/rooms/Room';
import {
  DEFAULT_PLAYER_NAME,
  MATCH_ALREADY_STARTED,
  MATCH_NOT_OVER,
  ONLY_CREATOR_REMATCHES,
  ONLY_CREATOR_STARTS,
  ROOM_FULL,
} from '../src/messages';

function counter() {
  let n = 0;
  return () => `t${n++}`;
}

function joined(count: number) {
  const room = new Room('BCDF');
  const nt = counter();
  const toks: string[] = [];
  for (let i = 0; i < count; i++) {
    const r = room.join(`P${i}`, nt);
    if (!r.ok) throw new Error(r.reason);
    toks.push(r.token);
  }
  return { room, toks, nt };
}

describe('Room.join', () => {
  it('atribui assentos 0..3 em ordem e recusa o 5o', () => {
    const { room, nt } = joined(4);
    expect(room.snapshot().seats.map((s) => s.name)).toEqual(['P0', 'P1', 'P2', 'P3']);
    expect(room.join('X', nt)).toEqual({ ok: false, reason: ROOM_FULL });
  });
  it('seats em ordem e criador e assento 0', () => {
    const room = new Room('BCDF');
    const nt = counter();
    expect(room.join('A', nt)).toEqual({ ok: true, seat: 0, token: 't0' });
    expect(room.join('B', nt)).toEqual({ ok: true, seat: 1, token: 't1' });
    expect(room.snapshot().creatorSeat).toBe(0);
  });
  it('recusa entrada depois do inicio', () => {
    const { room, toks, nt } = joined(2);
    room.begin(toks[0]!);
    expect(room.join('X', nt)).toEqual({ ok: false, reason: MATCH_ALREADY_STARTED });
  });
  it('normaliza o nome', () => {
    const room = new Room('BCDF');
    const nt = counter();
    room.join('  ' + 'a'.repeat(30) + '  ', nt);
    room.join('   ', nt);
    const names = room.snapshot().seats.map((s) => s.name);
    expect(names[0]).toBe('a'.repeat(12));
    expect(names[1]).toBe(DEFAULT_PLAYER_NAME);
  });
  it('snapshot nunca vaza tokens', () => {
    const { room } = joined(2);
    expect(JSON.stringify(room.snapshot())).not.toMatch(/t0|t1/);
  });
});

describe('Room.begin', () => {
  it('so o criador inicia', () => {
    const { room, toks } = joined(2);
    expect(room.begin(toks[1]!)).toEqual({ ok: false, reason: ONLY_CREATOR_STARTS });
    expect(room.phase).toBe('lobby');
  });
  it('vagas vazias viram bot', () => {
    const { room, toks } = joined(2);
    expect(room.begin(toks[0]!)).toEqual({ ok: true });
    expect(room.phase).toBe('playing');
    expect(room.snapshot().seats.map((s) => s.kind)).toEqual(['human', 'human', 'bot', 'bot']);
  });
});

describe('Room.leaveLobby', () => {
  it('sobe quem vinha depois e o proximo assume o ultimo', () => {
    const { room, toks, nt } = joined(3);
    room.leaveLobby(toks[1]!);
    expect(room.seatOf(toks[2]!)).toBe(1);
    expect(room.seatOf(toks[0]!)).toBe(0);
    expect(room.seatOf(toks[1]!)).toBeNull();
    expect(room.snapshot().seats.map((s) => s.name)).toEqual(['P0', 'P2', '', '']);
    expect(room.join('N', nt)).toMatchObject({ seat: 2 });
  });
  it('criador saindo passa o papel ao assento 0 que sobrou', () => {
    const { room, toks } = joined(3);
    room.leaveLobby(toks[0]!);
    expect(room.creatorToken()).toBe(toks[1]);
    expect(room.snapshot().creatorSeat).toBe(0);
  });
});

describe('Room.restart / markConnected / isIdle', () => {
  it('restart so em finished e so pelo criador', () => {
    const { room, toks } = joined(2);
    room.begin(toks[0]!);
    expect(room.restart(toks[0]!)).toEqual({ ok: false, reason: MATCH_NOT_OVER });
    room.finish();
    expect(room.phase).toBe('finished');
    expect(room.restart(toks[1]!)).toEqual({ ok: false, reason: ONLY_CREATOR_REMATCHES });
    expect(room.restart(toks[0]!)).toEqual({ ok: true });
    expect(room.phase).toBe('playing');
  });
  it('markConnected com token desconhecido devolve null', () => {
    const { room, toks } = joined(2);
    expect(room.markConnected('nope', true)).toBeNull();
    expect(room.markConnected(toks[1]!, false)).toBe(1);
    expect(room.snapshot().seats[1]!.connected).toBe(false);
  });
  it('isIdle quando nenhum humano conectado', () => {
    const { room, toks } = joined(2);
    expect(room.isIdle()).toBe(false);
    room.markConnected(toks[0]!, false);
    room.markConnected(toks[1]!, false);
    expect(room.isIdle()).toBe(true);
  });
});

describe('normalizeName: caracteres de controle e corte por ponto de codigo', () => {
  it('remove caracteres de controle e quebras de linha', () => {
    expect(normalizeName('Ana\nMaria\t\u0000')).toBe('AnaMaria');
    expect(normalizeName('‮evil')).toBe('evil');
    expect(normalizeName('\r\n ')).toBe(DEFAULT_PLAYER_NAME);
  });
  it('corta em 12 caracteres sem partir pares substitutos', () => {
    const name = normalizeName('a'.repeat(11) + '😀😀');
    expect(name).toBe('a'.repeat(11) + '😀');
    expect(Array.from(normalizeName('😀'.repeat(20)))).toHaveLength(12);
    expect(normalizeName('😀'.repeat(20))).not.toMatch(/[\uD800-\uDBFF]$/);
  });
});

describe('criador = menor assento humano conectado', () => {
  it('criador desconectado na partida passa o papel ao proximo humano conectado', () => {
    const { room, toks } = joined(3);
    room.begin(toks[0]!);
    room.markConnected(toks[0]!, false);
    expect(room.snapshot().creatorSeat).toBe(1);
    expect(room.creatorToken()).toBe(toks[1]);
    room.finish();
    expect(room.restart(toks[0]!)).toEqual({ ok: false, reason: ONLY_CREATOR_REMATCHES });
    expect(room.restart(toks[1]!)).toEqual({ ok: true });
  });
  it('sem humano conectado, o menor assento humano', () => {
    const { room, toks } = joined(2);
    room.begin(toks[0]!);
    room.markConnected(toks[0]!, false);
    room.markConnected(toks[1]!, false);
    expect(room.snapshot().creatorSeat).toBe(0);
    room.markConnected(toks[1]!, true);
    expect(room.snapshot().creatorSeat).toBe(1);
    room.markConnected(toks[0]!, true);
    expect(room.snapshot().creatorSeat).toBe(0);
  });
  it('hasHumans', () => {
    const { room, toks } = joined(1);
    expect(room.hasHumans()).toBe(true);
    room.leaveLobby(toks[0]!);
    expect(room.hasHumans()).toBe(false);
  });
});

describe('stripUnsafe', () => {
  it('remove controle, separadores de linha, bidi e demais caracteres de formato', () => {
    expect(stripUnsafe('a\u0007\n\u2028\u202E\u2066b\u200E\u200F\u061C\u200B\uFEFF\u2060c')).toBe('abc');
    expect(normalizeName('\u200B\u200E')).toBe(DEFAULT_PLAYER_NAME);
  });
  it('mantem ZWJ e tags de emoji; nome so de invisiveis vira o padrao', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    expect(stripUnsafe(family)).toBe(family);
    expect(stripUnsafe('\u{1F3F4}\u{E0067}\u{E007F}')).toBe('\u{1F3F4}\u{E0067}\u{E007F}');
    expect(normalizeName(`Ana ${family}`)).toBe(`Ana ${family}`);
    expect(normalizeName('\u200D\u200D')).toBe(DEFAULT_PLAYER_NAME);
    expect(normalizeName(' \u200D \u{E0067} ')).toBe(DEFAULT_PLAYER_NAME);
  });
});

describe('Room.seatName', () => {
  it('nome do assento, ou vazio se nao ha ninguem', () => {
    const { room } = joined(2);
    expect(room.seatName(1)).toBe('P1');
    expect(room.seatName(3)).toBe('');
  });
});
