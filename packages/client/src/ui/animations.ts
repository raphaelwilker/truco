import Phaser from 'phaser';
import type { GameEvent, Seat } from '@truco/engine';
import { applyEvent } from '../displayState';
import {
  CARD_BACK_KEY,
  DECK_POS,
  DEPTH,
  SCALE,
  VIRA_POS,
  cardTextureKey,
  handCardPositions,
  handScale,
  seatAnchor,
  tablePlayAngle,
  tablePlayPosition,
} from '../layout';
import { playBanner } from './Banner';
import { bannerText } from './stakeLabel';
import type { TableContext } from './TableContext';
import { playSfx } from './sfx';
import { makeText } from './text';

/** Depth of cards in flight, above everything resting on the table. */
const FLYING_DEPTH = 100;

/** All animation timings in ms. `zeroDurations()` (the `?fast=1` mode) sets every one to 0. */
export const DURATIONS = {
  shimmer: 420,
  dealFly: 240,
  dealStagger: 60,
  viraFlip: 170,
  play: 340,
  flip: 150,
  collectHold: 260,
  collect: 340,
  fade: 300,
  scorePulse: 220,
  banner: 1100,
  foldAway: 420,
  pop: 260,
};

export function zeroDurations(): void {
  for (const k of Object.keys(DURATIONS) as Array<keyof typeof DURATIONS>) DURATIONS[k] = 0;
}

type Targets = object | object[];

/** Phaser tween as a Promise (resolves on complete or stop). Zero duration applies the end state at once. */
export function tween(
  scene: Phaser.Scene,
  targets: Targets,
  props: Record<string, number>,
  duration: number,
  extra: { ease?: string; delay?: number; yoyo?: boolean; repeat?: number } = {},
): Promise<void> {
  if (duration <= 0) {
    if (!extra.yoyo) for (const t of Array.isArray(targets) ? targets : [targets]) Object.assign(t, props);
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    scene.tweens.add({
      targets,
      ...props,
      duration,
      ease: extra.ease ?? 'Cubic.easeOut',
      delay: extra.delay ?? 0,
      yoyo: extra.yoyo,
      repeat: extra.repeat,
      onComplete: () => resolve(),
      onStop: () => resolve(),
    });
  });
}

export function wait(scene: Phaser.Scene, ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => scene.time.delayedCall(ms, () => resolve()));
}

/** Plays the animation for one event and advances ctx.display. Unhandled events resolve at once. */
export async function playEvent(scene: Phaser.Scene, event: GameEvent, ctx: TableContext): Promise<void> {
  const before = ctx.display;
  ctx.display = applyEvent(before, event);
  switch (event.type) {
    case 'handStarted':
      return animateHandStarted(scene, event, ctx);
    case 'cardPlayed':
      return animateCardPlayed(scene, event, ctx, before);
    case 'folded':
      return animateFolded(scene, event, ctx, before);
    case 'trickEnded':
      return animateTrickEnded(scene, event, ctx);
    case 'handEnded':
      return animateHandEnded(scene, event, ctx);
    case 'betAccepted':
      ctx.renderHud();
      return;
    case 'betRequested':
    case 'betRaised':
      ctx.renderHud(); // a raise implicitly accepts the previous proposal, so Valendo may change
      await Promise.all([playBanner(scene, bannerText(event.stake)), pulseBadge(scene, ctx, event.seat)]);
      return;
    default:
      return; // elevenDecision: the dialog is driven by view.legal; matchEnded: nothing to animate
  }
}

/** Brief pulse of a seat's badge (any seat, bots included). */
async function pulseBadge(scene: Phaser.Scene, ctx: TableContext, seat: Seat): Promise<void> {
  const badge = ctx.badges.get(seat);
  if (!badge || DURATIONS.banner <= 0) return;
  const c = badge.container;
  await tween(scene, c, { scale: 1.35 }, 200, { ease: 'Sine.easeOut', yoyo: true, repeat: 2 });
  c.setScale(1);
}

