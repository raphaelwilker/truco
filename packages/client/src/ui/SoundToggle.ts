/** Global sound flag: the speaker icon flips it and playSfx honours it. */
let soundOn = true;

export function isSoundOn(): boolean {
  return soundOn;
}

export function toggleSound(): boolean {
  soundOn = !soundOn;
  return soundOn;
}
