import { describe, expect, it } from 'vitest';
import { RoomRegistry } from '../src/rooms/RoomRegistry';
import { Room } from '../src/rooms/Room';
import { generateRoomCode } from '../src/rooms/roomCode';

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

describe('RoomRegistry', () => {
  it('get normaliza para maiusculas', () => {
    const { reg } = make();
    const room = reg.create() as Room;
    expect(room.code).toBe('ABCD');
    expect(reg.get('abcd')).toBe(room);
    expect(reg.get('ZZZZ')).toBeUndefined();
  });
  it('create evita codigo repetido', () => {
    const { reg } = make();
    reg.create();
    expect((reg.create() as Room).code).toBe('BCDF');
  });
  it('sweep apaga ociosa por mais de ttl e mantem a conectada', () => {
    const { reg, setNow } = make();
    const a = reg.create() as Room;
    const b = reg.create() as Room;
    const nt = (() => { let i = 0; return () => `k${i++}`; })();
    a.join('A', nt);
    const tb = b.join('B', nt);
    if ('error' in tb) throw new Error();
    b.markConnected(tb.token, false);
    setNow(500);
    expect(reg.sweep()).toEqual([]);
    setNow(1001);
    expect(reg.sweep()).toEqual(['BCDF']);
    expect(reg.get('BCDF')).toBeUndefined();
    expect(reg.get('ABCD')).toBe(a);
  });
  it('conexao de volta reinicia a contagem', () => {
    const { reg, setNow } = make();
    const r = reg.create() as Room;
    const j = r.join('A', () => 'k');
    if ('error' in j) throw new Error();
    r.markConnected(j.token, false);
    setNow(900);
    r.markConnected(j.token, true);
    setNow(1500);
    r.markConnected(j.token, false);
    setNow(2000);
    expect(reg.sweep()).toEqual([]);
    setNow(2501);
    expect(reg.sweep()).toEqual(['ABCD']);
  });
});

describe('RoomRegistry limites (fix wave)', () => {
  it('create desiste quando os codigos estao todos tomados e devolve erro', () => {
    const reg = new RoomRegistry({ randomCode: () => 'BBBB', now: () => 0, ttlMs: 1000 });
    const first = reg.create();
    expect(first).toBeInstanceOf(Room);
    const second = reg.create();
    expect(second).toEqual({ error: expect.stringMatching(/servidor cheio/i) });
  });
  it('limite total de salas (padrao 500, injetavel)', () => {
    let n = 0;
    const small = new RoomRegistry({ randomCode: () => `C${n++}`, now: () => 0, ttlMs: 1000, maxRooms: 2 });
    expect(small.create()).toBeInstanceOf(Room);
    expect(small.create()).toBeInstanceOf(Room);
    expect(small.create()).toEqual({ error: expect.stringMatching(/servidor cheio/i) });
    expect(small.size).toBe(2);
    const big = new RoomRegistry({ randomCode: () => `D${n++}`, now: () => 0, ttlMs: 1000 });
    for (let i = 0; i < 500; i++) expect(big.create()).toBeInstanceOf(Room);
    expect(big.create()).toHaveProperty('error');
  });
  it('delete remove a sala e libera vaga', () => {
    let n = 0;
    const reg = new RoomRegistry({ randomCode: () => `E${n++}`, now: () => 0, ttlMs: 1000, maxRooms: 1 });
    const r = reg.create();
    if (!(r instanceof Room)) throw new Error();
    reg.delete(r.code.toLowerCase());
    expect(reg.get(r.code)).toBeUndefined();
    expect(reg.create()).toBeInstanceOf(Room);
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
