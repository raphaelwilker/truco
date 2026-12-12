import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventQueue } from '../src/eventQueue';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('EventQueue', () => {
  afterEach(() => vi.restoreAllMocks());

  it('runs tasks in order even when the first takes longer', async () => {
    const q = new EventQueue();
    const log: string[] = [];
    q.enqueue(async () => {
      await sleep(20);
      log.push('a');
    });
    q.enqueue(async () => {
      log.push('b');
    });
    await new Promise<void>((r) => q.onIdle(r));
    expect(log).toEqual(['a', 'b']);
  });

  it('is busy while running and fires onIdle when drained', async () => {
    const q = new EventQueue();
    expect(q.busy).toBe(false);
    let idle = 0;
    q.onIdle(() => idle++);
    q.enqueue(() => sleep(5));
    expect(q.busy).toBe(true);
    await new Promise<void>((r) => q.onIdle(r));
    expect(q.busy).toBe(false);
    expect(idle).toBe(1);
  });

  it('keeps running after a task rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const q = new EventQueue();
    const log: string[] = [];
    q.enqueue(async () => {
      throw new Error('boom');
    });
    q.enqueue(async () => {
      log.push('after');
    });
    await new Promise<void>((r) => q.onIdle(r));
    expect(log).toEqual(['after']);
    expect(q.busy).toBe(false);
  });

  it('a throwing onIdle callback does not skip the remaining callbacks or reject', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const q = new EventQueue();
    const seen: string[] = [];
    q.onIdle(() => {
      throw new Error('idle boom');
    });
    q.onIdle(() => seen.push('second'));
    q.enqueue(async () => {});
    await sleep(10);
    expect(seen).toEqual(['second']);
    expect(err).toHaveBeenCalled();
    expect(q.busy).toBe(false);
  });
});
