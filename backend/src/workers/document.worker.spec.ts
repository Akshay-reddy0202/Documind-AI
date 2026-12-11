import type { WorkerOptions } from "bullmq";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtractedPage } from "../modules/chunking/chunking.types.js";
import type { DocumentStatusEvent } from "../modules/documents/types/index.js";
import type { ReportExtractionResult } from "../modules/documents/types/report-extraction.types.js";
import type { DocumentProcessingJob } from "../queues/queue.types.js";

interface MockWorkerJob {
  id?: string;
  data: DocumentProcessingJob;
  attemptsMade: number;
  opts: {
    attempts?: number;
  };
}

type WorkerProcessor = (job: MockWorkerJob) => Promise<void>;
type CompletedHandler = (job: MockWorkerJob) => void;
type FailedHandler = (job: MockWorkerJob | undefined, error: Error) => void;

interface MockDocumentRecord {
  id: string;
  fileName: string;
  fileData: Uint8Array;
}

const {
  mockRedisConnection,
  mockFindUnique,
  mockDocumentUpdate,
  mockChunkDeleteMany,
  mockExtractDocumentPages,
  mockProcessDocument,
  mockPublishDocumentStatus,
  mockProcessReportExtraction,
  mockWorkerConstructor,
  mockWorkerOn,
  capturedState,
  MockWorker,
} = vi.hoisted(() => {
  const mockRedisConnection = { __mockRedisConnection: true } as const;

  const mockFindUnique = vi.fn<
    (args: {
      where: { id: string };
      select: { id: boolean; fileName: boolean; fileData: boolean };
    }) => Promise<MockDocumentRecord | null>
  >(async () => null);

  const mockDocumentUpdate = vi.fn<
    (args: {
      where: { id: string };
      data: { status?: string; extractedText?: string };
    }) => Promise<{ id: string }>
  >(async ({ where }) => ({ id: where.id }));

  const mockChunkDeleteMany = vi.fn<
    (args: { where: { documentId: string } }) => Promise<{ count: number }>
  >(async () => ({ count: 0 }));

  const mockExtractDocumentPages = vi.fn<
    (fileBuffer: Buffer, fileName: string) => Promise<ExtractedPage[]>
  >(async () => []);

  const mockProcessDocument = vi.fn<
    (documentId: string, pages: ExtractedPage[]) => Promise<void>
  >(async () => undefined);

  const mockPublishDocumentStatus = vi.fn<
    (event: DocumentStatusEvent) => Promise<void>
  >(async () => undefined);

  const mockProcessReportExtraction = vi.fn<
    (documentId: string, content: string) => Promise<ReportExtractionResult>
  >(async () => ({
    metadata: {},
    extractedIssuesCount: 0,
  }));

  const capturedState: {
    processor: WorkerProcessor | undefined;
    completedHandler: CompletedHandler | undefined;
    failedHandler: FailedHandler | undefined;
  } = {
    processor: undefined,
    completedHandler: undefined,
    failedHandler: undefined,
  };

  const mockWorkerConstructor = vi.fn<
    (
      queueName: string,
      processor: WorkerProcessor,
      options?: WorkerOptions,
    ) => void
  >();

  const mockWorkerOn = vi.fn<
    (
      event: "completed" | "failed",
      handler: CompletedHandler | FailedHandler,
    ) => void
  >();

  class MockWorker {
    constructor(
      queueName: string,
      processor: WorkerProcessor,
      options?: WorkerOptions,
    ) {
      capturedState.processor = processor;
      mockWorkerConstructor(queueName, processor, options);
    }

    on(
      event: "completed" | "failed",
      handler: CompletedHandler | FailedHandler,
    ): this {
      if (event === "completed") {
        capturedState.completedHandler = handler as CompletedHandler;
      } else if (event === "failed") {
        capturedState.failedHandler = handler as FailedHandler;
      }
      mockWorkerOn(event, handler);
      return this;
    }
  }

  return {
    mockRedisConnection,
    mockFindUnique,
    mockDocumentUpdate,
    mockChunkDeleteMany,
    mockExtractDocumentPages,
    mockProcessDocument,
    mockPublishDocumentStatus,
    mockProcessReportExtraction,
    mockWorkerConstructor,
    mockWorkerOn,
    capturedState,
    MockWorker,
  };
});

vi.mock("bullmq", () => ({
  Worker: MockWorker,
}));

vi.mock("../config/redis.js", () => ({
  redisConnection: mockRedisConnection,
}));

