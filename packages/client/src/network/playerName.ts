/** The name typed in the menu, remembered between visits (separate from the room session). */
const KEY = 'truco.name';
export const MAX_NAME_LENGTH = 12;

export function loadPlayerName(): string {
  try {
    return (localStorage.getItem(KEY) ?? '').slice(0, MAX_NAME_LENGTH);
  } catch {
    return '';
  }
}

export function savePlayerName(name: string): void {
  try {
    localStorage.setItem(KEY, name.slice(0, MAX_NAME_LENGTH));
  } catch {
    // storage unavailable: the name is just not remembered
  }
}
