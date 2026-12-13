import { describe, expect, it } from 'vitest';
import { RoomRegistry } from '../src/rooms/RoomRegistry';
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
    const room = reg.create();
    expect(room.code).toBe('ABCD');
    expect(reg.get('abcd')).toBe(room);
    expect(reg.get('ZZZZ')).toBeUndefined();
  });
  it('create evita codigo repetido', () => {
    const { reg } = make();
    reg.create();
    expect(reg.create().code).toBe('BCDF');
  });
  it('sweep apaga ociosa por mais de ttl e mantem a conectada', () => {
    const { reg, setNow } = make();
    const a = reg.create();
    const b = reg.create();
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
    const r = reg.create();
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