vi.mock("../config/prisma.js", () => ({
  prisma: {
    document: {
      findUnique: mockFindUnique,
      update: mockDocumentUpdate,
    },
    documentChunk: {
      deleteMany: mockChunkDeleteMany,
    },
  },
}));

vi.mock("../modules/documents/services/document-extraction.service.js", () => ({
  extractDocumentPages: mockExtractDocumentPages,
}));

vi.mock(
  "../modules/documents/services/document-processing.factory.js",
  () => ({
    documentProcessingService: {
      processDocument: mockProcessDocument,
    },
  }),
);

vi.mock(
  "../modules/documents/services/document-status-events.service.js",
  () => ({
    publishDocumentStatus: mockPublishDocumentStatus,
  }),
);

vi.mock("../modules/documents/services/report-extraction.service.js", () => ({
  processReportExtraction: mockProcessReportExtraction,
}));

const createJob = (overrides: Partial<MockWorkerJob> = {}): MockWorkerJob => ({
  id: "job-1",
  data: { documentId: "doc-1" },
  attemptsMade: 1,
  opts: { attempts: 3 },
  ...overrides,
});

const getProcessor = (): WorkerProcessor => {
  if (!capturedState.processor) {
    throw new Error("Worker processor was not registered");
  }
  return capturedState.processor;
};

