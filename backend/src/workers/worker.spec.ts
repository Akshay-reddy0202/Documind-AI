import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockClose } = vi.hoisted(() => ({
  mockClose: vi.fn<() => Promise<void>>(async () => undefined),
}));

vi.mock("./document.worker.js", () => ({
  documentWorker: {
    close: mockClose,
  },
}));

function createDeferred(): {
  promise: Promise<void>;
  resolve: () => void;
} {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("worker entrypoint", () => {
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let processExitSpy: ReturnType<typeof vi.spyOn>;
  let processOnSpy: ReturnType<typeof vi.spyOn>;
  let signalHandlers: Map<NodeJS.Signals, () => void>;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockClose.mockResolvedValue(undefined);

    signalHandlers = new Map<NodeJS.Signals, () => void>();

    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);

    processExitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(((_code?: string | number | null) => {
        return undefined as never;
      }) as typeof process.exit);

    const originalProcessOn = process.on.bind(process);
    processOnSpy = vi.spyOn(process, "on").mockImplementation(((
      event: string | symbol,
      listener: (...args: unknown[]) => void,
    ) => {
      if (event === "SIGINT" || event === "SIGTERM") {
        signalHandlers.set(event, listener as () => void);
        return process;
      }
      return originalProcessOn(event, listener);
    }) as typeof process.on);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs "DocuMind AI document worker started" on module import', async () => {
    await import("./worker.js");

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(consoleLogSpy).toHaveBeenCalledWith(
      "DocuMind AI document worker started",
    );
  });

  it('registers signal handlers for "SIGINT" and "SIGTERM" via process.on', async () => {
    await import("./worker.js");

    expect(processOnSpy).toHaveBeenCalledTimes(2);
    expect(processOnSpy).toHaveBeenCalledWith("SIGINT", expect.any(Function));
    expect(processOnSpy).toHaveBeenCalledWith("SIGTERM", expect.any(Function));
    expect(signalHandlers.get("SIGINT")).toBeTypeOf("function");
    expect(signalHandlers.get("SIGTERM")).toBeTypeOf("function");
  });

  it.each(["SIGINT", "SIGTERM"] as const)(
    "gracefully shuts down on %s after documentWorker.close() resolves",
    async (signal) => {
      const deferred = createDeferred();
      mockClose.mockReturnValueOnce(deferred.promise);

      await import("./worker.js");

      const handler = signalHandlers.get(signal);
      expect(handler).toBeDefined();

      handler?.();

      expect(consoleLogSpy).toHaveBeenCalledWith(
        "Shutting down document worker...",
      );
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(processExitSpy).not.toHaveBeenCalled();

      deferred.resolve();
      await flushMicrotasks();

      expect(processExitSpy).toHaveBeenCalledTimes(1);
      expect(processExitSpy).toHaveBeenCalledWith(0);
    },
  );

  it("does not call process.exit if documentWorker.close() rejects", async () => {
    const closeError = new Error("Failed to close worker");
    mockClose.mockRejectedValueOnce(closeError);

    const capturedRejections: unknown[] = [];
    const unhandledRejectionHandler = (reason: unknown): void => {
      capturedRejections.push(reason);
    };
    process.on("unhandledRejection", unhandledRejectionHandler);

    try {
      await import("./worker.js");

      const sigintHandler = signalHandlers.get("SIGINT");
      expect(sigintHandler).toBeDefined();

      sigintHandler?.();
      await flushMicrotasks();
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });

      expect(consoleLogSpy).toHaveBeenCalledWith(
        "Shutting down document worker...",
      );
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(processExitSpy).not.toHaveBeenCalled();
      expect(capturedRejections).toEqual([closeError]);
    } finally {
      process.off("unhandledRejection", unhandledRejectionHandler);
    }
  });
});
