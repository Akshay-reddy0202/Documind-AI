import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDocumentFile } from "../api/documents.api";
import { useDocumentFile } from "./useDocumentFile";

vi.mock("../api/documents.api", () => ({
  getDocumentFile: vi.fn(),
}));

const createMockBlob = (content: string, type: string): Blob => {
  const blob = new Blob([content], { type });
  Object.defineProperty(blob, "text", {
    value: vi.fn().mockResolvedValue(content),
  });
  return blob;
};

describe("useDocumentFile", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("initializes with null values, not loading, and no error", () => {
    const { result } = renderHook(() => useDocumentFile());

    expect(result.current.fileUrl).toBeNull();
    expect(result.current.textContent).toBeNull();
    expect(result.current.mimeType).toBeNull();
    expect(result.current.fileName).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("loads a PDF file by mimeType using URL.createObjectURL and clears textContent", async () => {
    const createObjectURLMock = vi.fn(() => "blob:pdf-url");
    vi.stubGlobal("URL", { createObjectURL: createObjectURLMock });

    const pdfBlob = createMockBlob("%PDF-1.4", "application/pdf");
    vi.mocked(getDocumentFile).mockResolvedValueOnce(pdfBlob);

    const { result } = renderHook(() => useDocumentFile());

    await act(async () => {
      await result.current.fetchDocumentFile("doc-1", "report.pdf");
    });

    expect(getDocumentFile).toHaveBeenCalledWith("doc-1");
    expect(createObjectURLMock).toHaveBeenCalledWith(pdfBlob);
    expect(result.current.fileUrl).toBe("blob:pdf-url");
    expect(result.current.textContent).toBeNull();
    expect(result.current.mimeType).toBe("application/pdf");
    expect(result.current.fileName).toBe("report.pdf");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("loads a PDF file by .pdf filename extension even when mimeType is generic", async () => {
    const createObjectURLMock = vi.fn(() => "blob:ext-pdf-url");
    vi.stubGlobal("URL", { createObjectURL: createObjectURLMock });

    const blob = createMockBlob("%PDF-1.7", "application/octet-stream");
    vi.mocked(getDocumentFile).mockResolvedValueOnce(blob);

    const { result } = renderHook(() => useDocumentFile());

    await act(async () => {
      await result.current.fetchDocumentFile("doc-2", "Archive.PDF");
    });

    expect(createObjectURLMock).toHaveBeenCalledWith(blob);
    expect(result.current.fileUrl).toBe("blob:ext-pdf-url");
    expect(result.current.textContent).toBeNull();
    expect(result.current.mimeType).toBe("application/octet-stream");
    expect(result.current.fileName).toBe("Archive.PDF");
  });

  it("loads a text-based file (.md/.txt) using file.text() and clears fileUrl", async () => {
    const createObjectURLMock = vi.fn(() => "blob:pdf-url");
    vi.stubGlobal("URL", { createObjectURL: createObjectURLMock });

    const pdfBlob = createMockBlob("%PDF-1.4", "application/pdf");
    const mdBlob = createMockBlob("# Release Notes", "text/markdown");
    vi.mocked(getDocumentFile)
      .mockResolvedValueOnce(pdfBlob)
      .mockResolvedValueOnce(mdBlob);

    const { result } = renderHook(() => useDocumentFile());

    await act(async () => {
      await result.current.fetchDocumentFile("doc-1", "report.pdf");
    });
    expect(result.current.fileUrl).toBe("blob:pdf-url");

    await act(async () => {
      await result.current.fetchDocumentFile("doc-3", "notes.md");
    });

    expect(mdBlob.text).toHaveBeenCalledTimes(1);
    expect(result.current.textContent).toBe("# Release Notes");
    expect(result.current.fileUrl).toBeNull();
    expect(result.current.mimeType).toBe("text/markdown");
    expect(result.current.fileName).toBe("notes.md");
    expect(result.current.isLoading).toBe(false);
  });

  it("falls back to application/octet-stream when file.type is empty and reads text", async () => {
    const plainBlob = createMockBlob("plain log output", "");
    vi.mocked(getDocumentFile).mockResolvedValueOnce(plainBlob);

    const { result } = renderHook(() => useDocumentFile());

    await act(async () => {
      await result.current.fetchDocumentFile("doc-4");
    });

    expect(plainBlob.text).toHaveBeenCalledTimes(1);
    expect(result.current.mimeType).toBe("application/octet-stream");
    expect(result.current.textContent).toBe("plain log output");
    expect(result.current.fileUrl).toBeNull();
    expect(result.current.fileName).toBeNull();
  });

  it("sets error message when getDocumentFile rejects with an Error", async () => {
    vi.mocked(getDocumentFile).mockRejectedValueOnce(new Error("File missing"));

    const { result } = renderHook(() => useDocumentFile());

    await act(async () => {
      await result.current.fetchDocumentFile("doc-5", "missing.txt");
    });

    expect(result.current.error).toBe("File missing");
    expect(result.current.fileName).toBe("missing.txt");
    expect(result.current.isLoading).toBe(false);
  });

  it("sets fallback error message when getDocumentFile rejects with a non-Error", async () => {
    vi.mocked(getDocumentFile).mockRejectedValueOnce({ status: 500 });

    const { result } = renderHook(() => useDocumentFile());

    await act(async () => {
      await result.current.fetchDocumentFile("doc-6");
    });

    expect(result.current.error).toBe("Failed to load document");
    expect(result.current.isLoading).toBe(false);
  });
});
