import { describe, expect, it } from 'vitest';
import { badgeLabel } from '../src/ui/badgeLabel';

describe('badgeLabel', () => {
  it('is empty with nothing unread', () => {
    expect(badgeLabel(0)).toBe('');
    expect(badgeLabel(-3)).toBe('');
  });

  it('shows 1 to 8 as the number', () => {
    expect(badgeLabel(1)).toBe('1');
    expect(badgeLabel(8)).toBe('8');
  });

  it('shows +9 from 9 up', () => {
    expect(badgeLabel(9)).toBe('+9');
    expect(badgeLabel(25)).toBe('+9');
  });
});
