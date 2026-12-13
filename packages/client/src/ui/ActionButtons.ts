import Phaser from 'phaser';
import { BUTTONS } from '../layout';
import { makeText } from './text';

const RUN_LABEL = 'CORRER';
const CONFIRM_LABEL = 'Confirmar?';
const CONFIRM_FILL = 0xff7a1a;
const CONFIRM_RIM = 0xffffff;
const LABEL_SIZE = 17;
const LONG_LABEL_SIZE = 12;
const LONG_LABEL_CHARS = 8;

class RoundButton {
  private readonly container: Phaser.GameObjects.Container;
  private readonly text: Phaser.GameObjects.Text;
  private readonly face: Phaser.GameObjects.Graphics;
  private enabled = false;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    label: string,
    private readonly fill: number,
    private readonly rim: number,
    onClick: () => void,
  ) {
    const g = scene.add.graphics();
    this.face = g;
    this.drawFace(fill, rim);
    this.text = makeText(scene, 0, 0, label, LABEL_SIZE, '#ffffff').setStroke('#000000', 3);
    this.container = scene.add.container(x, y, [g, this.text]);
    this.container.setSize(92, 92);
    this.container.setInteractive({ useHandCursor: true });
    this.container.on('pointerdown', () => this.enabled && onClick());
    this.container.on('pointerover', () => this.enabled && this.container.setScale(1.06));
    this.container.on('pointerout', () => this.container.setScale(1));
    this.setEnabled(false);
  }

  private drawFace(fill: number, rim: number): void {
    const g = this.face;
    g.clear();
    g.fillStyle(0x000000, 0.4).fillCircle(2, 5, 46);
    g.fillStyle(rim, 1).fillCircle(0, 0, 46);
    g.fillStyle(fill, 1).fillCircle(0, 0, 38);
    g.lineStyle(2, 0xffffff, 0.35).strokeCircle(0, 0, 38);
    g.fillStyle(0xffffff, 0.18).fillEllipse(-6, -18, 40, 16);
  }

  setLabel(label: string): void {
    this.text.setText(label.toUpperCase());
    this.text.setFontSize(label.length >= LONG_LABEL_CHARS ? LONG_LABEL_SIZE : LABEL_SIZE);
  }

  get label(): string {
    return this.text.text;
  }

  /** Highlighted look used while a second click is awaited. */
  setHighlight(on: boolean): void {
    this.drawFace(on ? CONFIRM_FILL : this.fill, on ? CONFIRM_RIM : this.rim);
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
    this.run = new RoundButton(scene, BUTTONS.run.x, BUTTONS.run.y, RUN_LABEL, 0xd8322f, 0xf2b632, () => this.onRun());
    this.truco = new RoundButton(scene, BUTTONS.truco.x, BUTTONS.truco.y, 'TRUCO', 0xe39a1c, 0xb8341f, () => this.onTruco());
  }

  setEnabled(truco: boolean, run: boolean): void {
    this.truco.setEnabled(truco);
    this.run.setEnabled(run);
  }

  /** CORRER waits for a second click: label "Confirmar?" and a highlighted look; off restores the normal button. */
  setRunConfirming(on: boolean): void {
    this.run.setLabel(on ? CONFIRM_LABEL : RUN_LABEL);
    this.run.setHighlight(on);
  }

  runLabel(): string {
    return this.run.label;
  }

  setTrucoLabel(label: string): void {
    this.truco.setLabel(label);
  }
}