async function animateHandStarted(
  scene: Phaser.Scene,
  e: Extract<GameEvent, { type: 'handStarted' }>,
  ctx: TableContext,
): Promise<void> {
  ctx.clearTable();
  ctx.clearHands();
  ctx.clearCentre();
  ctx.renderFolded();
  ctx.renderHud();
  const from = seatAnchor(e.dealer);
  const spawn = (x: number, y: number, depth: number): Phaser.GameObjects.Image =>
    scene.add.image(x, y, CARD_BACK_KEY).setScale(SCALE.side).setDepth(depth);

  // Shuffle shimmer: a small deck that wobbles at the dealer's seat.
  const deck = [0, 1, 2, 3].map((i) => spawn(from.x + i * 1.5, from.y - i * 1.5, 30 + i));
  await tween(scene, deck, { angle: 7 }, DURATIONS.shimmer / 4, { yoyo: true, repeat: 3, ease: 'Sine.easeInOut' });
  for (const d of deck) d.angle = 0;

  // Deal card by card, starting left of the dealer.
  playSfx(scene, 'cardDeal');
  const order = [1, 2, 3, 4].map((o) => ((e.dealer + o) % 4) as Seat);
  const dealt: Phaser.GameObjects.Image[] = [];
  const flights: Promise<void>[] = [];
  let n = 0;
  for (let round = 0; round < 3; round++) {
    for (const seat of order) {
      const target = handCardPositions(seat, 3)[round]!;
      const card = spawn(from.x, from.y, 40 + n).setAngle(from.angle);
      dealt.push(card);
      flights.push(
        tween(scene, card, { x: target.x, y: target.y, angle: target.angle, scaleX: handScale(seat), scaleY: handScale(seat) }, DURATIONS.dealFly, {
          delay: n * DURATIONS.dealStagger,
        }),
      );
      n++;
    }
  }
  await Promise.all(flights);
  for (const d of [...deck, ...dealt]) d.destroy();
  ctx.renderHands();

  // The deck lands in the middle of the felt and the vira slides out from under it, turning face-up.
  ctx.renderDeck();
  const back = scene.add
    .image(DECK_POS.x, DECK_POS.y, CARD_BACK_KEY)
    .setAngle(DECK_POS.angle)
    .setScale(SCALE.centre)
    .setDepth(DEPTH.vira);
  await tween(scene, back, { x: VIRA_POS.x, y: VIRA_POS.y, angle: VIRA_POS.angle }, DURATIONS.viraFlip, { ease: 'Sine.easeOut' });
  await tween(scene, back, { scaleX: 0 }, DURATIONS.viraFlip, { ease: 'Sine.easeIn' });
  back.destroy();
  ctx.renderVira();
  const vira = ctx.vira as Phaser.GameObjects.Image | null;
  if (vira) {
    vira.scaleX = 0;
    await tween(scene, vira, { scaleX: SCALE.centre }, DURATIONS.viraFlip, { ease: 'Sine.easeOut' });
  }
  if (e.special !== 'none') await playBanner(scene, e.special === 'iron' ? 'Mão de ferro' : 'Mão de onze', '#fff6d8', 64);
}

async function animateCardPlayed(
  scene: Phaser.Scene,
  e: Extract<GameEvent, { type: 'cardPlayed' }>,
  ctx: TableContext,
  before: TableContext['display'],
): Promise<void> {
  playSfx(scene, 'cardPlay'); // every play, human or bot
  const hand = before.hands[e.seat]!;
  const count = hand.size;
  const idx = hand.cards
    ? Math.max(0, hand.cards.findIndex((c) => c.rank === e.card.rank && c.suit === e.card.suit))
    : Math.floor(count / 2);
  const start = handCardPositions(e.seat, Math.max(1, count))[Math.min(idx, Math.max(0, count - 1))] ?? seatAnchor(e.seat);
  const faceDown = hand.cards === null;
  const scale = handScale(e.seat);
  const image = scene.add
    .image(start.x, start.y, faceDown ? CARD_BACK_KEY : cardTextureKey(e.card))
    .setAngle(start.angle)
    .setScale(scale)
    .setDepth(FLYING_DEPTH);
  ctx.hands.get(e.seat)!.update(ctx.display.hands[e.seat]!.cards, ctx.display.hands[e.seat]!.size);
  const order = ctx.tableSprites.length;
  ctx.tableSprites.push({ seat: e.seat, image });
  const pos = tablePlayPosition(e.seat);
  // shortest rotation (Phaser normalises angles to -180..180, so 180 -> 176 must not spin a full turn)
  const delta = ((((tablePlayAngle(e.seat) - image.angle + 540) % 360) + 360) % 360) - 180;
  await tween(scene, image, { x: pos.x, y: pos.y, angle: image.angle + delta, scaleX: SCALE.table, scaleY: SCALE.table }, DURATIONS.play);
  image.setDepth(50 + order);
  if (faceDown) {
    await tween(scene, image, { scaleX: 0 }, DURATIONS.flip, { ease: 'Sine.easeIn' });
    image.setTexture(cardTextureKey(e.card));
    await tween(scene, image, { scaleX: SCALE.table }, DURATIONS.flip, { ease: 'Sine.easeOut' });
  }
}

