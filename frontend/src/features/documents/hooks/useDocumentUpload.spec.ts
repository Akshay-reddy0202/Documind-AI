import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  subscribeToDocumentStatus,
  uploadDocuments,
} from "../api/documents.api";
import type {
  DocumentSummary,
  DocumentUploadResponse,
  DocumentUploadResult,
} from "../types/document.types";
import { useDocumentUpload } from "./useDocumentUpload";

vi.mock("../api/documents.api", () => ({
  uploadDocuments: vi.fn(),
  subscribeToDocumentStatus: vi.fn(),
}));

type StatusCallback = (event: {
  documentId: string;
  status: "UPLOADED" | "PROCESSING" | "PROCESSED" | "FAILED";
}) => void;

const doc1: DocumentSummary = {
  id: "doc-1",
  title: "First Doc",
  fileName: "first.pdf",
  mimeType: "application/pdf",
  fileSize: 100,
  status: "UPLOADED",
};

const doc2: DocumentSummary = {
  id: "doc-2",
  title: "Second Doc",
  fileName: "second.txt",
  mimeType: "text/plain",
  fileSize: 200,
  status: "PROCESSING",
};

describe("useDocumentUpload", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("initializes with empty uploads, empty statuses, not uploading, and no error", () => {
    const { result } = renderHook(() => useDocumentUpload());

    expect(result.current.activeUploads).toEqual([]);
    expect(result.current.documentStatuses).toEqual({});
    expect(result.current.isUploading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("extracts valid documents, sets initial statuses, subscribes, and updates on SSE events", async () => {
    const onDocumentProcessed = vi.fn();
    const unsubscribeDoc1 = vi.fn();
    const unsubscribeDoc2 = vi.fn();
    const callbacks = new Map<string, StatusCallback>();

    vi.mocked(subscribeToDocumentStatus).mockImplementation(
      (documentId, onStatus) => {
        callbacks.set(documentId, onStatus);
        return documentId === "doc-1" ? unsubscribeDoc1 : unsubscribeDoc2;
      },
    );

    const invalidMissingData = {
      fileName: "bad1.txt",
      success: false,
      message: "Failed",
    } as unknown as DocumentUploadResult;

    const invalidMissingId = {
      fileName: "bad2.txt",
      success: false,
      message: "Failed",
      data: { ...doc1, id: "" },
    } satisfies DocumentUploadResult;

    const response: DocumentUploadResponse = {
      success: true,
      message: "Uploaded",
      data: [
        {
          fileName: "first.pdf",
          success: true,
          message: "OK",
          data: doc1,
        },
        invalidMissingData,
        invalidMissingId,
        {
          fileName: "second.txt",
          success: true,
          message: "OK",
          data: doc2,
        },
      ],
    };

    vi.mocked(uploadDocuments).mockResolvedValueOnce(response);

    const { result } = renderHook(() => useDocumentUpload(onDocumentProcessed));
    const files = [new File(["a"], "first.pdf"), new File(["b"], "second.txt")];

    await act(async () => {
      await result.current.upload(files);
    });

    expect(uploadDocuments).toHaveBeenCalledWith(files);
    expect(result.current.activeUploads).toEqual([doc1, doc2]);
    expect(result.current.documentStatuses).toEqual({
      "doc-1": "UPLOADED",
      "doc-2": "PROCESSING",
    });
    expect(result.current.isUploading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(subscribeToDocumentStatus).toHaveBeenCalledTimes(2);

    act(() => {
      callbacks.get("doc-1")?.({ documentId: "doc-1", status: "PROCESSING" });
    });

    expect(result.current.documentStatuses["doc-1"]).toBe("PROCESSING");
    expect(unsubscribeDoc1).not.toHaveBeenCalled();
    expect(onDocumentProcessed).not.toHaveBeenCalled();

    act(() => {
      callbacks.get("doc-1")?.({ documentId: "doc-1", status: "PROCESSED" });
    });

    expect(result.current.documentStatuses["doc-1"]).toBe("PROCESSED");
    expect(unsubscribeDoc1).toHaveBeenCalledTimes(1);
    expect(onDocumentProcessed).toHaveBeenCalledTimes(1);
    expect(onDocumentProcessed).toHaveBeenCalledWith("doc-1");

    act(() => {
      callbacks.get("doc-2")?.({ documentId: "doc-2", status: "FAILED" });
    });

    expect(result.current.documentStatuses["doc-2"]).toBe("FAILED");
    expect(unsubscribeDoc2).toHaveBeenCalledTimes(1);
    expect(onDocumentProcessed).toHaveBeenCalledTimes(1);
  });

  it("sets error message when uploadDocuments rejects with an Error", async () => {
    vi.mocked(uploadDocuments).mockRejectedValueOnce(
      new Error("Upload limit exceeded"),
    );

    const { result } = renderHook(() => useDocumentUpload());

    await act(async () => {
      await result.current.upload([new File(["a"], "a.txt")]);
    });

    expect(result.current.error).toBe("Upload limit exceeded");
    expect(result.current.isUploading).toBe(false);
  });

  it("sets fallback error message when uploadDocuments rejects with a non-Error", async () => {
    vi.mocked(uploadDocuments).mockRejectedValueOnce("server error");

    const { result } = renderHook(() => useDocumentUpload());

    await act(async () => {
      await result.current.upload([new File(["a"], "a.txt")]);
    });

    expect(result.current.error).toBe("Failed to upload documents");
    expect(result.current.isUploading).toBe(false);
  });

  it("resets activeUploads and documentStatuses on clearUploads", async () => {
    vi.mocked(subscribeToDocumentStatus).mockReturnValue(vi.fn());
    vi.mocked(uploadDocuments).mockResolvedValueOnce({
      success: true,
      message: "Uploaded",
      data: [
        {
          fileName: "first.pdf",
          success: true,
          message: "OK",
          data: doc1,
        },
      ],
    });

    const { result } = renderHook(() => useDocumentUpload());

    await act(async () => {
      await result.current.upload([new File(["a"], "first.pdf")]);
    });

    expect(result.current.activeUploads).toHaveLength(1);

    act(() => {
      result.current.clearUploads();
    });

    expect(result.current.activeUploads).toEqual([]);
    expect(result.current.documentStatuses).toEqual({});
  });

  it("cleans up all active subscriptions on unmount", async () => {
    const unsubscribeDoc1 = vi.fn();
    const unsubscribeDoc2 = vi.fn();

    vi.mocked(subscribeToDocumentStatus)
      .mockReturnValueOnce(unsubscribeDoc1)
      .mockReturnValueOnce(unsubscribeDoc2);

    vi.mocked(uploadDocuments).mockResolvedValueOnce({
      success: true,
      message: "Uploaded",
      data: [
        {
          fileName: "first.pdf",
          success: true,
          message: "OK",
          data: doc1,
        },
        {
          fileName: "second.txt",
          success: true,
          message: "OK",
          data: doc2,
        },
      ],
    });

    const { result, unmount } = renderHook(() => useDocumentUpload());

    await act(async () => {
      await result.current.upload([
        new File(["a"], "first.pdf"),
        new File(["b"], "second.txt"),
      ]);
    });

    unmount();

    expect(unsubscribeDoc1).toHaveBeenCalledTimes(1);
    expect(unsubscribeDoc2).toHaveBeenCalledTimes(1);
  });
});
