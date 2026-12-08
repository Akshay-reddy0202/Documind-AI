import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteDocument, getDocuments } from "../api/documents.api";
import type { DocumentSummary } from "../types/document.types";
import { useDocuments } from "./useDocuments";

vi.mock("../api/documents.api", () => ({
  getDocuments: vi.fn(),
  deleteDocument: vi.fn(),
}));

const mockDocuments: DocumentSummary[] = [
  {
    id: "doc-1",
    title: "System Report",
    fileName: "report.pdf",
    mimeType: "application/pdf",
    fileSize: 1024,
    status: "PROCESSED",
  },
  {
    id: "doc-2",
    title: "Release Notes",
    fileName: "notes.md",
    mimeType: "text/markdown",
    fileSize: 512,
    status: "PROCESSING",
  },
];

describe("useDocuments", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("initializes with empty documents, not loading, and no error", () => {
    const { result } = renderHook(() => useDocuments());

    expect(result.current.documents).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("fetches documents successfully and updates state", async () => {
    vi.mocked(getDocuments).mockResolvedValueOnce(mockDocuments);

    const { result } = renderHook(() => useDocuments());

    await act(async () => {
      await result.current.fetchDocuments();
    });

    expect(getDocuments).toHaveBeenCalledTimes(1);
    expect(result.current.documents).toEqual(mockDocuments);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sets error message when fetchDocuments throws an Error", async () => {
    vi.mocked(getDocuments).mockRejectedValueOnce(new Error("Network timeout"));

    const { result } = renderHook(() => useDocuments());

    await act(async () => {
      await result.current.fetchDocuments();
    });

    expect(result.current.documents).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBe("Network timeout");
  });

  it("sets fallback error message when fetchDocuments throws a non-Error", async () => {
    vi.mocked(getDocuments).mockRejectedValueOnce("unexpected failure");

    const { result } = renderHook(() => useDocuments());

    await act(async () => {
      await result.current.fetchDocuments();
    });

    expect(result.current.documents).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBe("Failed to fetch documents");
  });

  it("removes the deleted document from state on removeDocument success", async () => {
    vi.mocked(getDocuments).mockResolvedValueOnce(mockDocuments);
    vi.mocked(deleteDocument).mockResolvedValueOnce();

    const { result } = renderHook(() => useDocuments());

    await act(async () => {
      await result.current.fetchDocuments();
    });

    await act(async () => {
      await result.current.removeDocument("doc-1");
    });

    expect(deleteDocument).toHaveBeenCalledWith("doc-1");
    expect(result.current.documents).toEqual([mockDocuments[1]]);
    expect(result.current.error).toBeNull();
  });

  it("sets error message when removeDocument throws an Error", async () => {
    vi.mocked(getDocuments).mockResolvedValueOnce(mockDocuments);
    vi.mocked(deleteDocument).mockRejectedValueOnce(
      new Error("Delete forbidden"),
    );

    const { result } = renderHook(() => useDocuments());

    await act(async () => {
      await result.current.fetchDocuments();
    });

    await act(async () => {
      await result.current.removeDocument("doc-1");
    });

    expect(result.current.documents).toEqual(mockDocuments);
    expect(result.current.error).toBe("Delete forbidden");
  });

  it("sets fallback error message when removeDocument throws a non-Error", async () => {
    vi.mocked(getDocuments).mockResolvedValueOnce(mockDocuments);
    vi.mocked(deleteDocument).mockRejectedValueOnce(500);

    const { result } = renderHook(() => useDocuments());

    await act(async () => {
      await result.current.fetchDocuments();
    });

    await act(async () => {
      await result.current.removeDocument("doc-1");
    });

    expect(result.current.documents).toEqual(mockDocuments);
    expect(result.current.error).toBe("Failed to delete document");
  });
});
