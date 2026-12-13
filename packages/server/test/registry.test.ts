import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_ROOMS, RoomRegistry } from '../src/rooms/RoomRegistry';
import type { Room } from '../src/rooms/Room';
import { generateRoomCode } from '../src/rooms/roomCode';
import { SERVER_FULL } from '../src/messages';

function make() {
  let t = 0;
  let n = 0;
  const codes = ['ABCD', 'BCDF', 'CDFG'];
  const reg = new RoomRegistry({
    randomCode: () => codes[n++ % codes.length]!,
    now: () => t,
    ttlMs: 1000,
  });
  return { reg, setNow: (v: number) => (t = v) };
}

/** Creates a room, failing the test if the registry refuses. */
function createRoom(reg: RoomRegistry): Room {
  const r = reg.create();
  if (!r.ok) throw new Error(r.reason);
  return r.room;
}

function joinToken(room: Room, name: string, newToken: () => string): string {
  const j = room.join(name, newToken);
  if (!j.ok) throw new Error(j.reason);
  return j.token;
}

const counterCodes = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${n++}`;
};

describe('RoomRegistry', () => {
  it('get normaliza para maiusculas', () => {
    const { reg } = make();
    const room = createRoom(reg);
    expect(room.code).toBe('ABCD');
    expect(reg.get('abcd')).toBe(room);
    expect(reg.get('ZZZZ')).toBeUndefined();
  });
  it('create evita codigo repetido', () => {
    const { reg } = make();
    createRoom(reg);
    expect(createRoom(reg).code).toBe('BCDF');
  });
  it('sweep apaga ociosa por mais de ttl e mantem a conectada', () => {
    const { reg, setNow } = make();
    const a = createRoom(reg);
    const b = createRoom(reg);
    const nt = counterCodes('k');
    joinToken(a, 'A', nt);
    const tb = joinToken(b, 'B', nt);
    b.markConnected(tb, false);
    setNow(500);
    expect(reg.sweep()).toEqual([]);
    setNow(1001);
    expect(reg.sweep()).toEqual(['BCDF']);
    expect(reg.get('BCDF')).toBeUndefined();
    expect(reg.get('ABCD')).toBe(a);
  });
  it('conexao de volta reinicia a contagem', () => {
    const { reg, setNow } = make();
    const r = createRoom(reg);
    const token = joinToken(r, 'A', () => 'k');
    r.markConnected(token, false);
    setNow(900);
    r.markConnected(token, true);
    setNow(1500);
    r.markConnected(token, false);
    setNow(2000);
    expect(reg.sweep()).toEqual([]);
    setNow(2501);
    expect(reg.sweep()).toEqual(['ABCD']);
  });
});

describe('RoomRegistry: limites', () => {
  it('create desiste quando os codigos estao todos tomados e devolve servidor cheio', () => {
    const reg = new RoomRegistry({ randomCode: () => 'BBBB', now: () => 0, ttlMs: 1000 });
    expect(reg.create().ok).toBe(true);
    expect(reg.create()).toEqual({ ok: false, reason: SERVER_FULL });
  });
  it('respeita maxRooms injetado', () => {
    const small = new RoomRegistry({ randomCode: counterCodes('C'), now: () => 0, ttlMs: 1000, maxRooms: 2 });
    createRoom(small);
    createRoom(small);
    expect(small.create()).toEqual({ ok: false, reason: SERVER_FULL });
    expect(small.size).toBe(2);
  });
  it('usa DEFAULT_MAX_ROOMS sem maxRooms', () => {
    const big = new RoomRegistry({ randomCode: counterCodes('D'), now: () => 0, ttlMs: 1000 });
    for (let i = 0; i < DEFAULT_MAX_ROOMS; i++) createRoom(big);
    expect(big.create()).toEqual({ ok: false, reason: SERVER_FULL });
  });
  it('delete remove a sala (codigo sem diferenca de caixa) e libera vaga', () => {
    const reg = new RoomRegistry({ randomCode: counterCodes('E'), now: () => 0, ttlMs: 1000, maxRooms: 1 });
    const r = createRoom(reg);
    reg.delete(r.code.toLowerCase());
    expect(reg.get(r.code)).toBeUndefined();
    expect(reg.create().ok).toBe(true);
  });
});

describe('generateRoomCode', () => {
  it('4 letras do alfabeto sem vogais', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateRoomCode()).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
    }
  });
  it('usa o randomInt injetado', () => {
    expect(generateRoomCode(() => 0)).toBe('BBBB');
  });
});
