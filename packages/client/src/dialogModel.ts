import type { Action, Card, PlayerView, Rank } from '@truco/engine';
import { bannerText } from './ui/stakeLabel';

export type BetOptionKind = 'accept' | 'raise' | 'run';
export interface BetOption {
  kind: BetOptionKind;
  label: string;
  action: Action;
}
export interface BetDialogModel {
  /** Names the proposed stake, e.g. "Truco! Aceita?". */
  text: string;
  requester: number;
  options: BetOption[];
}

const LABELS: Record<BetOptionKind, string> = { accept: 'Aceitar', raise: 'Aumentar', run: 'Correr' };
const ORDER: BetOptionKind[] = ['accept', 'raise', 'run'];

/** The bet dialog for the viewer, built only from `view.legal` (null when nothing must be answered). */
export function betDialogModel(view: PlayerView): BetDialogModel | null {
  const bet = view.pendingBet;
  const options: BetOption[] = [];
  for (const kind of ORDER) {
    const action = view.legal.find((a) => a.type === 'respondBet' && a.seat === view.seat && a.response === kind);
    if (action) options.push({ kind, label: LABELS[kind], action });
  }
  if (!bet || options.length === 0) return null;
  return { text: `${bannerText(bet.proposed)} Aceita?`, requester: bet.requester, options };
}

export interface ElevenOption {
  play: boolean;
  label: string;
  action: Action;
}
export interface ElevenDialogModel {
  partnerCards: Card[];
  /** The turned-up card and the manilha rank it implies, shown next to the partner's cards. */
  vira: Card | null;
  manilha: Rank | null;
  options: ElevenOption[];
}

/** The eleven-hand dialog for the viewer, from `view.legal` (null when no decision is pending). */
export function elevenDialogModel(view: PlayerView): ElevenDialogModel | null {
  const options: ElevenOption[] = [];
  for (const play of [true, false]) {
    const action = view.legal.find((a) => a.type === 'decideEleven' && a.seat === view.seat && a.play === play);
    if (action) options.push({ play, label: play ? 'Jogar' : 'Correr', action });
  }
  if (options.length === 0) return null;
  const partner = view.hands[(view.seat + 2) % 4] ?? [];
  return { partnerCards: partner.map((c) => ({ ...c })), vira: view.vira ? { ...view.vira } : null, manilha: view.manilha, options };
}
