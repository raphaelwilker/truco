import Phaser from 'phaser';
import type { MusicKey } from './sfx';

export type Mood = 'calm' | 'tense';

/** Background music is deliberately quiet so it never covers the card sounds. */
const MUSIC_VOLUME = 0.16;
const FADE_MS = 1800;
const CALM_TRACKS: MusicKey[] = ['casino1', 'casino2'];
const TENSE_TRACK: MusicKey = 'tension';
/** How often a playing calm track is checked for its end, to fade it out and start the next one. */
const END_CHECK_MS = 250;

/**
 * Background music with fades. Calm tracks alternate; the tense track loops and takes over
 * (cross-faded) while the match is at a decisive moment.
 */
export class MusicPlayer {
  private current: Phaser.Sound.BaseSound | null = null;
  private mood: Mood | null = null;
  private calmIndex = Math.floor(Math.random() * CALM_TRACKS.length);
  private fadingOutEnd = false;
  private readonly fadingOut = new Set<Phaser.Sound.BaseSound>();
  private readonly endCheck: Phaser.Time.TimerEvent;

  constructor(private readonly scene: Phaser.Scene) {
    this.endCheck = scene.time.addEvent({ delay: END_CHECK_MS, loop: true, callback: () => this.fadeOutBeforeEnd() });
  }

  /** Switches to the music for `mood`; a no-op when it already plays. */
  setMood(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.crossfadeTo(mood === 'tense' ? TENSE_TRACK : this.nextCalmTrack(), mood === 'tense');
  }

  /** Scene shutdown: silence immediately and release everything. */
  stop(): void {
    this.endCheck.remove();
    this.current?.destroy();
    this.current = null;
    for (const sound of this.fadingOut) sound.destroy();
    this.fadingOut.clear();
  }

  private nextCalmTrack(): MusicKey {
    const key = CALM_TRACKS[this.calmIndex % CALM_TRACKS.length]!;
    this.calmIndex++;
    return key;
  }

  private crossfadeTo(key: MusicKey, loop: boolean): void {
    this.fadeOutAndDestroy(this.current);
    const next = this.scene.sound.add(key, { loop, volume: 0 });
    this.current = next;
    this.fadingOutEnd = false;
    if (!loop) next.once('complete', () => this.continueAfter(next));
    next.play();
    this.fade(next, MUSIC_VOLUME);
  }

  /** A calm track ended on its own (the end check missed it): go on with the next one. */
  private continueAfter(finished: Phaser.Sound.BaseSound): void {
    if (this.current !== finished || this.mood !== 'calm') return;
    this.crossfadeTo(this.nextCalmTrack(), false);
  }

  /** A calm track is about to end: fade it out and continue with the other calm track. */
  private fadeOutBeforeEnd(): void {
    const sound = this.current as Phaser.Sound.WebAudioSound | null;
    if (!sound || this.mood !== 'calm' || this.fadingOutEnd || !sound.isPlaying) return;
    if (sound.duration - sound.seek > FADE_MS / 1000 + 0.2) return;
    this.fadingOutEnd = true;
    this.crossfadeTo(this.nextCalmTrack(), false);
  }

  private fadeOutAndDestroy(sound: Phaser.Sound.BaseSound | null): void {
    if (!sound) return;
    this.fadingOut.add(sound);
    this.fade(sound, 0, () => {
      this.fadingOut.delete(sound);
      sound.destroy();
    });
  }

  private fade(sound: Phaser.Sound.BaseSound, volume: number, onDone?: () => void): void {
    this.scene.tweens.add({
      targets: sound,
      volume,
      duration: FADE_MS,
      ease: 'Sine.easeInOut',
      ...(onDone ? { onComplete: onDone } : {}),
    });
  }
}
