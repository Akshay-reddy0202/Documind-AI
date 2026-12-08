import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("VITE_API_URL", "http://localhost:3000/api");

const { useDocumentStatus } = await import("./useDocumentStatus");

interface MockStatusPayload {
  success: boolean;
  data: {
    id: string;
    status: "UPLOADED" | "PROCESSING" | "PROCESSED" | "FAILED";
  };
}

const createFetchResponse = (
  payload: MockStatusPayload,
  ok = true,
): Response =>
  ({
    ok,
    json: vi.fn().mockResolvedValue(payload),
  }) as unknown as Response;

describe("useDocumentStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("does not call fetch and keeps status null when documentId is null", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useDocumentStatus(null));

    expect(result.current.status).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resets status to null when documentId changes from an id to null", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        createFetchResponse({
          success: true,
          data: { id: "doc-1", status: "PROCESSING" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { result, rerender } = renderHook(
      ({ documentId }: { documentId: string | null }) =>
        useDocumentStatus(documentId),
      { initialProps: { documentId: "doc-1" as string | null } },
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.status).toBe("PROCESSING");

    rerender({ documentId: null });

    expect(result.current.status).toBeNull();
  });

  it("polls immediately on mount and every 2000ms until PROCESSED, then clears interval and calls onComplete", async () => {
    const onComplete = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createFetchResponse({
          success: true,
          data: { id: "doc-1", status: "UPLOADED" },
        }),
      )
      .mockResolvedValueOnce(
        createFetchResponse({
          success: true,
          data: { id: "doc-1", status: "PROCESSING" },
        }),
      )
      .mockResolvedValueOnce(
        createFetchResponse({
          success: true,
          data: { id: "doc-1", status: "PROCESSED" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useDocumentStatus("doc-1", onComplete));

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/api/documents/doc-1",
    );
    expect(result.current.status).toBe("UPLOADED");
    expect(onComplete).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe("PROCESSING");
    expect(onComplete).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.status).toBe("PROCESSED");
    expect(onComplete).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("clears interval and calls onComplete when status is FAILED", async () => {
    const onComplete = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createFetchResponse({
          success: true,
          data: { id: "doc-2", status: "FAILED" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useDocumentStatus("doc-2", onComplete));

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.status).toBe("FAILED");
    expect(onComplete).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears polling interval on unmount", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        createFetchResponse({
          success: true,
          data: { id: "doc-3", status: "PROCESSING" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderHook(() => useDocumentStatus("doc-3"));

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("logs an error via console.error when response is not ok", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createFetchResponse(
          { success: false, data: { id: "doc-4", status: "UPLOADED" } },
          false,
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    renderHook(() => useDocumentStatus("doc-4"));

    await act(async () => {
      await Promise.resolve();
    });

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "Failed to check document status:",
      expect.any(Error),
    );
  });

  it("logs an error via console.error when fetch rejects with a network error", async () => {
    const networkError = new Error("Connection refused");
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(networkError);
    vi.stubGlobal("fetch", fetchMock);

    renderHook(() => useDocumentStatus("doc-5"));

    await act(async () => {
      await Promise.resolve();
    });

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "Failed to check document status:",
      networkError,
    );
  });
});
