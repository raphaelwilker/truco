import { describe, expect, it } from 'vitest';
import { CHAT_MAX_CHARS, capCodePoints } from '../src/ui/chatText';

describe('capCodePoints', () => {
  it('keeps text up to the limit', () => {
    expect(capCodePoints('oi', 200)).toBe('oi');
    expect(capCodePoints('a'.repeat(200), CHAT_MAX_CHARS)).toHaveLength(200);
  });

  it('cuts at the limit counting code points, so emoji are not cut early', () => {
    const emoji = '😛'.repeat(200); // 400 UTF-16 units, 200 code points
    expect(capCodePoints(emoji, 200)).toBe(emoji);
    expect(capCodePoints(emoji + '😛', 200)).toBe(emoji);
    expect(capCodePoints('a'.repeat(201), 200)).toBe('a'.repeat(200));
  });

  it('never splits a surrogate pair', () => {
    expect(capCodePoints('ab😛c', 3)).toBe('ab😛');
  });
});
