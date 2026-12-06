import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceSaver, type SaveStatus } from "@/lib/workspace-saver";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(write: (snapshot: string) => Promise<void>) {
  const statuses: SaveStatus[] = [];
  const saver = new WorkspaceSaver<string>({
    write,
    onStatusChange: (status) => statuses.push(status),
    delayMs: 400,
    maxWaitMs: 2000
  });
  return { saver, statuses };
}

describe("WorkspaceSaver", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("writes only the latest snapshot once changes pause", async () => {
    const write = vi.fn(async () => {});
    const { saver, statuses } = setup(write);

    saver.schedule("a");
    await vi.advanceTimersByTimeAsync(200);
    saver.schedule("ab");
    await vi.advanceTimersByTimeAsync(200);
    saver.schedule("abc");
    expect(write).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(400);

    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith("abc");
    expect(statuses).toEqual(["saving", "saved"]);
  });

  it("still writes during a long uninterrupted burst of changes", async () => {
    const write = vi.fn(async () => {});
    const { saver } = setup(write);

    for (let elapsed = 0; elapsed < 2500; elapsed += 100) {
      saver.schedule(`v${elapsed}`);
      await vi.advanceTimersByTimeAsync(100);
    }

    expect(write).toHaveBeenCalled();
  });

  it("never overlaps writes, and writes a change made mid-write right after", async () => {
    const first = deferred();
    const write = vi.fn((snapshot: string) => (snapshot === "a" ? first.promise : Promise.resolve()));
    const { saver, statuses } = setup(write);

    saver.schedule("a");
    await vi.advanceTimersByTimeAsync(400);
    saver.schedule("b");
    const flushed = saver.flush();
    expect(write).toHaveBeenCalledTimes(1);

    first.resolve();
    await flushed;

    expect(write.mock.calls.map(([snapshot]) => snapshot)).toEqual(["a", "b"]);
    expect(statuses).toEqual(["saving", "saved"]);
  });

  it("reports a failed write, and recovers on the next successful one", async () => {
    let fail = true;
    const write = vi.fn(async () => {
      if (fail) {
        throw new Error("quota");
      }
    });
    const { saver, statuses } = setup(write);

    saver.schedule("a");
    await vi.advanceTimersByTimeAsync(400);
    expect(saver.currentStatus).toBe("failed");

    fail = false;
    saver.schedule("b");
    await vi.advanceTimersByTimeAsync(400);

    expect(statuses).toEqual(["saving", "failed", "saving", "saved"]);
  });

  it("does not report a failure that a newer write already superseded", async () => {
    const first = deferred();
    const write = vi.fn((snapshot: string) => (snapshot === "a" ? first.promise : Promise.resolve()));
    const { saver, statuses } = setup(write);

    saver.schedule("a");
    await vi.advanceTimersByTimeAsync(400);
    saver.schedule("b");
    first.reject(new Error("quota"));
    await saver.flush();

    expect(statuses).toEqual(["saving", "saved"]);
  });

  it("flush writes immediately without waiting for the pause", async () => {
    const write = vi.fn(async () => {});
    const { saver } = setup(write);

    saver.schedule("a");
    await saver.flush();

    expect(write).toHaveBeenCalledWith("a");
    expect(saver.currentStatus).toBe("saved");
  });
});
