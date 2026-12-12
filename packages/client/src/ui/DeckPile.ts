import Phaser from 'phaser';
import { CARD_BACK_KEY, DECK_POS, DEPTH, SCALE, SHADOW_KEY, PILE, pileLayers } from '../layout';

/** Tint of the bottom layer; each layer up is lighter, so the visible edges of the lower cards read as a darker side. */
const BOTTOM_SHADE = 0x80;

/** The face-down deck as a stack of card backs with a soft shadow. One Container, so it moves, flips and is destroyed as a whole. */
export class DeckPile extends Phaser.GameObjects.Container {
  constructor(scene: Phaser.Scene) {
    super(scene, DECK_POS.x, DECK_POS.y);
    this.setAngle(DECK_POS.angle).setDepth(DEPTH.deck);
    this.add(scene.add.image(PILE.shadow.x, PILE.shadow.y, SHADOW_KEY).setScale(SCALE.centre));
    const layers = pileLayers();
    layers.forEach((l, i) => {
      const lift = layers.length > 1 ? i / (layers.length - 1) : 1;
      const v = Math.round(BOTTOM_SHADE + (0xff - BOTTOM_SHADE) * lift);
      const card = scene.add.image(l.x, l.y, CARD_BACK_KEY).setAngle(l.angle).setScale(SCALE.centre);
      if (i < layers.length - 1) card.setTint(Phaser.Display.Color.GetColor(v, v, v));
      this.add(card);
    });
    scene.add.existing(this);
  }
}
