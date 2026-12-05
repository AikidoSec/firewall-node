export class Deadline {
  private readonly end: number;

  constructor(ms: number) {
    this.end = performance.now() + ms;
  }

  hasPassed(): boolean {
    return this.remainingMs() <= 0;
  }

  remainingMs(): number {
    return Math.max(0, Math.floor(this.end - performance.now()));
  }
}
