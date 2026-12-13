export type Suit = 'clubs' | 'hearts' | 'spades' | 'diamonds';
export type Rank = 'Q' | 'J' | 'K' | 'A' | '2' | '3';
export interface Card { rank: Rank; suit: Suit }
export type Seat = 0 | 1 | 2 | 3;
export type Team = 0 | 1; // seat % 2
export type Stake = 1 | 3 | 6 | 9 | 12;
/** Actions a player may send (`nextHand` is issued by the server). */
export type PlayerAction = Exclude<Action, { type: 'nextHand' }>;
export interface Play { seat: Seat; card: Card }
export type TrickResult = Team | null; // null = empate
export type HandResult = { status: 'pending' } | { status: 'won'; team: Team } | { status: 'draw' };
export interface PendingBet { requester: Seat; toTeam: Team; proposed: Stake }
export type Special = 'none' | 'eleven' | 'iron';
export interface HandState {
  dealer: Seat; vira: Card; manilha: Rank; special: Special;
  hands: Card[][]; // cartas restantes por assento
  folded: boolean[]; // por assento: saiu desta mão (suas cartas foram descartadas)
  turn: Seat; trickLeader: Seat; trickPlays: Play[]; trickResults: TrickResult[];
  stake: Stake; lastRaiserTeam: Team | null; betsLocked: boolean; pendingBet: PendingBet | null;
  result: HandResult;
}
export type Phase = 'elevenDecision' | 'inHand' | 'handOver' | 'matchOver';
export interface MatchState {
  seed: number; handNumber: number; scores: [number, number]; dealer: Seat;
  phase: Phase; hand: HandState | null; elevenTeam: Team | null;
  lastHand: { winner: Team | null; points: number; reason: 'tricks' | 'run' | 'elevenRun' } | null;
  winner: Team | null;
}
export type Action =
  | { type: 'play'; seat: Seat; card: Card }
  | { type: 'playBlind'; seat: Seat; slot: number }
  | { type: 'requestBet'; seat: Seat }
  | { type: 'respondBet'; seat: Seat; response: 'accept' | 'raise' | 'run' }
  | { type: 'fold'; seat: Seat }
  | { type: 'decideEleven'; seat: Seat; play: boolean }
  | { type: 'nextHand' };
export type GameEvent =
  | { type: 'handStarted'; dealer: Seat; vira: Card; manilha: Rank; special: Special; hands: (Card[] | null)[]; scores: [number, number]; elevenTeam: Team | null }
  | { type: 'elevenDecision'; team: Team }
  | { type: 'cardPlayed'; seat: Seat; card: Card }
  | { type: 'folded'; seat: Seat }
  | { type: 'trickEnded'; winner: Seat | null }
  | { type: 'betRequested'; seat: Seat; stake: Stake }
  | { type: 'betRaised'; seat: Seat; stake: Stake }
  | { type: 'betAccepted'; stake: Stake }
  | { type: 'handEnded'; winner: Team | null; points: number; reason: 'tricks' | 'run' | 'elevenRun'; scores: [number, number] }
  | { type: 'matchEnded'; winner: Team };
export interface PlayerView {
  seat: Seat; phase: Phase; scores: [number, number]; special: Special;
  vira: Card | null; manilha: Rank | null; turn: Seat | null;
  folded: boolean[]; // assentos que saíram da mão atual
  hands: (Card[] | null)[]; // visíveis ao assento; null = oculta (use handSizes)
  handSizes: number[]; table: Play[]; trickResults: TrickResult[];
  stake: Stake; pendingBet: PendingBet | null; legal: Action[]; winner: Team | null;
}
