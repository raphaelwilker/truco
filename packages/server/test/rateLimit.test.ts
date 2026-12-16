import { describe, expect, it } from 'vitest';
import { PerPersonLimiter, SlidingWindowCounter } from '../src/net/rateLimit';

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

describe('PerPersonLimiter', () => {
  it('limita por token e por conexao; esquecer a conexao mantem o token', () => {
    let now = 0;
    const limiter = new PerPersonLimiter(1000, 1, () => now);
    expect(limiter.tryRecord('s1', 't1')).toBe(true);
    expect(limiter.tryRecord('s2', 't1')).toBe(false); // same token, new connection
    expect(limiter.tryRecord('s1', 't2')).toBe(false); // same connection, new token
    expect(limiter.tryRecord('s3', 't3')).toBe(true);
    limiter.forgetSocket('s1');
    expect(limiter.tryRecord('s4', 't1')).toBe(false);
    now = 1000;
    limiter.prune();
    expect(limiter.tryRecord('s2', 't1')).toBe(true);
  });
});
