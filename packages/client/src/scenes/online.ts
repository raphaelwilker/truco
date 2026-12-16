import Phaser from 'phaser';
import { STAGE } from '../layout';
import type { NetworkSession } from '../network/NetworkSession';
import { seatDisplay, type SeatDisplay } from '../ui/seatNames';
import { bigButton } from '../ui/bigButton';
import { makeText } from '../ui/text';
import type { TableSceneData } from './TableScene';
import { devExpose } from '../devHooks';
import { badgeLabel } from '../ui/badgeLabel';

/** Lobby and online End scenes get the session that holds the seat; it outlives every scene. */
export interface OnlineSceneData {
  session: NetworkSession;
}

/** Whether this browser holds the creator role right now (it moves when the creator drops). */
export function isCreator(session: NetworkSession): boolean {
  const room = session.lastRoom;
  return room !== null && session.seat !== null && room.creatorSeat === session.seat;
}

/** Seat names for the session's room, in screen order. */
export function onlineSeats(session: NetworkSession): SeatDisplay {
  const room = session.lastRoom;
  if (!room || session.seat === null) return { names: ['Você', 'Bot', 'Bot', 'Bot'], bots: [false, true, true, true] };
  return seatDisplay(room, session.seat);
}

/** Opens the table on the session's room; its transport claims every update not shown yet. */
export function startOnlineTable(scene: Phaser.Scene, session: NetworkSession): void {
  const data: TableSceneData = { mode: 'online', transport: session.transport(), seats: onlineSeats(session), session };
  scene.scene.start('Table', data);
}

/** Runs the unsubscribe functions when the scene shuts down (Phaser reuses scene instances; the session stays). */
export function untilShutdown(scene: Phaser.Scene, ...unsubscribe: Array<() => void>): void {
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    for (const off of unsubscribe) off();
  });
}

/** Leaves the room for good (the stored session is dropped) and goes back to the menu. */
export function leaveToMenu(scene: Phaser.Scene, session: NetworkSession): void {
  session.leave();
  scene.scene.start('Menu');
}

/**
 * "Reconectando…" over the scene while the session gets its seat back; when the session is lost for good,
 * back to the menu with the reason.
 */
export function watchConnection(scene: Phaser.Scene, session: NetworkSession): void {
  const dim = scene.add.rectangle(STAGE.width / 2, STAGE.height / 2, STAGE.width, STAGE.height, 0x000000, 0.55).setDepth(900);
  dim.setInteractive(); // swallows clicks while reconnecting
  const label = makeText(scene, STAGE.width / 2, STAGE.height / 2 - 30, 'Reconectando…', 44, '#ffd24a').setStroke('#1a0f07', 8).setDepth(901);
  // Giving up on the room.
  const leave = bigButton(scene, STAGE.width / 2, STAGE.height / 2 + 70, 'Sair', () => leaveToMenu(scene, session), {
    width: 200,
    height: 58,
    fontSize: 26,
  }).setDepth(902);
  const show = (on: boolean): void => {
    dim.setVisible(on);
    label.setVisible(on);
    leave.setVisible(on);
    if (on) dim.setInteractive();
    else dim.disableInteractive();
  };
  const apply = (): void => {
    const s = session.status;
    if (s.kind === 'lost') scene.scene.start('Menu', { notice: s.reason, code: s.prefillCode });
    else show(s.kind === 'reconnecting');
  };
  apply();
  untilShutdown(scene, session.onStatus(apply));
}

/** Dev hooks on the session for the browser checks (`__trucoNet`). */
export function exposeSessionHooks(session: NetworkSession): void {
  devExpose('__trucoNet', {
    status: () => session.status.kind,
    room: () => session.lastRoom,
    seat: () => session.seat,
    drop: () => session.debugDropConnection(),
  });
  devExpose('__trucoChat', {
    badge: () => badgeLabel(session.chat.unread),
    open: () => session.chat.open,
    // The lines as drawn by the open scene's chat panel (it renders them even while closed).
    lines: () => [...(document.querySelector('[data-chat=list]')?.children ?? [])].map((c) => c.textContent ?? ''),
    state: () => ({ unread: session.chat.unread, open: session.chat.open, messages: session.chat.messages.length }),
  });
}
