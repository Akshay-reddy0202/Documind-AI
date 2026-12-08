import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrismaDocument, mockValidateDocumentFile, mockQueueAdd } =
  vi.hoisted(() => ({
    mockPrismaDocument: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findFirst: vi.fn(),
      deleteMany: vi.fn(),
      create: vi.fn(),
    },
    mockValidateDocumentFile: vi.fn(),
    mockQueueAdd: vi.fn(),
  }));

vi.mock("../../../config/prisma.js", () => ({
  prisma: {
    document: mockPrismaDocument,
  },
}));

vi.mock("../documents.validation.js", () => ({
  validateDocumentFile: mockValidateDocumentFile,
}));

vi.mock("../../../queues/document.queue.js", () => ({
  documentQueue: {
    add: mockQueueAdd,
  },
}));

import {
  deleteDocument,
  getDocument,
  getDocumentFile,
  getDocuments,
  updateDocument,
  uploadDocuments,
} from "./documents.service.js";

const createMockFile = (
  overrides: Partial<Express.Multer.File> = {},
): Express.Multer.File => ({
  fieldname: "files",
  originalname: "report.pdf",
  encoding: "7bit",
  mimetype: "application/pdf",
  size: 1024,
  stream: Readable.from([]),
  destination: "",
  filename: "report.pdf",
  path: "",
  buffer: Buffer.from("sample-pdf-content"),
  ...overrides,
});

