import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { storageSentinel, memoryStorageMock, multerInstanceMock, multerMock } =
  vi.hoisted(() => {
    const storage = { type: "memory-storage-sentinel" };
    const instance = { single: vi.fn(), array: vi.fn() };
    const memoryStorage = vi.fn(() => storage);
    const multerFn = Object.assign(
      vi.fn(() => instance),
      { memoryStorage },
    );

    return {
      storageSentinel: storage,
      memoryStorageMock: memoryStorage,
      multerInstanceMock: instance,
      multerMock: multerFn,
    };
  });

vi.mock("multer", () => ({
  default: multerMock,
  memoryStorage: memoryStorageMock,
}));

describe("documents.upload", () => {
  beforeEach(() => {
    vi.resetModules();
    memoryStorageMock.mockClear();
    multerMock.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("configures multer with memoryStorage and 10 MB / 5 files limits", async () => {
    await import("./documents.upload.js");

    expect(memoryStorageMock).toHaveBeenCalledTimes(1);
    expect(multerMock).toHaveBeenCalledTimes(1);
    expect(multerMock).toHaveBeenCalledWith({
      storage: storageSentinel,
      limits: {
        fileSize: 10 * 1024 * 1024,
        files: 5,
      },
    });
  });

  it("exports the configured multer instance", async () => {
    const { default: upload } = await import("./documents.upload.js");

    expect(upload).toBe(multerInstanceMock);
  });
});
