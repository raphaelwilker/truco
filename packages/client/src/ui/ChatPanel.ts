import Phaser from 'phaser';
import { STAGE } from '../layout';
import type { NetworkSession } from '../network/NetworkSession';
import { untilShutdown } from '../scenes/online';
import { FONT } from './text';
import { CHAT_MAX_CHARS, capCodePoints } from './chatText';

/**
 * HTML `maxLength` counts UTF-16 units (an emoji is 2), so it is only a safety net: the real cap is
 * CHAT_MAX_CHARS code points, as on the server, applied on every input.
 */
const INPUT_MAX_LENGTH = CHAT_MAX_CHARS * 2;
/** Over the table, below the "Reconectando…" overlay. */
const DEPTH = 800;
const WIDTH = 640;
const LIST_HEIGHT = 380;

/**
 * Modal room chat: the session's messages ("Nome: texto", newest at the bottom), a text field and "Enviar".
 * Every piece of player text goes in through `textContent`, never as HTML. The HTML part is hidden, not
 * destroyed, on close, so a draft survives reopening. Gone with the scene.
 */
export class ChatPanel {
  private readonly blocker: Phaser.GameObjects.Rectangle;
  private readonly dom: Phaser.GameObjects.DOMElement;
  private readonly list: HTMLDivElement;
  private readonly input: HTMLInputElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly error: HTMLDivElement;
  private sending = false;
  private opened = false;
  private destroyed = false;
  private readonly unsubscribe: Array<() => void> = [];
  /** Esc closes the chat wherever the focus is (listened to only while open). */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.close();
  };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly session: NetworkSession,
  ) {
    // Full-screen backdrop: swallows clicks on the table; clicking it closes the chat.
    this.blocker = scene.add
      .rectangle(STAGE.width / 2, STAGE.height / 2, STAGE.width, STAGE.height, 0x000000, 0.6)
      .setDepth(DEPTH)
      .setVisible(false);
    this.blocker.on('pointerdown', () => this.close());

    const panel = el('div', {
      width: `${WIDTH}px`,
      boxSizing: 'border-box',
      padding: '18px 22px',
      borderRadius: '20px',
      border: '3px solid #d9a441',
      background: 'rgba(27, 18, 11, 0.97)',
      color: '#f7f1df',
      font: `bold 18px ${FONT}`,
      boxShadow: '4px 8px 0 rgba(0, 0, 0, 0.45)',
    });
    const header = el('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' });
    const title = el('div', { color: '#ffd24a', fontSize: '28px' });
    title.textContent = 'Conversa da sala';
    const closeButton = button('Fechar', { background: '#4a3320', fontSize: '16px', padding: '6px 14px' });
    closeButton.addEventListener('click', () => this.close());
    header.append(title, closeButton);
    this.list = el('div', {
      height: `${LIST_HEIGHT}px`,
      overflowY: 'auto',
      padding: '10px 12px',
      borderRadius: '12px',
      background: 'rgba(0, 0, 0, 0.35)',
      fontWeight: 'normal',
      fontSize: '17px',
      lineHeight: '1.35',
      overflowWrap: 'anywhere',
      whiteSpace: 'pre-wrap',
    });
    this.list.dataset.chat = 'list';
    const row = el('div', { display: 'flex', gap: '10px', marginTop: '12px' });
    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.maxLength = INPUT_MAX_LENGTH;
    this.input.placeholder = 'Escreva uma mensagem';
    this.input.autocomplete = 'off';
    this.input.id = 'truco-chat-input';
    Object.assign(this.input.style, {
      flex: '1',
      height: '44px',
      boxSizing: 'border-box',
      padding: '0 14px',
      borderRadius: '12px',
      border: '2px solid #f2d27a',
      background: '#1b120b',
      color: '#f7f1df',
      font: `normal 18px ${FONT}`,
      outline: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    this.input.addEventListener('keydown', (e) => {
      // Enter while an IME is composing only confirms the composition.
      if (e.key === 'Enter' && !e.isComposing) void this.send();
    });
    this.input.addEventListener('input', () => {
      const capped = capCodePoints(this.input.value, CHAT_MAX_CHARS);
      if (capped !== this.input.value) this.input.value = capped;
      this.showError('');
    });
    this.sendButton = button('Enviar', { background: '#e39a1c', fontSize: '18px', padding: '0 20px' });
    this.sendButton.id = 'truco-chat-send';
    this.sendButton.addEventListener('click', () => void this.send());
    row.append(this.input, this.sendButton);
    this.error = el('div', { minHeight: '20px', marginTop: '8px', color: '#ffb4a8', fontSize: '15px' });
    this.error.dataset.chat = 'error';
    panel.append(header, this.list, row, this.error);
    this.dom = scene.add.dom(STAGE.width / 2, STAGE.height / 2, panel).setDepth(DEPTH + 1).setVisible(false);

    this.unsubscribe.push(
      session.chat.onChange(() => this.renderList()),
      // "Reconectando…" (drawn on the canvas) must not hide behind the HTML panel.
      session.onStatus((s) => s.kind !== 'online' && this.close()),
    );
    untilShutdown(scene, () => this.destroy());
    this.renderList();
  }

  get isOpen(): boolean {
    return this.opened;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** Debug/tests: the lines as shown in the list. */
  lines(): string[] {
    return [...this.list.children].map((c) => c.textContent ?? '');
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    // A chat left open by a scene change must not keep counting everything as read.
    if (this.opened) this.session.chat.setOpen(false);
    this.opened = false;
    for (const off of this.unsubscribe) off();
    document.removeEventListener('keydown', this.onKey);
    this.blocker.destroy();
    this.dom.destroy();
  }

  private open(): void {
    if (this.destroyed || this.opened) return;
    this.opened = true;
    this.blocker.setVisible(true).setInteractive();
    this.dom.setVisible(true);
    this.session.chat.setOpen(true);
    document.addEventListener('keydown', this.onKey);
    this.renderList();
    this.input.focus();
  }

  private close(): void {
    if (this.destroyed || !this.opened) return;
    this.opened = false;
    this.blocker.setVisible(false).disableInteractive();
    this.dom.setVisible(false);
    this.input.blur();
    document.removeEventListener('keydown', this.onKey);
    this.session.chat.setOpen(false);
  }

  private renderList(): void {
    if (this.destroyed) return;
    const lines = this.session.chat.messages.map((m) => {
      const line = el('div', { marginBottom: '4px' });
      const name = el('span', { fontWeight: 'bold', color: m.mine ? '#ffd24a' : '#9fd3ff' });
      name.textContent = `${m.name}: `;
      const text = el('span', {});
      text.textContent = m.text;
      line.append(name, text);
      return line;
    });
    this.list.replaceChildren(...lines);
    this.list.scrollTop = this.list.scrollHeight;
  }

  private async send(): Promise<void> {
    const text = capCodePoints(this.input.value, CHAT_MAX_CHARS).trim();
    if (this.sending || text === '') return;
    this.sending = true;
    this.sendButton.disabled = true;
    const ack = await this.session.sendChat(text);
    this.sending = false;
    if (this.destroyed) return;
    this.sendButton.disabled = false;
    if (ack.ok) {
      this.input.value = '';
      this.showError('');
    } else this.showError(ack.reason);
    this.input.focus();
  }

  private showError(reason: string): void {
    this.error.textContent = reason;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration>): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  return node;
}

function button(label: string, style: Partial<CSSStyleDeclaration>): HTMLButtonElement {
  const b = el('button', {
    border: '2px solid #f2d27a',
    borderRadius: '12px',
    color: '#ffffff',
    font: `bold 18px ${FONT}`,
    cursor: 'pointer',
    ...style,
  });
  b.type = 'button';
  b.textContent = label;
  return b;
}