/**
 * The runner's remaining cards turn into face-down backs (even their own: nobody sees them) and slide to
 * the seat's hand anchor (the middle of where the hand was) while shrinking and fading; the badge dims with
 * the "Correu" label as they leave.
 */
async function animateFolded(
  scene: Phaser.Scene,
  e: Extract<GameEvent, { type: 'folded' }>,
  ctx: TableContext,
  before: TableContext['display'],
): Promise<void> {
  const count = before.hands[e.seat]!.size;
  const scale = handScale(e.seat);
  const backs = handCardPositions(e.seat, count).map((p, i) =>
    scene.add.image(p.x, p.y, CARD_BACK_KEY).setAngle(p.angle).setScale(scale).setDepth(FLYING_DEPTH + i),
  );
  ctx.hands.get(e.seat)!.update(null, 0);
  ctx.renderFolded();
  const to = seatAnchor(e.seat);
  await tween(scene, backs, { x: to.x, y: to.y, scaleX: SCALE.collect, scaleY: SCALE.collect, alpha: 0 }, DURATIONS.foldAway, { ease: 'Cubic.easeIn' });
  for (const b of backs) b.destroy();
}

async function animateTrickEnded(
  scene: Phaser.Scene,
  e: Extract<GameEvent, { type: 'trickEnded' }>,
  ctx: TableContext,
): Promise<void> {
  const sprites = ctx.tableSprites;
  ctx.tableSprites = [];
  const images = sprites.map((s) => s.image);
  await wait(scene, DURATIONS.collectHold);
  if (e.winner === null) {
    await tween(scene, images, { alpha: 0 }, DURATIONS.fade, { ease: 'Sine.easeIn' });
  } else {
    const to = seatAnchor(e.winner);
    await tween(scene, images, { x: to.x, y: to.y, scaleX: SCALE.collect, scaleY: SCALE.collect, alpha: 0 }, DURATIONS.collect, { ease: 'Cubic.easeIn' });
  }
  for (const im of images) im.destroy();
  ctx.renderHud();
}

async function animateHandEnded(
  scene: Phaser.Scene,
  e: Extract<GameEvent, { type: 'handEnded' }>,
  ctx: TableContext,
): Promise<void> {
  // Leftover cards (a hand that ended by running) fade away first.
  const sprites = ctx.tableSprites;
  ctx.tableSprites = [];
  if (sprites.length > 0) {
    await tween(scene, sprites.map((s) => s.image), { alpha: 0 }, DURATIONS.fade, { ease: 'Sine.easeIn' });
    for (const s of sprites) s.image.destroy();
  }
  ctx.renderHud();
  if (e.winner !== null && e.points > 0) ctx.hud.pulse(e.winner, DURATIONS.scorePulse);
  await wait(scene, DURATIONS.scorePulse);

  const text =
    e.winner === null
      ? 'Mão empatada: ninguém pontua'
      : `${e.winner === 0 ? 'Sua dupla' : 'A dupla adversária'} ganhou ${e.points} ${e.points === 1 ? 'ponto' : 'pontos'}${e.reason === 'tricks' ? '' : ' (correu)'}`;
  if (DURATIONS.banner <= 0) return;
  const banner = makeText(scene, 640, 360, text, 30, '#fff6d8', { backgroundColor: '#000000aa', padding: { x: 18, y: 10 } })
    .setDepth(200)
    .setAlpha(0);
  await tween(scene, banner, { alpha: 1 }, 180, { ease: 'Sine.easeOut' });
  await wait(scene, DURATIONS.banner);
  await tween(scene, banner, { alpha: 0 }, 220, { ease: 'Sine.easeIn' });
  banner.destroy();
}
