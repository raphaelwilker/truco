import Phaser from 'phaser';
import { STAGE } from '../layout';
import { newMatchSeed } from '../session';
import { TableBackground } from '../ui/TableBackground';
import { bigButton } from '../ui/bigButton';
import { makeText } from '../ui/text';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create(): void {
    new TableBackground(this);
    this.add.rectangle(STAGE.width / 2, STAGE.height / 2, STAGE.width, STAGE.height, 0x000000, 0.55);
    const cx = STAGE.width / 2;
    makeText(this, cx, 220, 'TRUCO', 150, '#f7f1df', { fontStyle: 'bold italic', padding: { x: 20, y: 10 } }).setStroke('#1a0f07', 12);
    makeText(this, cx, 340, 'Você e o Bot 3 contra o Bot 2 e o Bot 4', 20, '#c9b89f');
    bigButton(this, cx, 450, 'Jogar', () => this.scene.start('Table', { mode: 'local', seed: newMatchSeed() }));
  }
}
