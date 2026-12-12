import type { Stake } from '@truco/engine';

/** Label of the raise that would follow the current stake (1 -> Truco, 3 -> Seis, ...). */
export function nextStakeLabel(stake: Stake): string {
  switch (stake) {
    case 1:
      return 'Truco';
    case 3:
      return 'Seis';
    case 6:
      return 'Nove';
    case 9:
      return 'Doze';
    default:
      return 'Truco';
  }
}

export function pontoLabel(stake: number): string {
  return stake === 1 ? 'ponto' : 'pontos';
}

/** Big banner word for a requested/raised stake (the value being proposed). */
export function bannerText(stake: Stake): string {
  switch (stake) {
    case 3:
      return 'TRUCO!';
    case 6:
      return 'SEIS!';
    case 9:
      return 'NOVE!';
    case 12:
      return 'DOZE!';
    default:
      return 'TRUCO!';
  }
}
