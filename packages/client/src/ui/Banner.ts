import Phaser from 'phaser';
import { DURATIONS, tween, wait } from './animations';
import { STAGE } from '../layout';
import { makeText } from './text';

/** Big seal centred on the stage that pops in, holds, and fades. Resolves when gone; instant when durations are 0. */
export async function playBanner(scene: Phaser.Scene, text: string, color = '#ffd24a', size = 96): Promise<void> {
  if (DURATIONS.banner <= 0) return;
  const t = makeText(scene, STAGE.width / 2, STAGE.height / 2, text, size, color, { backgroundColor: '#00000066', padding: { x: 28, y: 10 } })
    .setStroke('#3a1608', 10)
    .setDepth(220)
    .setScale(0.2)
    .setAlpha(0);
  await tween(scene, t, { scale: 1, alpha: 1 }, DURATIONS.pop, { ease: 'Back.easeOut' });
  await wait(scene, DURATIONS.banner);
  await tween(scene, t, { alpha: 0 }, 220, { ease: 'Sine.easeIn' });
  t.destroy();
}
