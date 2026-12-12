/** Runs async tasks strictly one after another; a rejected task never stalls the queue. */
export class EventQueue {
  private tasks: Array<() => Promise<void>> = [];
  private running = false;
  private idleCbs: Array<() => void> = [];

  get busy(): boolean {
    return this.running || this.tasks.length > 0;
  }

  enqueue(task: () => Promise<void>): void {
    this.tasks.push(task);
    if (!this.running) void this.drain();
  }

  onIdle(cb: () => void): void {
    this.idleCbs.push(cb);
  }

  private async drain(): Promise<void> {
    this.running = true;
    while (this.tasks.length > 0) {
      const task = this.tasks.shift() as () => Promise<void>;
      try {
        await task();
      } catch (e) {
        console.error('EventQueue task failed', e);
      }
    }
    this.running = false;
    for (const cb of [...this.idleCbs]) {
      try {
        cb();
      } catch (e) {
        console.error('EventQueue onIdle callback failed', e);
      }
    }
  }
}