describe("documentWorker", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    capturedState.processor = undefined;
    capturedState.completedHandler = undefined;
    capturedState.failedHandler = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("worker initialization", () => {
    it('instantiates Worker with queue "document-processing", redisConnection, and concurrency 2', async () => {
      const { documentWorker } = await import("./document.worker.js");

      expect(documentWorker).toBeInstanceOf(MockWorker);
      expect(mockWorkerConstructor).toHaveBeenCalledTimes(1);
      expect(mockWorkerConstructor).toHaveBeenCalledWith(
        "document-processing",
        expect.any(Function),
        {
          connection: mockRedisConnection,
          concurrency: 2,
        },
      );
    });

    it('registers "completed" and "failed" event listeners on documentWorker', async () => {
      await import("./document.worker.js");

      expect(mockWorkerOn).toHaveBeenCalledTimes(2);
      expect(mockWorkerOn).toHaveBeenNthCalledWith(
        1,
        "completed",
        expect.any(Function),
      );
      expect(mockWorkerOn).toHaveBeenNthCalledWith(
        2,
        "failed",
        expect.any(Function),
      );
    });
  });

  describe("missing document handling", () => {
    it("logs a warning and returns early when prisma.document.findUnique returns null", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      mockFindUnique.mockResolvedValueOnce(null);

      await import("./document.worker.js");
      const processor = getProcessor();

      await processor(
        createJob({
          id: "job-missing",
          data: { documentId: "doc-missing" },
        }),
      );

      expect(mockFindUnique).toHaveBeenCalledTimes(1);
      expect(mockFindUnique).toHaveBeenCalledWith({
        where: { id: "doc-missing" },
        select: {
          id: true,
          fileName: true,
          fileData: true,
        },
      });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "Skipping document job job-missing: document doc-missing no longer exists.",
      );

      expect(mockDocumentUpdate).not.toHaveBeenCalled();
      expect(mockPublishDocumentStatus).not.toHaveBeenCalled();
      expect(mockExtractDocumentPages).not.toHaveBeenCalled();
      expect(mockProcessReportExtraction).not.toHaveBeenCalled();
      expect(mockChunkDeleteMany).not.toHaveBeenCalled();
      expect(mockProcessDocument).not.toHaveBeenCalled();
    });
  });

  describe("happy path", () => {
    it("extracts pages, saves extracted text, runs report extraction, replaces chunks, processes document, and publishes statuses", async () => {
      const rawBytes = Uint8Array.from(Buffer.from("sample pdf content"));
      const pages: ExtractedPage[] = [
        { pageNumber: 1, text: "Page 1 content" },
        { pageNumber: 2, text: "Page 2 content" },
      ];

      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "incident-report.pdf",
        fileData: rawBytes,
      });
      mockExtractDocumentPages.mockResolvedValueOnce(pages);

      await import("./document.worker.js");
      const processor = getProcessor();

      await processor(createJob());

      expect(mockFindUnique).toHaveBeenCalledWith({
        where: { id: "doc-1" },
        select: {
          id: true,
          fileName: true,
          fileData: true,
        },
      });

      expect(mockDocumentUpdate).toHaveBeenNthCalledWith(1, {
        where: { id: "doc-1" },
        data: { status: "PROCESSING" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenNthCalledWith(1, {
        documentId: "doc-1",
        status: "PROCESSING",
      });

      expect(mockExtractDocumentPages).toHaveBeenCalledTimes(1);
      const [extractedBuffer, extractedFileName] =
        mockExtractDocumentPages.mock.calls[0] ?? [];
      expect(Buffer.isBuffer(extractedBuffer)).toBe(true);
      expect(extractedBuffer?.equals(Buffer.from(rawBytes))).toBe(true);
      expect(extractedFileName).toBe("incident-report.pdf");

      const expectedExtractedText = "Page 1 content\n\nPage 2 content";
      expect(mockDocumentUpdate).toHaveBeenNthCalledWith(2, {
        where: { id: "doc-1" },
        data: { extractedText: expectedExtractedText },
      });

      expect(mockProcessReportExtraction).toHaveBeenCalledTimes(1);
      expect(mockProcessReportExtraction).toHaveBeenCalledWith(
        "doc-1",
        expectedExtractedText,
      );

      expect(mockChunkDeleteMany).toHaveBeenCalledTimes(1);
      expect(mockChunkDeleteMany).toHaveBeenCalledWith({
        where: { documentId: "doc-1" },
      });

      expect(mockProcessDocument).toHaveBeenCalledTimes(1);
      expect(mockProcessDocument).toHaveBeenCalledWith("doc-1", pages);

      expect(mockDocumentUpdate).toHaveBeenNthCalledWith(3, {
        where: { id: "doc-1" },
        data: { status: "PROCESSED" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenNthCalledWith(2, {
        documentId: "doc-1",
        status: "PROCESSED",
      });

      // Verify full execution ordering constraints
      const processingUpdateOrder =
        mockDocumentUpdate.mock.invocationCallOrder[0];
      const processingPublishOrder =
        mockPublishDocumentStatus.mock.invocationCallOrder[0];
      const extractOrder =
        mockExtractDocumentPages.mock.invocationCallOrder[0];
      const extractedTextUpdateOrder =
        mockDocumentUpdate.mock.invocationCallOrder[1];
      const reportExtractionOrder =
        mockProcessReportExtraction.mock.invocationCallOrder[0];
      const deleteChunksOrder =
        mockChunkDeleteMany.mock.invocationCallOrder[0];
      const processDocOrder = mockProcessDocument.mock.invocationCallOrder[0];
      const processedUpdateOrder =
        mockDocumentUpdate.mock.invocationCallOrder[2];
      const processedPublishOrder =
        mockPublishDocumentStatus.mock.invocationCallOrder[1];

      expect(processingUpdateOrder).toBeLessThan(processingPublishOrder);
      expect(processingPublishOrder).toBeLessThan(extractOrder);
      expect(extractOrder).toBeLessThan(extractedTextUpdateOrder);
      expect(extractedTextUpdateOrder).toBeLessThan(reportExtractionOrder);
      expect(reportExtractionOrder).toBeLessThan(deleteChunksOrder);
      expect(deleteChunksOrder).toBeLessThan(processDocOrder);
      expect(processDocOrder).toBeLessThan(processedUpdateOrder);
      expect(processedUpdateOrder).toBeLessThan(processedPublishOrder);
    });

    it("handles an empty extracted pages array by saving empty extractedText and completing PROCESSED", async () => {
      mockFindUnique.mockResolvedValueOnce({
        id: "doc-empty",
        fileName: "empty.txt",
        fileData: Uint8Array.from([]),
      });
      mockExtractDocumentPages.mockResolvedValueOnce([]);

      await import("./document.worker.js");
      const processor = getProcessor();

      await processor(createJob({ data: { documentId: "doc-empty" } }));

      expect(mockDocumentUpdate).toHaveBeenNthCalledWith(2, {
        where: { id: "doc-empty" },
        data: { extractedText: "" },
      });
      expect(mockProcessReportExtraction).toHaveBeenCalledWith("doc-empty", "");
      expect(mockProcessDocument).toHaveBeenCalledWith("doc-empty", []);
      expect(mockDocumentUpdate).toHaveBeenNthCalledWith(3, {
        where: { id: "doc-empty" },
        data: { status: "PROCESSED" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenNthCalledWith(2, {
        documentId: "doc-empty",
        status: "PROCESSED",
      });
    });
  });

  describe("non-fatal report extraction error", () => {
    it("logs a warning and still completes chunk deletion, processing, and PROCESSED status update", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const extractionError = new Error("Regex metadata failure");
      const pages: ExtractedPage[] = [{ pageNumber: 1, text: "Plain notes" }];

      mockFindUnique.mockResolvedValueOnce({
        id: "doc-2",
        fileName: "notes.txt",
        fileData: Uint8Array.from(Buffer.from("Plain notes")),
      });
      mockExtractDocumentPages.mockResolvedValueOnce(pages);
      mockProcessReportExtraction.mockRejectedValueOnce(extractionError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ data: { documentId: "doc-2" } })),
      ).resolves.toBeUndefined();

      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "Report metadata/issue extraction skipped for document doc-2:",
        extractionError,
      );

      expect(mockChunkDeleteMany).toHaveBeenCalledWith({
        where: { documentId: "doc-2" },
      });
      expect(mockProcessDocument).toHaveBeenCalledWith("doc-2", pages);
      expect(mockDocumentUpdate).toHaveBeenLastCalledWith({
        where: { id: "doc-2" },
        data: { status: "PROCESSED" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenLastCalledWith({
        documentId: "doc-2",
        status: "PROCESSED",
      });
      expect(mockPublishDocumentStatus).not.toHaveBeenCalledWith({
        documentId: "doc-2",
        status: "FAILED",
      });
    });
  });

  describe("error handling and retry semantics", () => {
    it("does not mark FAILED and rethrows when attemptsMade is below opts.attempts", async () => {
      const extractError = new Error("Corrupted PDF");
      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "broken.pdf",
        fileData: Uint8Array.from([1, 2, 3]),
      });
      mockExtractDocumentPages.mockRejectedValueOnce(extractError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 1, opts: { attempts: 3 } })),
      ).rejects.toBe(extractError);

      expect(mockDocumentUpdate).toHaveBeenCalledTimes(1);
      expect(mockDocumentUpdate).toHaveBeenCalledWith({
        where: { id: "doc-1" },
        data: { status: "PROCESSING" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenCalledTimes(1);
      expect(mockPublishDocumentStatus).toHaveBeenCalledWith({
        documentId: "doc-1",
        status: "PROCESSING",
      });
    });

    it("marks FAILED when attemptsMade is 0 and opts.attempts is undefined (defaults to 1)", async () => {
      const extractError = new Error("Transient read error");
      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "transient.pdf",
        fileData: Uint8Array.from([1, 2, 3]),
      });
      mockExtractDocumentPages.mockRejectedValueOnce(extractError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 0, opts: {} })),
      ).rejects.toBe(extractError);

      expect(mockDocumentUpdate).toHaveBeenNthCalledWith(2, {
        where: { id: "doc-1" },
        data: { status: "FAILED" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenNthCalledWith(2, {
        documentId: "doc-1",
        status: "FAILED",
      });
    });

    it("marks FAILED, publishes FAILED status, and rethrows when attemptsMade reaches opts.attempts on extraction failure", async () => {
      const extractError = new Error("Fatal parse error");
      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "broken.pdf",
        fileData: Uint8Array.from([4, 5, 6]),
      });
      mockExtractDocumentPages.mockRejectedValueOnce(extractError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 3, opts: { attempts: 3 } })),
      ).rejects.toBe(extractError);

      expect(mockDocumentUpdate).toHaveBeenNthCalledWith(1, {
        where: { id: "doc-1" },
        data: { status: "PROCESSING" },
      });
      expect(mockDocumentUpdate).toHaveBeenNthCalledWith(2, {
        where: { id: "doc-1" },
        data: { status: "FAILED" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenNthCalledWith(1, {
        documentId: "doc-1",
        status: "PROCESSING",
      });
      expect(mockPublishDocumentStatus).toHaveBeenNthCalledWith(2, {
        documentId: "doc-1",
        status: "FAILED",
      });
    });

    it("marks FAILED, publishes FAILED status, and rethrows when processDocument rejects at final attempt", async () => {
      const embeddingError = new Error("Embedding service unavailable");
      const pages: ExtractedPage[] = [{ pageNumber: 1, text: "Chunkable text" }];

      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "doc.txt",
        fileData: Uint8Array.from(Buffer.from("Chunkable text")),
      });
      mockExtractDocumentPages.mockResolvedValueOnce(pages);
      mockProcessDocument.mockRejectedValueOnce(embeddingError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 3, opts: { attempts: 3 } })),
      ).rejects.toBe(embeddingError);

      expect(mockDocumentUpdate).toHaveBeenLastCalledWith({
        where: { id: "doc-1" },
        data: { status: "FAILED" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenLastCalledWith({
        documentId: "doc-1",
        status: "FAILED",
      });
    });

    it("falls back to 1 when opts.attempts is undefined and marks FAILED when attemptsMade is 1", async () => {
      const extractError = new Error("Single-attempt failure");
      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "single.pdf",
        fileData: Uint8Array.from([7, 8]),
      });
      mockExtractDocumentPages.mockRejectedValueOnce(extractError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 1, opts: {} })),
      ).rejects.toBe(extractError);

      expect(mockDocumentUpdate).toHaveBeenLastCalledWith({
        where: { id: "doc-1" },
        data: { status: "FAILED" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenLastCalledWith({
        documentId: "doc-1",
        status: "FAILED",
      });
    });

    it("rethrows without marking FAILED when findUnique rejects before try block", async () => {
      const dbError = new Error("Database connection lost");
      mockFindUnique.mockRejectedValueOnce(dbError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 3, opts: { attempts: 3 } })),
      ).rejects.toBe(dbError);

      expect(mockDocumentUpdate).not.toHaveBeenCalled();
      expect(mockPublishDocumentStatus).not.toHaveBeenCalled();
    });

    it("marks FAILED and publishes FAILED when attemptsMade exceeds opts.attempts", async () => {
      const extractError = new Error("Exceeded retry budget");
      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "exceeded.pdf",
        fileData: Uint8Array.from([7, 8]),
      });
      mockExtractDocumentPages.mockRejectedValueOnce(extractError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 4, opts: { attempts: 3 } })),
      ).rejects.toBe(extractError);

      expect(mockDocumentUpdate).toHaveBeenLastCalledWith({
        where: { id: "doc-1" },
        data: { status: "FAILED" },
      });
      expect(mockPublishDocumentStatus).toHaveBeenLastCalledWith({
        documentId: "doc-1",
        status: "FAILED",
      });
    });

    it("rethrows without marking FAILED when initial PROCESSING status update rejects before try block", async () => {
      const updateError = new Error("Write timeout");
      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "report.pdf",
        fileData: Uint8Array.from([9, 10]),
      });
      mockDocumentUpdate.mockRejectedValueOnce(updateError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 3, opts: { attempts: 3 } })),
      ).rejects.toBe(updateError);

      expect(mockDocumentUpdate).toHaveBeenCalledTimes(1);
      expect(mockPublishDocumentStatus).not.toHaveBeenCalled();
    });

    it("rethrows without marking FAILED when initial PROCESSING status publish rejects before try block", async () => {
      const publishError = new Error("Redis publish failed");
      mockFindUnique.mockResolvedValueOnce({
        id: "doc-1",
        fileName: "report.pdf",
        fileData: Uint8Array.from([9, 10]),
      });
      mockPublishDocumentStatus.mockRejectedValueOnce(publishError);

      await import("./document.worker.js");
      const processor = getProcessor();

      await expect(
        processor(createJob({ attemptsMade: 3, opts: { attempts: 3 } })),
      ).rejects.toBe(publishError);

      expect(mockDocumentUpdate).toHaveBeenCalledTimes(1);
      expect(mockPublishDocumentStatus).toHaveBeenCalledTimes(1);
      expect(mockExtractDocumentPages).not.toHaveBeenCalled();
    });
  });

  describe("worker event listeners", () => {
    it('logs completion message when "completed" event fires', async () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      await import("./document.worker.js");
      const handler = capturedState.completedHandler;
      if (!handler) {
        throw new Error("Completed handler was not registered");
      }

      handler(createJob({ id: "job-42" }));

      expect(logSpy).toHaveBeenCalledTimes(1);
      expect(logSpy).toHaveBeenCalledWith("Document job job-42 completed");
    });

    it('logs job id and error message when "failed" event fires with a defined job', async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      await import("./document.worker.js");
      const handler = capturedState.failedHandler;
      if (!handler) {
        throw new Error("Failed handler was not registered");
      }

      handler(createJob({ id: "job-42" }), new Error("Worker crashed"));

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        "Document job job-42 failed:",
        "Worker crashed",
      );
    });

    it('logs undefined job id and error message when "failed" event fires with undefined job', async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      await import("./document.worker.js");
      const handler = capturedState.failedHandler;
      if (!handler) {
        throw new Error("Failed handler was not registered");
      }

      handler(undefined, new Error("Stalled job removed"));

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        "Document job undefined failed:",
        "Stalled job removed",
      );
    });
  });
});