describe("documents.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe("getDocuments", () => {
    it("queries documents ordered by createdAt desc with expected select fields", async () => {
      const expectedDocs = [
        {
          id: "doc-1",
          title: "Q1 Report",
          description: null,
          fileName: "q1.pdf",
          fileSize: 2048,
          status: "PROCESSED",
          clientId: null,
          clientName: null,
          environment: null,
          reportingPeriod: null,
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
      ];
      mockPrismaDocument.findMany.mockResolvedValue(expectedDocs);

      const result = await getDocuments();

      expect(mockPrismaDocument.findMany).toHaveBeenCalledWith({
        select: {
          id: true,
          title: true,
          description: true,
          fileName: true,
          fileSize: true,
          status: true,
          clientId: true,
          clientName: true,
          environment: true,
          reportingPeriod: true,
          createdAt: true,
        },
        orderBy: {
          createdAt: "desc",
        },
      });
      expect(result).toEqual(expectedDocs);
    });
  });

  describe("getDocument", () => {
    it("queries a single document by id including issues", async () => {
      const expectedDoc = {
        id: "doc-1",
        title: "Q1 Report",
        description: "Summary",
        fileName: "q1.pdf",
        fileSize: 2048,
        status: "PROCESSED",
        clientId: "client-1",
        clientName: "Acme",
        environment: "prod",
        reportingPeriod: "2026-Q1",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        issues: [],
      };
      mockPrismaDocument.findUnique.mockResolvedValue(expectedDoc);

      const result = await getDocument("doc-1");

      expect(mockPrismaDocument.findUnique).toHaveBeenCalledWith({
        where: { id: "doc-1" },
        select: {
          id: true,
          title: true,
          description: true,
          fileName: true,
          fileSize: true,
          status: true,
          clientId: true,
          clientName: true,
          environment: true,
          reportingPeriod: true,
          createdAt: true,
          issues: true,
        },
      });
      expect(result).toEqual(expectedDoc);
    });
  });

  describe("getDocumentFile", () => {
    it("queries document binary data and metadata by id", async () => {
      const expectedFile = {
        id: "doc-1",
        fileName: "q1.pdf",
        mimeType: "application/pdf",
        fileData: new Uint8Array([1, 2, 3]),
      };
      mockPrismaDocument.findUnique.mockResolvedValue(expectedFile);

      const result = await getDocumentFile("doc-1");

      expect(mockPrismaDocument.findUnique).toHaveBeenCalledWith({
        where: { id: "doc-1" },
        select: {
          id: true,
          fileName: true,
          mimeType: true,
          fileData: true,
        },
      });
      expect(result).toEqual(expectedFile);
    });
  });

  describe("updateDocument", () => {
    it("updates title and description for the given document id", async () => {
      const updatedDoc = {
        id: "doc-1",
        title: "Updated Title",
        description: "Updated Description",
        updatedAt: new Date("2026-01-02T00:00:00Z"),
      };
      mockPrismaDocument.update.mockResolvedValue(updatedDoc);

      const result = await updateDocument("doc-1", {
        title: "Updated Title",
        description: "Updated Description",
      });

      expect(mockPrismaDocument.update).toHaveBeenCalledWith({
        where: { id: "doc-1" },
        data: {
          title: "Updated Title",
          description: "Updated Description",
        },
        select: {
          id: true,
          title: true,
          description: true,
          updatedAt: true,
        },
      });
      expect(result).toEqual(updatedDoc);
    });
  });

  describe("deleteDocument", () => {
    it("deletes the document by id", async () => {
      mockPrismaDocument.delete.mockResolvedValue({ id: "doc-1" });

      await expect(deleteDocument("doc-1")).resolves.toBeUndefined();

      expect(mockPrismaDocument.delete).toHaveBeenCalledWith({
        where: { id: "doc-1" },
      });
    });
  });

  describe("uploadDocuments", () => {
    it("handles a mixed batch of valid new file, mimeType fallback, and duplicate active file", async () => {
      const validFile = createMockFile({
        originalname: "annual.report.pdf",
        mimetype: "application/pdf",
        size: 512,
        buffer: Buffer.from("pdf-bytes"),
      });
      const fallbackMimeFile = createMockFile({
        originalname: "notes.txt",
        mimetype: "",
        size: 64,
        buffer: Buffer.from("plain-text"),
      });
      const duplicateFile = createMockFile({
        originalname: "duplicate.pdf",
        mimetype: "application/pdf",
        size: 256,
        buffer: Buffer.from("dup-bytes"),
      });

      mockValidateDocumentFile
        .mockResolvedValueOnce({
          fileHash: "hash-1",
          mimeType: "application/pdf",
        })
        .mockResolvedValueOnce({
          fileHash: "hash-2",
          mimeType: "",
        })
        .mockResolvedValueOnce({
          fileHash: "hash-dup",
          mimeType: "application/pdf",
        });

      mockPrismaDocument.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: "existing-id", status: "PROCESSING" });

      const createdDoc1 = {
        id: "doc-1",
        title: "annual.report",
        fileName: "annual.report.pdf",
        fileSize: 512,
        status: "UPLOADED",
        createdAt: new Date("2026-01-01T00:00:00Z"),
      };
      const createdDoc2 = {
        id: "doc-2",
        title: "notes",
        fileName: "notes.txt",
        fileSize: 64,
        status: "UPLOADED",
        createdAt: new Date("2026-01-01T00:01:00Z"),
      };

      mockPrismaDocument.deleteMany.mockResolvedValue({ count: 0 });
      mockPrismaDocument.create
        .mockResolvedValueOnce(createdDoc1)
        .mockResolvedValueOnce(createdDoc2);
      mockQueueAdd.mockResolvedValue(undefined);

      const results = await uploadDocuments([
        validFile,
        fallbackMimeFile,
        duplicateFile,
      ]);

      expect(mockPrismaDocument.create).toHaveBeenNthCalledWith(1, {
        data: {
          title: "annual.report",
          fileName: "annual.report.pdf",
          mimeType: "application/pdf",
          fileSize: 512,
          fileHash: "hash-1",
          fileData: new Uint8Array(validFile.buffer),
          status: "UPLOADED",
        },
        select: {
          id: true,
          title: true,
          fileName: true,
          fileSize: true,
          status: true,
          createdAt: true,
        },
      });

      expect(mockPrismaDocument.create).toHaveBeenNthCalledWith(2, {
        data: {
          title: "notes",
          fileName: "notes.txt",
          mimeType: "text/plain",
          fileSize: 64,
          fileHash: "hash-2",
          fileData: new Uint8Array(fallbackMimeFile.buffer),
          status: "UPLOADED",
        },
        select: {
          id: true,
          title: true,
          fileName: true,
          fileSize: true,
          status: true,
          createdAt: true,
        },
      });

      expect(mockQueueAdd).toHaveBeenCalledTimes(2);
      expect(mockQueueAdd).toHaveBeenNthCalledWith(1, "process-document", {
        documentId: "doc-1",
      });
      expect(mockQueueAdd).toHaveBeenNthCalledWith(2, "process-document", {
        documentId: "doc-2",
      });

      expect(results).toEqual([
        {
          fileName: "annual.report.pdf",
          success: true,
          message: "Document uploaded and queued for processing",
          data: createdDoc1,
        },
        {
          fileName: "notes.txt",
          success: true,
          message: "Document uploaded and queued for processing",
          data: createdDoc2,
        },
        {
          fileName: "duplicate.pdf",
          success: false,
          message: "This file has already been uploaded or is being processed",
        },
      ]);
    });

    it("deletes previously FAILED documents with matching hash before creating and queuing", async () => {
      const file = createMockFile({ originalname: "retry.pdf" });
      mockValidateDocumentFile.mockResolvedValue({
        fileHash: "hash-failed",
        mimeType: "application/pdf",
      });
      mockPrismaDocument.findFirst.mockResolvedValue(null);
      mockPrismaDocument.deleteMany.mockResolvedValue({ count: 1 });

      const createdDoc = {
        id: "doc-retry",
        title: "retry",
        fileName: "retry.pdf",
        fileSize: 1024,
        status: "UPLOADED",
        createdAt: new Date("2026-01-01T00:00:00Z"),
      };
      mockPrismaDocument.create.mockResolvedValue(createdDoc);
      mockQueueAdd.mockResolvedValue(undefined);

      const results = await uploadDocuments([file]);

      expect(mockPrismaDocument.findFirst).toHaveBeenCalledWith({
        where: {
          fileHash: "hash-failed",
          status: {
            in: ["UPLOADED", "PROCESSING", "PROCESSED"],
          },
        },
        select: {
          id: true,
          status: true,
        },
      });
      expect(mockPrismaDocument.deleteMany).toHaveBeenCalledWith({
        where: {
          fileHash: "hash-failed",
          status: "FAILED",
        },
      });
      expect(mockPrismaDocument.create).toHaveBeenCalledTimes(1);
      expect(mockQueueAdd).toHaveBeenCalledWith("process-document", {
        documentId: "doc-retry",
      });
      expect(results).toEqual([
        {
          fileName: "retry.pdf",
          success: true,
          message: "Document uploaded and queued for processing",
          data: createdDoc,
        },
      ]);
    });

    it("does not update DB status to FAILED when validation fails before document creation", async () => {
      const file = createMockFile({ originalname: "bad.exe" });
      mockValidateDocumentFile.mockRejectedValue(
        new Error("Unsupported file type"),
      );

      const results = await uploadDocuments([file]);

      expect(mockPrismaDocument.update).not.toHaveBeenCalled();
      expect(mockPrismaDocument.create).not.toHaveBeenCalled();
      expect(results).toEqual([
        {
          fileName: "bad.exe",
          success: false,
          message: "Unsupported file type",
        },
      ]);
    });

    it("marks DB record as FAILED when documentQueue.add fails after document.create", async () => {
      const file = createMockFile({ originalname: "queue-fail.pdf" });
      mockValidateDocumentFile.mockResolvedValue({
        fileHash: "hash-qf",
        mimeType: "application/pdf",
      });
      mockPrismaDocument.findFirst.mockResolvedValue(null);
      mockPrismaDocument.deleteMany.mockResolvedValue({ count: 0 });
      mockPrismaDocument.create.mockResolvedValue({
        id: "doc-qf",
        title: "queue-fail",
        fileName: "queue-fail.pdf",
        fileSize: 1024,
        status: "UPLOADED",
        createdAt: new Date("2026-01-01T00:00:00Z"),
      });
      mockQueueAdd.mockRejectedValue(new Error("Redis connection refused"));
      mockPrismaDocument.update.mockResolvedValue({
        id: "doc-qf",
        status: "FAILED",
      });

      const results = await uploadDocuments([file]);

      expect(mockPrismaDocument.update).toHaveBeenCalledWith({
        where: { id: "doc-qf" },
        data: { status: "FAILED" },
      });
      expect(results).toEqual([
        {
          fileName: "queue-fail.pdf",
          success: false,
          message: "Redis connection refused",
        },
      ]);
    });

    it("falls back to generic message when a non-Error value is thrown", async () => {
      const file = createMockFile({ originalname: "unknown.pdf" });
      mockValidateDocumentFile.mockRejectedValue("unexpected-string-error");

      const results = await uploadDocuments([file]);

      expect(mockPrismaDocument.update).not.toHaveBeenCalled();
      expect(results).toEqual([
        {
          fileName: "unknown.pdf",
          success: false,
          message: "Failed to upload document",
        },
      ]);
    });
  });
});
