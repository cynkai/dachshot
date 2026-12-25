/** Milliseconds that something may take to come before it is not waited for any more. */
const SLOW = 1500;
/** The longest wait for a page that never comes to rest. */
const RESTLESS = 4000;

/** What can still change what a page looks like. */
const VISIBLE = new Set(['document', 'stylesheet', 'image', 'font', 'script', 'xhr', 'fetch']);

/** What is on its way to a page. Requests can be known by anything that is the same at their beginning and at their end. */
export class Traffic {
  private readonly open = new Map<unknown, { kind: string; since: number; isHopeless: boolean }>();
  private patience = SLOW;
  /** When something was asked for or came in for the last time. */
  last = Date.now();

  begin(request: unknown, type: string): void {
    const kind = type.toLowerCase();
    if (!VISIBLE.has(kind)) return;
    this.open.set(request, { kind, since: Date.now(), isHopeless: false });
    this.last = Date.now();
  }

  end(request: unknown): void {
    if (this.open.delete(request)) this.last = Date.now();
  }

  /** Whether there are pictures on their way. */
  get hasPictures(): boolean {
    return [...this.open.values()].some(({ kind }) => kind === 'image');
  }

  /**
   * Waits until nothing is on its way any more, and nothing has come for so many milliseconds. Some requests are
   * never answered. Whoever has waited in vain waits less the next time. Only if patience is asked for, each of
   * them gets four seconds.
   */
  async rest(quiet = 0, isPatient = false): Promise<void> {
    const start = Date.now();
    for (let now = start; now - start < RESTLESS; now = Date.now()) {
      const late = [...this.open.values()].filter(({ since, isHopeless }) => !isHopeless && now - since >= this.patience);
      for (const request of late) request.isHopeless = true;
      if (late.length > 0) this.patience /= 2;
      const isComing = [...this.open.values()].some(({ since, isHopeless }) => (isPatient ? now - since < RESTLESS : !isHopeless));
      if (!isComing && now - this.last >= quiet) return;
      await sleep(30);
    }
  }
}

export function sleep(time: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, time));
}
