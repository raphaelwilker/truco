import { describe, expect, it } from 'vitest';
import { readConfig } from '../src/config';

describe('readConfig (main.ts)', () => {
  it('producao: CORS so o GitHub Pages; porta 3001; trustProxy ligado', () => {
    expect(readConfig({ NODE_ENV: 'production' })).toEqual({
      port: 3001,
      corsOrigin: ['https://raphaelwilker.github.io'],
      trustProxy: true,
    });
  });
  it('fora de producao inclui o Vite local', () => {
    expect(readConfig({}).corsOrigin).toEqual(['https://raphaelwilker.github.io', 'http://localhost:5173']);
    expect(readConfig({ NODE_ENV: 'development' }).corsOrigin).toContain('http://localhost:5173');
  });
  it('CORS_ORIGIN, PORT e TRUST_PROXY do ambiente', () => {
    const c = readConfig({ NODE_ENV: 'production', CORS_ORIGIN: ' https://a.test , https://b.test,', PORT: '8080', TRUST_PROXY: 'false' });
    expect(c).toEqual({ port: 8080, corsOrigin: ['https://a.test', 'https://b.test'], trustProxy: false });
  });
  it('PORT invalida lanca', () => {
    expect(() => readConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });
});
