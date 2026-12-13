import Phaser from 'phaser';
import type { Action } from '@truco/engine';
import { SCALE, cardTextureKey } from '../layout';
import type { BetDialogModel, ElevenDialogModel } from '../dialogModel';
import { makeText } from './text';

/**
 * Dialogs live in the lower-right corner, clear of the felt, so the trick cards, the vira and the hands stay
 * visible while the player decides. The bet dialog is a compact strip; the eleven dialog grows upwards.
 */
const BET_BOX = { x: 1075, y: 650, w: 370, h: 130 } as const;
const ELEVEN_BOX = { x: 1075, y: 495, w: 380, h: 440 } as const;
const COLORS = { accept: 0x2e9b4d, raise: 0xe39a1c, run: 0xd8322f, play: 0x2e9b4d } as const;

/** Shared non-blocking corner panel: a rounded box with a title and a row of buttons. Rebuilt whenever the model changes. */
abstract class Dialog {
  private container: Phaser.GameObjects.Container | null = null;
  private key = '';
  private buttons: { label: string; x: number; y: number }[] = [];
  onChoose: (action: Action) => void = () => {};

  constructor(
    protected readonly scene: Phaser.Scene,
    private readonly anchor: { x: number; y: number },
  ) {}

  get visible(): boolean {
    return this.container !== null;
  }

  protected show(key: string, build: (c: Phaser.GameObjects.Container) => void): void {
    if (this.key === key && this.container) return;
    this.hide();
    this.key = key;
    const c = this.scene.add.container(this.anchor.x, this.anchor.y).setDepth(150);
    build(c);
    this.container = c;
  }

  hide(): void {
    this.container?.destroy();
    this.container = null;
    this.key = '';
    this.buttons = [];
  }

  /** Current buttons in stage coordinates (DEV/test hook); empty when hidden. */
  buttonPoints(): { label: string; x: number; y: number }[] {
    return this.buttons.map((b) => ({ label: b.label, x: this.anchor.x + b.x, y: this.anchor.y + b.y }));
  }

  protected panel(c: Phaser.GameObjects.Container, w: number, h: number): void {
    const g = this.scene.add.graphics();
    g.fillStyle(0x000000, 0.45).fillRoundedRect(-w / 2 + 4, -h / 2 + 8, w, h, 20);
    g.fillStyle(0x1b120b, 0.96).fillRoundedRect(-w / 2, -h / 2, w, h, 20);
    g.lineStyle(3, 0xd9a441, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, 20);
    c.add(g);
  }

  protected button(c: Phaser.GameObjects.Container, x: number, y: number, label: string, fill: number, action: Action): void {
    this.buttons.push({ label, x, y });
    const w = 112;
    const h = 44;
    const g = this.scene.add.graphics();
    g.fillStyle(0x000000, 0.4).fillRoundedRect(-w / 2 + 2, -h / 2 + 4, w, h, 12);
    g.fillStyle(fill, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 12);
    g.lineStyle(2, 0xffffff, 0.4).strokeRoundedRect(-w / 2, -h / 2, w, h, 12);
    const t = makeText(this.scene, 0, 0, label, 19, '#ffffff').setStroke('#000000', 3);
    const b = this.scene.add.container(x, y, [g, t]).setSize(w, h);
    b.setInteractive({ useHandCursor: true });
    b.on('pointerdown', () => this.onChoose(action));
    b.on('pointerover', () => b.setScale(1.06));
    b.on('pointerout', () => b.setScale(1));
    c.add(b);
  }
}

/** Aceitar / Aumentar / Correr (Aumentar exists only when the model has a raise option). */
export class BetDialog extends Dialog {
  /** `names` gives the seat names in screen order (who "pede"); online they can change during the match. */
  constructor(
    scene: Phaser.Scene,
    private readonly names: () => readonly string[],
  ) {
    super(scene, BET_BOX);
  }

  sync(model: BetDialogModel | null): void {
    if (!model) return this.hide();
    this.show(JSON.stringify(model), (c) => {
      this.panel(c, BET_BOX.w, BET_BOX.h);
      c.add(makeText(this.scene, 0, -48, `${this.names()[model.requester] ?? ''} pede`, 15, '#c9b89f'));
      c.add(makeText(this.scene, 0, -20, model.text, 28, '#ffd24a'));
      const n = model.options.length;
      model.options.forEach((o, i) => this.button(c, (i - (n - 1) / 2) * 120, 32, o.label, COLORS[o.kind], o.action));
    });
  }
}

/** Mão de onze: the vira and manilha, the partner's cards face-up, plus Jogar / Correr. */
export class ElevenDialog extends Dialog {
  constructor(scene: Phaser.Scene) {
    super(scene, ELEVEN_BOX);
  }

  sync(model: ElevenDialogModel | null): void {
    if (!model) return this.hide();
    this.show(JSON.stringify(model), (c) => {
      const { w, h } = ELEVEN_BOX;
      this.panel(c, w, h);
      const top = -h / 2;
      c.add(makeText(this.scene, 0, top + 30, 'Mão de onze', 28, '#ffd24a'));
      // Vira + manilha: the information the decision depends on.
      c.add(makeText(this.scene, 0, top + 72, 'Vira e manilha:', 15, '#c9b89f'));
      if (model.vira) c.add(this.scene.add.image(-60, top + 150, cardTextureKey(model.vira)).setScale(SCALE.centre));
      if (model.manilha) {
        c.add(makeText(this.scene, 50, top + 130, 'Manilha', 15, '#c9b89f'));
        c.add(makeText(this.scene, 50, top + 168, model.manilha, 44, '#ffffff').setStroke('#000000', 4));
      }
      // Partner's cards.
      c.add(makeText(this.scene, 0, top + 252, 'Cartas do seu parceiro:', 15, '#c9b89f'));
      const n = model.partnerCards.length;
      model.partnerCards.forEach((card, i) => {
        c.add(this.scene.add.image((i - (n - 1) / 2) * 96, top + 320, cardTextureKey(card)).setScale(SCALE.dialogPartner));
      });
      const m = model.options.length;
      model.options.forEach((o, i) => this.button(c, (i - (m - 1) / 2) * 124, top + h - 34, o.label, o.play ? COLORS.play : COLORS.run, o.action));
    });
  }
}
