import { describe, expect, it } from 'vitest';
import { originAllowed } from '../src/net/createServer';

describe('originAllowed', () => {
  it('sem Origin (cliente que nao e navegador) passa', () => {
    expect(originAllowed(undefined, ['https://a.test'])).toBe(true);
  });
  it('Origin na lista passa; fora dela e recusada', () => {
    expect(originAllowed('https://a.test', ['https://a.test', 'http://localhost:5173'])).toBe(true);
    expect(originAllowed('https://evil.test', ['https://a.test'])).toBe(false);
    expect(originAllowed('https://a.test', 'https://a.test')).toBe(true);
  });
  it('"*" libera qualquer origem', () => {
    expect(originAllowed('https://qualquer.test', '*')).toBe(true);
  });
});
