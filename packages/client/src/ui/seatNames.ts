import type { Seat, Team } from '@truco/engine';
import type { RoomSnapshot, RoomStateMessage } from '@truco/protocol';
import { serverSeat } from '../perspective';

/** Names and bot flags of the four seats, in screen order (index 0 = whoever looks at the screen). */
export interface SeatDisplay {
  names: string[];
  bots: boolean[];
}

/** One seat's name and avatar kind (what its badge shows). */
export function identityAt(display: SeatDisplay, seat: Seat): { name: string; isBot: boolean } {
  return { name: display.names[seat] ?? '', isBot: display.bots[seat] ?? true };
}

/** The local match against bots: always the same four seats. */
export const LOCAL_SEATS: SeatDisplay = { names: ['Juca', 'Bot 2', 'Bot 3', 'Bot 4'], bots: [false, true, true, true] };

const SCREEN_SEATS: Seat[] = [0, 1, 2, 3];

/** Room seats as `viewer` sees them: a human keeps its name, any other seat is "Bot N" (N = server seat + 1). */
export function seatDisplay(snapshot: RoomSnapshot, viewer: Seat): SeatDisplay {
  const names: string[] = [];
  const bots: boolean[] = [];
  for (const screen of SCREEN_SEATS) {
    const seat = serverSeat(screen, viewer);
    const info = snapshot.seats.find((s) => s.seat === seat);
    const human = info?.kind === 'human';
    names.push(human ? info.name : `Bot ${seat + 1}`);
    bots.push(!human);
  }
  return { names, bots };
}

/** End screen line; `winner` is a screen team (0 = the viewer's). */
export function victoryText(winner: Team, names: readonly string[]): string {
  if (winner === 0) return `Você e ${partnerPhrase(names[2] ?? '')} venceram a partida`;
  return `${names[1]} e ${names[3]} venceram a partida`;
}

/** "o Bot 3" reads naturally in Portuguese; a person's name goes without the article. */
function partnerPhrase(name: string): string {
  return /^Bot \d$/.test(name) ? `o ${name}` : name;
}

const humansOffline = (snapshot: RoomSnapshot, viewer: Seat | null) =>
  snapshot.seats.filter((s) => s.kind === 'human' && !s.connected && s.seat !== viewer);

/** Other humans whose seat a bot is playing for right now (only while a match is on). */
export function droppedNames(snapshot: RoomSnapshot, viewer: Seat | null): string[] {
  if (snapshot.phase === 'lobby') return [];
  return humansOffline(snapshot, viewer).map((s) => s.name);
}

/** Other humans that were offline in `before` and are connected in `after`. */
export function returnedNames(before: RoomSnapshot | null, after: RoomSnapshot, viewer: Seat | null): string[] {
  if (!before) return [];
  const wasOff = new Set(humansOffline(before, viewer).map((s) => s.seat));
  return after.seats.filter((s) => s.kind === 'human' && s.connected && wasOff.has(s.seat)).map((s) => s.name);
}

/** One line of the seat list, as the lobby shows it. */
export function lobbySeatLine(room: RoomStateMessage, seat: number): { name: string; tags: string[]; empty: boolean } {
  const info = room.seats.find((s) => s.seat === seat);
  if (!info || info.kind !== 'human') return { name: 'vaga', tags: [], empty: true };
  const tags: string[] = [];
  if (seat === room.yourSeat) tags.push('você');
  if (seat === room.creatorSeat) tags.push('criador');
  if (!info.connected) tags.push('offline');
  return { name: info.name, tags, empty: false };
}
