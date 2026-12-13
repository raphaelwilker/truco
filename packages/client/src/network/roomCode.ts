/** A room code as typed or stored, in the form the server uses (no spaces, upper case). */
export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}
