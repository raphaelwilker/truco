import { randomInt } from 'node:crypto';

export const ROOM_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const CODE_LENGTH = 4;

export function generateRoomCode(rand: (max: number) => number = (max) => randomInt(max)): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[rand(ROOM_CODE_ALPHABET.length)];
  return code;
}
