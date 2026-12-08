import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  DocumentSummary,
  DocumentUploadResponse,
} from "../types/document.types";

const API_URL = "http://localhost:3000/api";

type DocumentStatusEvent = {
  documentId: string;
  status: "UPLOADED" | "PROCESSING" | "PROCESSED" | "FAILED";
};

type EventListenerCallback = (event: MessageEvent) => void;

class MockEventSource {
  static instances: MockEventSource[] = [];

  url: string;
  onerror: ((event: Event) => void) | null = null;
  close = vi.fn<() => void>();
  private listeners = new Map<string, EventListenerCallback[]>();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: EventListenerCallback): void {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  emit(type: string, data: unknown): void {
    const event = new MessageEvent(type, { data: JSON.stringify(data) });
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  triggerError(): void {
    this.onerror?.(new Event("error"));
  }
}

describe("documents.api", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  const loadApi = async () => import("./documents.api");

  beforeEach(() => {
    MockEventSource.instances = [];
    fetchMock = vi.fn<typeof fetch>();
    vi.stubEnv("VITE_API_URL", API_URL);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("EventSource", MockEventSource);
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("uploadDocuments", () => {
    it("sends POST with FormData containing all files and returns parsed JSON", async () => {
      const mockResponse: DocumentUploadResponse = {
        success: true,
        message: "Uploaded 2 files",
        data: [
          {
            fileName: "report-a.pdf",
            success: true,
            message: "Uploaded",
            data: {
              id: "doc-1",
              title: "Report A",
              fileName: "report-a.pdf",
              mimeType: "application/pdf",
              fileSize: 1024,
              status: "UPLOADED",
            },
          },
          {
            fileName: "report-b.txt",
            success: true,
            message: "Uploaded",
            data: {
              id: "doc-2",
              title: "Report B",
              fileName: "report-b.txt",
              mimeType: "text/plain",
              fileSize: 512,
              status: "UPLOADED",
            },
          },
        ],
      };

      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue(mockResponse),
      } as unknown as Response);

      const fileA = new File(["alpha"], "report-a.pdf", {
        type: "application/pdf",
      });
      const fileB = new File(["beta"], "report-b.txt", {
        type: "text/plain",
      });

      const { uploadDocuments } = await loadApi();
      const result = await uploadDocuments([fileA, fileB]);

      expect(result).toEqual(mockResponse);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(`${API_URL}/documents/upload`);
      expect(init?.method).toBe("POST");
      expect(init?.body).toBeInstanceOf(FormData);

      const uploadedFiles = (init?.body as FormData).getAll("files");
      expect(uploadedFiles).toHaveLength(2);
      expect(uploadedFiles[0]).toBe(fileA);
      expect(uploadedFiles[1]).toBe(fileB);
    });

    it("throws 'Failed to upload documents' when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
      } as unknown as Response);

      const file = new File(["content"], "doc.pdf", {
        type: "application/pdf",
      });

      const { uploadDocuments } = await loadApi();
      await expect(uploadDocuments([file])).rejects.toThrow(
        "Failed to upload documents",
      );
    });
  });

  describe("getDocuments", () => {
    it("fetches documents and returns result.data", async () => {
      const documents: DocumentSummary[] = [
        {
          id: "doc-1",
          title: "Incident Log",
          fileName: "incident.log",
          mimeType: "text/plain",
          fileSize: 2048,
          status: "PROCESSED",
          clientId: "client-1",
          clientName: "Acme",
          environment: "prod",
          reportingPeriod: "2026-Q1",
        },
      ];

      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ success: true, data: documents }),
      } as unknown as Response);

      const { getDocuments } = await loadApi();
      const result = await getDocuments();

      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/documents`);
      expect(result).toEqual(documents);
    });

    it("throws 'Failed to fetch documents' when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
      } as unknown as Response);

      const { getDocuments } = await loadApi();
      await expect(getDocuments()).rejects.toThrow("Failed to fetch documents");
    });
  });

  describe("getDocumentFile", () => {
    it("fetches document file and returns a Blob", async () => {
      const mockBlob = new Blob(["pdf-bytes"], { type: "application/pdf" });

      fetchMock.mockResolvedValueOnce({
        ok: true,
        blob: vi.fn().mockResolvedValue(mockBlob),
      } as unknown as Response);

      const { getDocumentFile } = await loadApi();
      const result = await getDocumentFile("doc-123");

      expect(fetchMock).toHaveBeenCalledWith(
        `${API_URL}/documents/doc-123/file`,
      );
      expect(result).toBe(mockBlob);
    });

    it("throws 'Failed to fetch document' when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
      } as unknown as Response);

      const { getDocumentFile } = await loadApi();
      await expect(getDocumentFile("doc-123")).rejects.toThrow(
        "Failed to fetch document",
      );
    });
  });

  describe("deleteDocument", () => {
    it("sends DELETE request and resolves when response is ok", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
      } as unknown as Response);

      const { deleteDocument } = await loadApi();
      await expect(deleteDocument("doc-456")).resolves.toBeUndefined();

      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/documents/doc-456`, {
        method: "DELETE",
      });
    });

    it("throws 'Failed to delete doucment' when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
      } as unknown as Response);

      const { deleteDocument } = await loadApi();
      await expect(deleteDocument("doc-456")).rejects.toThrow(
        "Failed to delete doucment",
      );
    });
  });

  describe("subscribeToDocumentStatus", () => {
    it("opens EventSource, parses document-status events, invokes onStatus, and closes on unsubscribe", async () => {
      const onStatus = vi.fn<(event: DocumentStatusEvent) => void>();
      const onError = vi.fn<() => void>();

      const { subscribeToDocumentStatus } = await loadApi();
      const unsubscribe = subscribeToDocumentStatus(
        "doc-789",
        onStatus,
        onError,
      );

      expect(MockEventSource.instances).toHaveLength(1);
      const instance = MockEventSource.instances[0];
      expect(instance.url).toBe(
        `${API_URL}/documents/doc-789/status/stream`,
      );

      const payload: DocumentStatusEvent = {
        documentId: "doc-789",
        status: "PROCESSING",
      };
      instance.emit("document-status", payload);
      expect(onStatus).toHaveBeenCalledTimes(1);
      expect(onStatus).toHaveBeenCalledWith(payload);

      instance.triggerError();
      expect(onError).toHaveBeenCalledTimes(1);

      unsubscribe();
      expect(instance.close).toHaveBeenCalledTimes(1);
    });

    it("handles omitted onError safely when an error event occurs", async () => {
      const onStatus = vi.fn<(event: DocumentStatusEvent) => void>();

      const { subscribeToDocumentStatus } = await loadApi();
      const unsubscribe = subscribeToDocumentStatus("doc-999", onStatus);

      const instance = MockEventSource.instances[0];
      expect(() => instance.triggerError()).not.toThrow();
      expect(onStatus).not.toHaveBeenCalled();

      unsubscribe();
      expect(instance.close).toHaveBeenCalledTimes(1);
    });
  });
});
