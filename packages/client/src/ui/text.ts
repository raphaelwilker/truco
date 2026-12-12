import Phaser from 'phaser';

export const FONT = '"Trebuchet MS", "DejaVu Sans", Verdana, Arial, sans-serif';

/** Crisp text: web-safe stack, rendered at 2x resolution. */
export function makeText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  s: string,
  size: number,
  color = '#ffffff',
  style: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, s, { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: 'bold', ...style })
    .setOrigin(0.5)
    .setResolution(2);
}
