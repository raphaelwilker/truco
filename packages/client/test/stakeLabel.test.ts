import { describe, expect, it } from 'vitest';
import { bannerText, nextStakeLabel, pontoLabel } from '../src/ui/stakeLabel';

describe('stakeLabel', () => {
  it('names the next raise from the current stake', () => {
    expect([1, 3, 6, 9, 12].map((s) => nextStakeLabel(s as 1 | 3 | 6 | 9 | 12))).toEqual(['Truco', 'Seis', 'Nove', 'Doze', 'Truco']);
  });
  it('pluralises ponto', () => {
    expect(pontoLabel(1)).toBe('ponto');
    expect(pontoLabel(3)).toBe('pontos');
  });
  it('banner text names the proposed stake', () => {
    expect([3, 6, 9, 12].map((s) => bannerText(s as 3 | 6 | 9 | 12))).toEqual(['TRUCO!', 'SEIS!', 'NOVE!', 'DOZE!']);
  });
});
