/** Text of the unread badge: nothing at 0, the number from 1 to 8, "+9" from 9 up. */
export function badgeLabel(unread: number): string {
  if (unread <= 0) return '';
  return unread >= 9 ? '+9' : String(unread);
}
