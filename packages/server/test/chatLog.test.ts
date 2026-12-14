import { describe, expect, it } from 'vitest';
import { ChatLog } from '../src/rooms/ChatLog';

const entry = (token: string, text: string, at: number) => ({ token, from: 0 as const, name: 'Ana', text, at });

describe('ChatLog', () => {
  it('guarda no maximo 50: a 51a expulsa a mais antiga', () => {
    const log = new ChatLog();
    for (let i = 0; i < 51; i++) log.add(entry('t0', `m${i}`, i));
    const texts = log.viewFor('t0').map((m) => m.text);
    expect(texts).toHaveLength(50);
    expect(texts[0]).toBe('m1');
    expect(texts[49]).toBe('m50');
  });

  it('respeita o maximo passado ao construtor', () => {
    const log = new ChatLog(2);
    for (let i = 0; i < 3; i++) log.add(entry('t0', `m${i}`, i));
    expect(log.viewFor('t0').map((m) => m.text)).toEqual(['m1', 'm2']);
  });

  it('viewFor marca mine so nas mensagens do proprio token, em ordem cronologica', () => {
    const log = new ChatLog();
    log.add({ token: 'a', from: 0, name: 'Ana', text: 'oi', at: 10 });
    log.add({ token: 'b', from: 1, name: 'Bia', text: 'ola', at: 20 });
    log.add({ token: 'a', from: 0, name: 'Ana', text: 'tudo bem?', at: 30 });
    expect(log.viewFor('a')).toEqual([
      { from: 0, name: 'Ana', text: 'oi', at: 10, mine: true },
      { from: 1, name: 'Bia', text: 'ola', at: 20, mine: false },
      { from: 0, name: 'Ana', text: 'tudo bem?', at: 30, mine: true },
    ]);
    expect(log.viewFor('b').map((m) => m.mine)).toEqual([false, true, false]);
    expect(log.viewFor('c').every((m) => !m.mine)).toBe(true);
  });

  it('nunca devolve o token e devolve copias', () => {
    const log = new ChatLog();
    log.add(entry('segredo', 'oi', 1));
    const view = log.viewFor('segredo');
    expect(JSON.stringify(view)).not.toContain('segredo');
    view[0]!.text = 'mudou';
    expect(log.viewFor('segredo')[0]!.text).toBe('oi');
  });
});
