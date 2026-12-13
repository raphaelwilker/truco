import Phaser from 'phaser';
import type { PlayerView, Seat } from '@truco/engine';
import { DEPTH, SCALE, VIRA_POS, cardTextureKey, tablePlayAngle, tablePlayPosition } from '../layout';
import { emptyDisplay, fromView, type DisplayState } from '../displayState';
import { DeckPile } from './DeckPile';
import type { HandView } from './HandView';
import type { Hud } from './Hud';
import type { SeatBadge } from './SeatBadge';

export interface TableSprite {
  seat: Seat;
  image: Phaser.GameObjects.Image;
}

/** Everything the animations touch: the display state plus the objects that draw it. */
export class TableContext {
  display: DisplayState = emptyDisplay();
  tableSprites: TableSprite[] = [];
  vira: Phaser.GameObjects.Image | null = null;
  /** Face-down deck (a pile of card backs) lying on top of the vira. */
  deck: DeckPile | null = null;

  constructor(
    readonly scene: Phaser.Scene,
    readonly hands: Map<Seat, HandView>,
    readonly hud: Hud,
    readonly badges: Map<Seat, SeatBadge> = new Map(),
  ) {}

  renderHands(): void {
    for (const [seat, hv] of this.hands) {
      const h = this.display.hands[seat]!;
      hv.update(h.cards, h.size);
    }
  }

  /** Dims the badges of the seats that left the hand. */
  renderFolded(): void {
    for (const [seat, badge] of this.badges) badge.setFolded(this.display.folded[seat] ?? false);
  }

  clearHands(): void {
    for (const hv of this.hands.values()) hv.update(null, 0);
  }

  /** Draws the vira and the deck pile (the non-animated path; the deal animation stages them separately). */
  renderCentre(): void {
    this.clearCentre();
    if (!this.display.vira) return;
    this.renderVira();
    this.renderDeck();
  }

  renderVira(): void {
    this.vira?.destroy();
    this.vira = null;
    const c = this.display.vira;
    if (!c) return;
    this.vira = this.scene.add
      .image(VIRA_POS.x, VIRA_POS.y, cardTextureKey(c))
      .setAngle(VIRA_POS.angle)
      .setScale(SCALE.centre)
      .setDepth(DEPTH.vira);
  }

  renderDeck(): void {
    this.deck?.destroy();
    this.deck = new DeckPile(this.scene);
  }

  /** Removes the vira and the deck pile. */
  clearCentre(): void {
    this.vira?.destroy();
    this.vira = null;
    this.deck?.destroy();
    this.deck = null;
  }

  renderHud(): void {
    this.hud.update(this.display);
  }

  clearTable(): void {
    for (const t of this.tableSprites) t.image.destroy();
    this.tableSprites = [];
  }

  renderTable(): void {
    this.clearTable();
    this.display.table.forEach((p, i) => {
      const pos = tablePlayPosition(p.seat);
      const image = this.scene.add
        .image(pos.x, pos.y, cardTextureKey(p.card))
        .setAngle(tablePlayAngle(p.seat))
        .setScale(SCALE.table)
        .setDepth(50 + i);
      this.tableSprites.push({ seat: p.seat, image });
    });
  }

  /** Throws away what is on screen and redraws everything from `view`. */
  rebuild(view: PlayerView): void {
    this.display = fromView(view);
    this.renderHands();
    this.renderFolded();
    this.renderCentre();
    this.renderHud();
    this.renderTable();
  }
}
