import { describe, expect, it } from 'vitest';
import { SlidingWindowCounter } from '../src/net/rateLimit';

describe('SlidingWindowCounter', () => {
  it('conta por chave dentro da janela e esquece o que expirou', () => {
    let t = 0;
    const c = new SlidingWindowCounter(1000, () => t);
    c.record('a');
    c.record('a');
    c.record('b');
    expect(c.count('a')).toBe(2);
    expect(c.count('b')).toBe(1);
    t = 999;
    expect(c.count('a')).toBe(2);
    t = 1000;
    expect(c.count('a')).toBe(0);
  });
  it('tryRecord para no limite e volta a aceitar quando a janela passa', () => {
    let t = 0;
    const c = new SlidingWindowCounter(1000, () => t);
    expect(c.tryRecord('k', 2)).toBe(true);
    expect(c.tryRecord('k', 2)).toBe(true);
    expect(c.tryRecord('k', 2)).toBe(false);
    expect(c.count('k')).toBe(2);
    t = 1000;
    expect(c.tryRecord('k', 2)).toBe(true);
  });
  it('delete e prune', () => {
    let t = 0;
    const c = new SlidingWindowCounter(10, () => t);
    c.record('x');
    c.record('y');
    c.delete('x');
    expect(c.count('x')).toBe(0);
    t = 20;
    c.prune();
    expect(c.count('y')).toBe(0);
  });
});
