import Phaser from 'phaser';
import { FONT } from './text';

/** A plain HTML text field over the canvas (Phaser DOM element: it follows the canvas scaling, gone with the scene). */
export function textInput(
  scene: Phaser.Scene,
  x: number,
  y: number,
  opts: { width: number; maxLength: number; placeholder: string; value?: string; upperCase?: boolean; id?: string },
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = opts.maxLength;
  input.placeholder = opts.placeholder;
  input.value = opts.value ?? '';
  input.autocomplete = 'off';
  input.spellcheck = false;
  if (opts.id) input.id = opts.id;
  Object.assign(input.style, {
    width: `${opts.width}px`,
    height: '44px',
    boxSizing: 'border-box',
    padding: '0 14px',
    borderRadius: '12px',
    border: '2px solid #f2d27a',
    background: '#1b120b',
    color: '#f7f1df',
    font: `bold 20px ${FONT}`,
    textAlign: 'center',
    outline: 'none',
    textTransform: opts.upperCase ? 'uppercase' : 'none',
    letterSpacing: opts.upperCase ? '4px' : 'normal',
  } satisfies Partial<CSSStyleDeclaration>);
  scene.add.dom(x, y, input);
  return input;
}
