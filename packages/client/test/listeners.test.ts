import { describe, expect, it, vi } from 'vitest';
import { Listeners } from '../src/network/listeners';

describe('Listeners', () => {
  it('emits to every callback until it unsubscribes; a throwing one does not stop the rest', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const l = new Listeners<number>('test');
    const got: number[] = [];
    l.add(() => {
      throw new Error('boom');
    });
    const off = l.add((x) => got.push(x));
    l.emit(1);
    off();
    l.emit(2);
    expect(got).toEqual([1]);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
