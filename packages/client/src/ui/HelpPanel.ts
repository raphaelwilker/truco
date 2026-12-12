import Phaser from 'phaser';
import { STAGE } from '../layout';
import { makeText } from './text';

const DEPTH = 300;

/** Modal help: card strength order, manilha rule and the stake ladder. Fully destroyed on close. */
export class HelpPanel {
  private container: Phaser.GameObjects.Container | null = null;

  constructor(private readonly scene: Phaser.Scene) {}

  get visible(): boolean {
    return this.container !== null;
  }

  toggle(): void {
    if (this.container) this.close();
    else this.open();
  }

  close(): void {
    this.container?.destroy();
    this.container = null;
  }

  open(): void {
    if (this.container) return;
    const s = this.scene;
    const c = s.add.container(0, 0).setDepth(DEPTH);
    // Full-screen blocker: swallows clicks while the panel is open; clicking it closes the panel.
    const blocker = s.add.rectangle(STAGE.width / 2, STAGE.height / 2, STAGE.width, STAGE.height, 0x000000, 0.6);
    blocker.setInteractive();
    blocker.on('pointerdown', () => this.close());
    c.add(blocker);
    const w = 700;
    const h = 570;
    const cx = STAGE.width / 2;
    const cy = STAGE.height / 2;
    const g = s.add.graphics();
    g.fillStyle(0x000000, 0.45).fillRoundedRect(cx - w / 2 + 4, cy - h / 2 + 8, w, h, 20);
    g.fillStyle(0x1b120b, 0.97).fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 20);
    g.lineStyle(3, 0xd9a441, 1).strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 20);
    c.add(g);
    const panelHit = s.add.rectangle(cx, cy, w, h, 0x000000, 0).setInteractive();
    c.add(panelHit);
    c.add(makeText(s, cx, cy - 250, 'Como jogar', 34, '#ffd24a'));
    c.add(makeText(s, cx, cy - 160, 'Força das cartas (da menor para a maior)', 18, '#c9b89f'));
    c.add(makeText(s, cx, cy - 120, 'Q   J   K   A   2   3', 32, '#ffffff'));
    c.add(makeText(s, cx, cy - 70, 'Manilha: a carta seguinte à vira (depois do 3 vem o Q).', 18, '#f7f1df'));
    c.add(makeText(s, cx, cy - 27, 'Entre as manilhas: paus > copas > espadas > ouros', 18, '#f7f1df'));
    c.add(makeText(s, cx, cy + 10, 'Valor da mão (truco, seis, nove e doze)', 18, '#c9b89f'));
    c.add(makeText(s, cx, cy + 50, '1   >   3   >   6   >   9   >   12', 32, '#ffffff'));
    c.add(makeText(s, cx, cy + 103, 'Vence a partida quem chegar primeiro a 12 pontos.', 17, '#f7f1df'));
    const rule = (dy: number, text: string): void => {
      c.add(makeText(s, cx, cy + dy, text, 15, '#f7f1df'));
    };
    rule(137, 'Correr: você pode sair da mão a qualquer momento (exceto mão de onze/ferro);');
    rule(161, 'suas cartas não são reveladas e seu parceiro continua jogando.');
    rule(185, 'Não dá para correr enquanto há um pedido de truco: responda a ele.');
    rule(209, 'Se os dois da dupla correrem, a outra dupla ganha os pontos em jogo.');
    const btn = s.add.container(cx, cy + 250);
    const bg = s.add.graphics();
    bg.fillStyle(0xe39a1c, 1).fillRoundedRect(-70, -22, 140, 44, 12);
    bg.lineStyle(2, 0xffffff, 0.4).strokeRoundedRect(-70, -22, 140, 44, 12);
    btn.add([bg, makeText(s, 0, 0, 'Fechar', 20, '#ffffff').setStroke('#000000', 3)]);
    btn.setSize(140, 44).setInteractive({ useHandCursor: true });
    btn.on('pointerdown', () => this.close());
    c.add(btn);
    this.container = c;
  }
}
