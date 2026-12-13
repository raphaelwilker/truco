import { describe, expect, it } from 'vitest';
import { UNKNOWN_IP, clientIpFrom } from '../src/net/connectionLimiter';

describe('clientIpFrom (x-forwarded-for atras de N proxies confiaveis)', () => {
  it('N=0: sempre o endereco TCP, com ou sem cabecalho', () => {
    expect(clientIpFrom('203.0.113.7', '10.0.0.1', 0)).toBe('10.0.0.1');
    expect(clientIpFrom(undefined, '10.0.0.1', 0)).toBe('10.0.0.1');
  });

  it('N=1: o ultimo valor (o que o proxy acrescentou); o forjado a esquerda e ignorado', () => {
    expect(clientIpFrom('6.6.6.6, 203.0.113.7', '10.0.0.1', 1)).toBe('203.0.113.7');
    expect(clientIpFrom('203.0.113.7', '10.0.0.1', 1)).toBe('203.0.113.7');
  });

  it('N=2: o penultimo valor', () => {
    expect(clientIpFrom('6.6.6.6, 203.0.113.7, 10.1.1.1', '10.0.0.1', 2)).toBe('203.0.113.7');
  });

  it('varias linhas do cabecalho sao juntadas antes de contar', () => {
    expect(clientIpFrom(['6.6.6.6', '203.0.113.7, 10.1.1.1'], '10.0.0.1', 2)).toBe('203.0.113.7');
  });

  it('lista menor que N (ou ausente/vazia): cai no endereco TCP', () => {
    expect(clientIpFrom('203.0.113.7', '10.0.0.1', 2)).toBe('10.0.0.1');
    expect(clientIpFrom(undefined, '10.0.0.1', 1)).toBe('10.0.0.1');
    expect(clientIpFrom(' , ', '10.0.0.1', 1)).toBe('10.0.0.1');
    expect(clientIpFrom(undefined, '', 1)).toBe(UNKNOWN_IP);
  });
});
