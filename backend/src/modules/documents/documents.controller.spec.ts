import type { Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

const {
  getDocumentsServiceMock,
  getDocumentServiceMock,
  updateDocumentServiceMock,
  deleteDocumentServiceMock,
  uploadDocumentsServiceMock,
  getDocumentFileServiceMock,
} = vi.hoisted(() => ({
  getDocumentsServiceMock: vi.fn(),
  getDocumentServiceMock: vi.fn(),
  updateDocumentServiceMock: vi.fn(),
  deleteDocumentServiceMock: vi.fn(),
  uploadDocumentsServiceMock: vi.fn(),
  getDocumentFileServiceMock: vi.fn(),
}));

vi.mock("./services/documents.service.js", () => ({
  getDocuments: getDocumentsServiceMock,
  getDocument: getDocumentServiceMock,
  updateDocument: updateDocumentServiceMock,
  deleteDocument: deleteDocumentServiceMock,
  uploadDocuments: uploadDocumentsServiceMock,
  getDocumentFile: getDocumentFileServiceMock,
}));

import {
  deleteDocument,
  getDocument,
  getDocumentFile,
  getDocuments,
  updateDocument,
  uploadDocuments,
} from "./documents.controller.js";

type MockResponse = {
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
  setHeader: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
};

const createMockResponse = (): { res: Response; mocks: MockResponse } => {
  const json = vi.fn();
  const status = vi.fn();
  const setHeader = vi.fn();
  const send = vi.fn();

  const resObj = {
    status,
    json,
    setHeader,
    send,
  };

  status.mockReturnValue(resObj);
  json.mockReturnValue(resObj);

  return {
    res: resObj as unknown as Response,
    mocks: { status, json, setHeader, send },
  };
};

describe("documents.controller", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  describe("uploadDocuments", () => {
    it("returns 400 when req.files is missing", async () => {
      const req = {} as Request;
      const { res, mocks } = createMockResponse();

      await uploadDocuments(req, res);

      expect(uploadDocumentsServiceMock).not.toHaveBeenCalled();
      expect(mocks.status).toHaveBeenCalledWith(400);
      expect(mocks.json).toHaveBeenCalledWith({
        success: false,
        message: "Please upload at least one document",
      });
    });

    it("returns 400 when req.files is an empty array", async () => {
      const req = { files: [] } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await uploadDocuments(req, res);

      expect(uploadDocumentsServiceMock).not.toHaveBeenCalled();
      expect(mocks.status).toHaveBeenCalledWith(400);
      expect(mocks.json).toHaveBeenCalledWith({
        success: false,
        message: "Please upload at least one document",
      });
    });

    it("returns 200 when all uploaded documents fail queuing", async () => {
      const files = [
        { originalname: "bad.exe" },
      ] as unknown as Express.Multer.File[];
      const results = [
        { fileName: "bad.exe", success: false, error: "Unsupported type" },
      ];
      uploadDocumentsServiceMock.mockResolvedValueOnce(results);

      const req = { files } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await uploadDocuments(req, res);

      expect(uploadDocumentsServiceMock).toHaveBeenCalledWith(files);
      expect(mocks.status).toHaveBeenCalledWith(200);
      expect(mocks.json).toHaveBeenCalledWith({
        success: true,
        message: "No documents were queued for processing",
        data: results,
      });
    });

    it("returns 202 when at least one document succeeds", async () => {
      const files = [
        { originalname: "bad.exe" },
        { originalname: "good.pdf" },
      ] as unknown as Express.Multer.File[];
      const results = [
        { fileName: "bad.exe", success: false, error: "Unsupported type" },
        { fileName: "good.pdf", success: true, documentId: "doc-1" },
      ];
      uploadDocumentsServiceMock.mockResolvedValueOnce(results);

      const req = { files } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await uploadDocuments(req, res);

      expect(uploadDocumentsServiceMock).toHaveBeenCalledWith(files);
      expect(mocks.status).toHaveBeenCalledWith(202);
      expect(mocks.json).toHaveBeenCalledWith({
        success: true,
        message: "Documents accepted for background processing",
        data: results,
      });
    });

    it("propagates errors thrown by uploadDocumentsService", async () => {
      const files = [
        { originalname: "good.pdf" },
      ] as unknown as Express.Multer.File[];
      uploadDocumentsServiceMock.mockRejectedValueOnce(
        new Error("Queue unavailable"),
      );

      const req = { files } as unknown as Request;
      const { res } = createMockResponse();

      await expect(uploadDocuments(req, res)).rejects.toThrow(
        "Queue unavailable",
      );
    });
  });

  describe("getDocuments", () => {
    it("returns 200 with documents list", async () => {
      const documents = [{ id: "doc-1", title: "Report 1" }];
      getDocumentsServiceMock.mockResolvedValueOnce(documents);

      const req = {} as Request;
      const { res, mocks } = createMockResponse();

      await getDocuments(req, res);

      expect(getDocumentsServiceMock).toHaveBeenCalledTimes(1);
      expect(mocks.status).toHaveBeenCalledWith(200);
      expect(mocks.json).toHaveBeenCalledWith({
        success: true,
        message: "Documents retrieved succesfully",
        data: documents,
      });
    });
  });

  describe("getDocument", () => {
    it("returns 200 when document is found", async () => {
      const document = { id: "doc-1", title: "Report 1" };
      getDocumentServiceMock.mockResolvedValueOnce(document);

      const req = { params: { id: "doc-1" } } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await getDocument(req, res);

      expect(getDocumentServiceMock).toHaveBeenCalledWith("doc-1");
      expect(mocks.status).toHaveBeenCalledWith(200);
      expect(mocks.json).toHaveBeenCalledWith({
        success: true,
        message: "Document retrived successfully",
        data: document,
      });
    });

    it("returns 404 when document is null", async () => {
      getDocumentServiceMock.mockResolvedValueOnce(null);

      const req = { params: { id: "missing" } } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await getDocument(req, res);

      expect(getDocumentServiceMock).toHaveBeenCalledWith("missing");
      expect(mocks.status).toHaveBeenCalledWith(404);
      expect(mocks.json).toHaveBeenCalledWith({
        success: false,
        message: "Document not found",
      });
    });
  });

  describe("getDocumentFile", () => {
    it("returns 404 when document file is null", async () => {
      getDocumentFileServiceMock.mockResolvedValueOnce(null);

      const req = { params: { id: "missing" } } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await getDocumentFile(req, res);

      expect(getDocumentFileServiceMock).toHaveBeenCalledWith("missing");
      expect(mocks.status).toHaveBeenCalledWith(404);
      expect(mocks.json).toHaveBeenCalledWith({
        success: false,
        message: "Document not found",
      });
      expect(mocks.setHeader).not.toHaveBeenCalled();
      expect(mocks.send).not.toHaveBeenCalled();
    });

    it("sets Content-Type and encoded Content-Disposition headers and sends Buffer", async () => {
      const rawBytes = new Uint8Array([37, 80, 68, 70]);
      const fileName = "Q1 report (final) & notes #1.pdf";
      getDocumentFileServiceMock.mockResolvedValueOnce({
        id: "doc-1",
        fileName,
        mimeType: "application/pdf",
        fileData: rawBytes,
      });

      const req = { params: { id: "doc-1" } } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await getDocumentFile(req, res);

      expect(getDocumentFileServiceMock).toHaveBeenCalledWith("doc-1");
      expect(mocks.setHeader).toHaveBeenCalledWith(
        "Content-Type",
        "application/pdf",
      );
      expect(mocks.setHeader).toHaveBeenCalledWith(
        "Content-Disposition",
        `inline; filename="${encodeURIComponent(fileName)}"`,
      );
      expect(mocks.send).toHaveBeenCalledTimes(1);

      const sentPayload = mocks.send.mock.calls[0]?.[0];
      expect(Buffer.isBuffer(sentPayload)).toBe(true);
      expect(sentPayload).toEqual(Buffer.from(rawBytes));
    });
  });

  describe("updateDocument", () => {
    it("calls updateDocumentService with id and body and returns 200", async () => {
      const updated = { id: "doc-1", title: "New Title" };
      updateDocumentServiceMock.mockResolvedValueOnce(updated);

      const req = {
        params: { id: "doc-1" },
        body: { title: "New Title" },
      } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await updateDocument(req, res);

      expect(updateDocumentServiceMock).toHaveBeenCalledWith("doc-1", {
        title: "New Title",
      });
      expect(mocks.status).toHaveBeenCalledWith(200);
      expect(mocks.json).toHaveBeenCalledWith({
        success: true,
        message: "Document updated successfully",
        data: updated,
      });
    });
  });

  describe("deleteDocument", () => {
    it("calls deleteDocumentService with id and returns 200 with data null", async () => {
      deleteDocumentServiceMock.mockResolvedValueOnce(undefined);

      const req = { params: { id: "doc-1" } } as unknown as Request;
      const { res, mocks } = createMockResponse();

      await deleteDocument(req, res);

      expect(deleteDocumentServiceMock).toHaveBeenCalledWith("doc-1");
      expect(mocks.status).toHaveBeenCalledWith(200);
      expect(mocks.json).toHaveBeenCalledWith({
        success: true,
        message: "Document deleted successfully",
        data: null,
      });
    });
  });
});
