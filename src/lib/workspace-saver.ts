export type SaveStatus = "saved" | "saving" | "failed";

interface WorkspaceSaverOptions<T> {
  write: (snapshot: T) => Promise<void>;
  onStatusChange: (status: SaveStatus) => void;
  /** Quiet period after the last change before writing. */
  delayMs: number;
  /** Continuous changes (a long burst of typing) still write at least this often. */
  maxWaitMs: number;
}

/**
 * Debounced, serialized persistence. Saving used to run synchronously on
 * every state change — validate, serialize and write the whole workspace on
 * each keystroke. This keeps only the latest snapshot, writes it after a
 * pause, never runs two writes at once, and reports one status the UI can show.
 */
export class WorkspaceSaver<T> {
  private readonly options: WorkspaceSaverOptions<T>;
  private pending: { snapshot: T } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstPendingAt = 0;
  private inFlight: Promise<void> | null = null;
  private status: SaveStatus = "saved";

  constructor(options: WorkspaceSaverOptions<T>) {
    this.options = options;
  }

  get currentStatus(): SaveStatus {
    return this.status;
  }

  schedule(snapshot: T) {
    const now = Date.now();
    if (!this.pending) {
      this.firstPendingAt = now;
    }

    this.pending = { snapshot };
    this.setStatus("saving");
    clearTimeout(this.timer);
    const remainingMaxWait = this.firstPendingAt + this.options.maxWaitMs - now;
    this.timer = setTimeout(() => void this.flush(), Math.max(0, Math.min(this.options.delayMs, remainingMaxWait)));
  }

  /** Writes whatever is pending now; resolves once nothing is pending or in flight. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;

    this.inFlight ??= this.drain().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async drain() {
    while (this.pending) {
      const { snapshot } = this.pending;
      this.pending = null;
      let succeeded = true;

      try {
        await this.options.write(snapshot);
      } catch (error) {
        succeeded = false;
        console.error("Couldn’t save the workspace:", error);
      }

      // A change that arrived mid-write is written next and decides the
      // status; a failure is only reported if it is the latest word.
      if (!this.hasPending()) {
        this.setStatus(succeeded ? "saved" : "failed");
      }
    }
  }

  // A method, not a field read: `schedule` can refill `pending` while a write is awaited.
  private hasPending(): boolean {
    return this.pending !== null;
  }

  private setStatus(status: SaveStatus) {
    if (status !== this.status) {
      this.status = status;
      this.options.onStatusChange(status);
    }
  }
}
