import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("server", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.doUnmock("./app.js");
    vi.doUnmock("./config/env.js");
    vi.doUnmock("./workers/document.worker.js");
  });

  it("imports document.worker.js, calls app.listen(env.PORT, cb) once, and logs only when the listen callback executes", async () => {
    let listenCallback: (() => void) | undefined;
    const listenMock = vi.fn((_port: number, callback: () => void) => {
      listenCallback = callback;
    });
    const workerImportSpy = vi.fn();
    const consoleLogSpy = vi
      .spyOn(console, "log")
      .mockImplementation(() => undefined);

    vi.doMock("./app.js", () => ({
      default: {
        listen: listenMock,
      },
    }));
    vi.doMock("./config/env.js", () => ({
      env: {
        PORT: 3000,
      },
    }));
    vi.doMock("./workers/document.worker.js", () => {
      workerImportSpy();
      return {};
    });

    await import("./server.js");

    expect(workerImportSpy).toHaveBeenCalledTimes(1);
    expect(listenMock).toHaveBeenCalledTimes(1);
    expect(listenMock).toHaveBeenCalledWith(3000, expect.any(Function));
    expect(consoleLogSpy).not.toHaveBeenCalled();

    expect(listenCallback).toBeDefined();
    listenCallback?.();

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(consoleLogSpy).toHaveBeenCalledWith(
      "Server is running on port 3000",
    );
  });

  it("logs the configured custom PORT when app.listen invokes its callback", async () => {
    const listenMock = vi.fn((_port: number, callback: () => void) => {
      callback();
    });
    const workerImportSpy = vi.fn();
    const consoleLogSpy = vi
      .spyOn(console, "log")
      .mockImplementation(() => undefined);

    vi.doMock("./app.js", () => ({
      default: {
        listen: listenMock,
      },
    }));
    vi.doMock("./config/env.js", () => ({
      env: {
        PORT: 8080,
      },
    }));
    vi.doMock("./workers/document.worker.js", () => {
      workerImportSpy();
      return {};
    });

    await import("./server.js");

    expect(workerImportSpy).toHaveBeenCalledTimes(1);
    expect(listenMock).toHaveBeenCalledTimes(1);
    expect(listenMock).toHaveBeenCalledWith(8080, expect.any(Function));
    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(consoleLogSpy).toHaveBeenCalledWith(
      "Server is running on port 8080",
    );
  });
});
