import { describe, expect, it } from 'vitest';
import { readConfig } from '../src/config';

describe('readConfig (main.ts)', () => {
  it('producao: CORS so o GitHub Pages; porta 3001; sem proxy confiavel por padrao', () => {
    expect(readConfig({ NODE_ENV: 'production' })).toEqual({
      port: 3001,
      corsOrigin: ['https://raphaelwilker.github.io'],
      trustProxyHops: 0,
    });
  });
  it('fora de producao inclui o Vite local', () => {
    expect(readConfig({}).corsOrigin).toEqual(['https://raphaelwilker.github.io', 'http://localhost:5173']);
    expect(readConfig({ NODE_ENV: 'development' }).corsOrigin).toContain('http://localhost:5173');
  });
  it('CORS_ORIGIN, PORT e TRUST_PROXY_HOPS do ambiente', () => {
    const c = readConfig({ NODE_ENV: 'production', CORS_ORIGIN: ' https://a.test , https://b.test,', PORT: '8080', TRUST_PROXY_HOPS: '1' });
    expect(c).toEqual({ port: 8080, corsOrigin: ['https://a.test', 'https://b.test'], trustProxyHops: 1 });
  });
  it('LOG_CLIENT_IP=1 liga o log de enderecos', () => {
    expect(readConfig({ LOG_CLIENT_IP: '1' }).logClientIp).toBe(true);
    expect(readConfig({})).not.toHaveProperty('logClientIp');
  });
  it('TRUST_PROXY_HOPS invalido lanca', () => {
    expect(() => readConfig({ TRUST_PROXY_HOPS: 'true' })).toThrow(/TRUST_PROXY_HOPS/);
    expect(() => readConfig({ TRUST_PROXY_HOPS: '-1' })).toThrow(/TRUST_PROXY_HOPS/);
  });
  it('ritmo opcional: BOT_DELAY_MS, NEXT_HAND_DELAY_MS, PARTNER_WAIT_MS', () => {
    expect(readConfig({})).not.toHaveProperty('botDelayMs');
    const c = readConfig({ BOT_DELAY_MS: '50', NEXT_HAND_DELAY_MS: '0', PARTNER_WAIT_MS: '300' });
    expect(c).toMatchObject({ botDelayMs: 50, nextHandDelayMs: 0, partnerWaitMs: 300 });
    expect(() => readConfig({ BOT_DELAY_MS: '-1' })).toThrow(/BOT_DELAY_MS/);
    expect(() => readConfig({ PARTNER_WAIT_MS: 'x' })).toThrow(/PARTNER_WAIT_MS/);
  });
  it('TURN_TIMEOUT_MS opcional: inteiro de 0 (desliga) ao limite dos ritmos', () => {
    expect(readConfig({})).not.toHaveProperty('turnTimeoutMs');
    expect(readConfig({ TURN_TIMEOUT_MS: '30000' }).turnTimeoutMs).toBe(30000);
    expect(readConfig({ TURN_TIMEOUT_MS: '0' }).turnTimeoutMs).toBe(0);
    expect(() => readConfig({ TURN_TIMEOUT_MS: '1.5' })).toThrow(/TURN_TIMEOUT_MS/);
    expect(() => readConfig({ TURN_TIMEOUT_MS: '60001' })).toThrow(/TURN_TIMEOUT_MS/);
    expect(readConfig({ TURN_TIMEOUT_MS: '1000' }).turnTimeoutMs).toBe(1000);
    expect(() => readConfig({ TURN_TIMEOUT_MS: '1' })).toThrow(/TURN_TIMEOUT_MS.*0 para desligar/);
    expect(() => readConfig({ TURN_TIMEOUT_MS: '999' })).toThrow(/TURN_TIMEOUT_MS.*1000/);
  });
  it('PORT invalida lanca', () => {
    expect(() => readConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });
});
