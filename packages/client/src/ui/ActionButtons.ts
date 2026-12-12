import Phaser from 'phaser';
import { BUTTONS } from '../layout';
import { makeText } from './text';

class RoundButton {
  private readonly container: Phaser.GameObjects.Container;
  private readonly text: Phaser.GameObjects.Text;
  private enabled = false;

  constructor(scene: Phaser.Scene, x: number, y: number, label: string, fill: number, rim: number, onClick: () => void) {
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.4).fillCircle(2, 5, 46);
    g.fillStyle(rim, 1).fillCircle(0, 0, 46);
    g.fillStyle(fill, 1).fillCircle(0, 0, 38);
    g.lineStyle(2, 0xffffff, 0.35).strokeCircle(0, 0, 38);
    g.fillStyle(0xffffff, 0.18).fillEllipse(-6, -18, 40, 16);
    this.text = makeText(scene, 0, 0, label, 17, '#ffffff').setStroke('#000000', 3);
    this.container = scene.add.container(x, y, [g, this.text]);
    this.container.setSize(92, 92);
    this.container.setInteractive({ useHandCursor: true });
    this.container.on('pointerdown', () => this.enabled && onClick());
    this.container.on('pointerover', () => this.enabled && this.container.setScale(1.06));
    this.container.on('pointerout', () => this.container.setScale(1));
    this.setEnabled(false);
  }

  setLabel(label: string): void {
    this.text.setText(label.toUpperCase());
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.container.setAlpha(on ? 1 : 0.4);
    if (!on) this.container.setScale(1);
    if (this.container.input) this.container.input.cursor = on ? 'pointer' : 'default';
  }
}

/** Lower-left round buttons. Enabling is driven only by the view's legal actions (see TableScene). */
export class ActionButtons {
  onTruco: () => void = () => {};
  onRun: () => void = () => {};
  private readonly truco: RoundButton;
  private readonly run: RoundButton;

  constructor(scene: Phaser.Scene) {
    this.run = new RoundButton(scene, BUTTONS.run.x, BUTTONS.run.y, 'CORRER', 0xd8322f, 0xf2b632, () => this.onRun());
    this.truco = new RoundButton(scene, BUTTONS.truco.x, BUTTONS.truco.y, 'TRUCO', 0xe39a1c, 0xb8341f, () => this.onTruco());
  }

  setEnabled(truco: boolean, run: boolean): void {
    this.truco.setEnabled(truco);
    this.run.setEnabled(run);
  }

  setTrucoLabel(label: string): void {
    this.truco.setLabel(label);
  }
}
