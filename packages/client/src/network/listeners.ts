/** A list of callbacks: `add` returns its unsubscribe; `emit` calls each one, and a throwing one does not stop the rest. */
export class Listeners<T> {
  private callbacks: Array<(x: T) => void> = [];

  constructor(private readonly label: string) {}

  add(cb: (x: T) => void): () => void {
    this.callbacks.push(cb);
    return () => {
      this.callbacks = this.callbacks.filter((x) => x !== cb);
    };
  }

  emit(x: T): void {
    for (const cb of [...this.callbacks]) {
      try {
        cb(x);
      } catch (e) {
        console.error(`${this.label} listener failed`, e);
      }
    }
  }
}
