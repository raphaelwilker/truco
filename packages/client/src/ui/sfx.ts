import Phaser from 'phaser';
import dealUrl from '../assets/audio/card-deal.mp3?url';
import playUrl from '../assets/audio/card-play.mp3?url';
import casino1Url from '../assets/audio/music-casino-1.mp3?url';
import casino2Url from '../assets/audio/music-casino-2.mp3?url';
import tensionUrl from '../assets/audio/music-tension.mp3?url';
import { isSoundOn } from './SoundToggle';

export type SfxKey = 'cardDeal' | 'cardPlay';
export type MusicKey = 'casino1' | 'casino2' | 'tension';

const AUDIO_FILES: Record<SfxKey | MusicKey, string> = {
  cardDeal: dealUrl,
  cardPlay: playUrl,
  casino1: casino1Url,
  casino2: casino2Url,
  tension: tensionUrl,
};

/** Queues every sound file on the scene's loader; call from a scene's preload(). */
export function loadAudio(scene: Phaser.Scene): void {
  for (const [key, url] of Object.entries(AUDIO_FILES)) scene.load.audio(key, url);
}

/** Plays a sound effect unless the speaker icon is muted. */
export function playSfx(scene: Phaser.Scene, key: SfxKey): void {
  if (isSoundOn()) scene.sound.play(key);
}

/** Mirrors the speaker icon onto the global sound manager (silences music, which has no per-play check). */
export function applySoundSetting(scene: Phaser.Scene): void {
  scene.sound.mute = !isSoundOn();
}
