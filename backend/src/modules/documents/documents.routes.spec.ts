import http from "node:http";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import errorMiddleware from "../../middleware/error.middleware.js";

const {
  registeredUploadArgs,
  uploadArrayMock,
  uploadMiddlewareMock,
  uploadDocumentsMock,
  getDocumentsMock,
  getDocumentMock,
  getDocumentFileMock,
  updateDocumentMock,
  deleteDocumentMock,
  streamDocumentStatusMock,
} = vi.hoisted(() => {
  const registeredUploadArgs: unknown[][] = [];
  const uploadMiddleware = vi.fn(
    (_req: Request, _res: Response, next: NextFunction) => {
      next();
    },
  );

  return {
    registeredUploadArgs,
    uploadMiddlewareMock: uploadMiddleware,
    uploadArrayMock: vi.fn((...args: unknown[]) => {
      registeredUploadArgs.push(args);
      return uploadMiddleware;
    }),
    uploadDocumentsMock: vi.fn((_req: Request, res: Response) => {
      res.status(202).json({ success: true, handler: "uploadDocuments" });
    }),
    getDocumentsMock: vi.fn((_req: Request, res: Response) => {
      res.status(200).json({ success: true, handler: "getDocuments" });
    }),
    getDocumentMock: vi.fn((req: Request, res: Response) => {
      res
        .status(200)
        .json({ success: true, handler: "getDocument", id: req.params.id });
    }),
    getDocumentFileMock: vi.fn((req: Request, res: Response) => {
      res
        .status(200)
        .json({ success: true, handler: "getDocumentFile", id: req.params.id });
    }),
    updateDocumentMock: vi.fn((req: Request, res: Response) => {
      res.status(200).json({
        success: true,
        handler: "updateDocument",
        id: req.params.id,
        body: req.body,
      });
    }),
    deleteDocumentMock: vi.fn((req: Request, res: Response) => {
      res
        .status(200)
        .json({ success: true, handler: "deleteDocument", id: req.params.id });
    }),
    streamDocumentStatusMock: vi.fn((req: Request, res: Response) => {
      res.status(200).json({
        success: true,
        handler: "streamDocumentStatus",
        id: req.params.id,
      });
    }),
  };
});

vi.mock("./documents.controller.js", () => ({
  uploadDocuments: uploadDocumentsMock,
  getDocuments: getDocumentsMock,
  getDocument: getDocumentMock,
  getDocumentFile: getDocumentFileMock,
  updateDocument: updateDocumentMock,
  deleteDocument: deleteDocumentMock,
}));

vi.mock("./document-status.controller.js", () => ({
  streamDocumentStatus: streamDocumentStatusMock,
}));

vi.mock("./documents.upload.js", () => ({
  default: {
    array: uploadArrayMock,
  },
}));

const { default: documentsRouter } = await import("./documents.routes.js");

describe("documents.routes", () => {
  let server: http.Server | null = null;

  const startServer = async (): Promise<string> => {
    const app = express();
    app.use(express.json());
    app.use("/api/documents", documentsRouter);
    app.use(errorMiddleware);

    server = http.createServer(app);

    await new Promise<void>((resolve) => {
      server?.listen(0, "127.0.0.1", () => resolve());
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected server to listen on an ephemeral port");
    }

    return `http://127.0.0.1:${address.port}/api/documents`;
  };

  afterEach(async () => {
    uploadMiddlewareMock.mockClear();
    uploadDocumentsMock.mockClear();
    getDocumentsMock.mockClear();
    getDocumentMock.mockClear();
    getDocumentFileMock.mockClear();
    updateDocumentMock.mockClear();
    deleteDocumentMock.mockClear();
    streamDocumentStatusMock.mockClear();
    vi.restoreAllMocks();

    if (server) {
      const currentServer = server;
      server = null;
      await new Promise<void>((resolve, reject) => {
        currentServer.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    }
  });

  it("registers upload.array('files', 5) and routes POST /upload to uploadDocuments", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/upload`, { method: "POST" });
    const body = (await response.json()) as {
      success: boolean;
      handler: string;
    };

    expect(response.status).toBe(202);
    expect(body).toEqual({ success: true, handler: "uploadDocuments" });
    expect(registeredUploadArgs).toContainEqual(["files", 5]);
    expect(uploadMiddlewareMock).toHaveBeenCalledTimes(1);
    expect(uploadDocumentsMock).toHaveBeenCalledTimes(1);
  });

  it("routes GET / to getDocuments", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/`);
    const body = (await response.json()) as {
      success: boolean;
      handler: string;
    };

    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, handler: "getDocuments" });
    expect(getDocumentsMock).toHaveBeenCalledTimes(1);
  });

  it("validates params and routes GET /:id to getDocument", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/doc-123`);
    const body = (await response.json()) as {
      success: boolean;
      handler: string;
      id: string;
    };

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      handler: "getDocument",
      id: "doc-123",
    });
    expect(getDocumentMock).toHaveBeenCalledTimes(1);
  });

  it("validates params and routes GET /:id/file to getDocumentFile", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/doc-123/file`);
    const body = (await response.json()) as {
      success: boolean;
      handler: string;
      id: string;
    };

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      handler: "getDocumentFile",
      id: "doc-123",
    });
    expect(getDocumentFileMock).toHaveBeenCalledTimes(1);
  });

  it("returns 400 without calling updateDocument when PATCH /:id body is empty", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/doc-123`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const body = (await response.json()) as {
      success: boolean;
      message: string;
    };

    expect(response.status).toBe(400);
    expect(body).toEqual({
      success: false,
      message: "At least one field is required to update",
    });
    expect(updateDocumentMock).not.toHaveBeenCalled();
  });

  it("returns 400 without calling updateDocument when PATCH /:id title is shorter than 3 chars", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/doc-123`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "ab" }),
    });
    const body = (await response.json()) as {
      success: boolean;
      message: string;
    };

    expect(response.status).toBe(400);
    expect(body).toEqual({
      success: false,
      message: "Title must be at least 3 characters",
    });
    expect(updateDocumentMock).not.toHaveBeenCalled();
  });

  it("calls updateDocument when PATCH /:id params and body are valid", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/doc-123`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Updated Report" }),
    });
    const body = (await response.json()) as {
      success: boolean;
      handler: string;
      id: string;
      body: { title: string };
    };

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      handler: "updateDocument",
      id: "doc-123",
      body: { title: "Updated Report" },
    });
    expect(updateDocumentMock).toHaveBeenCalledTimes(1);
  });

  it("routes DELETE /:id to deleteDocument", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/doc-123`, {
      method: "DELETE",
    });
    const body = (await response.json()) as {
      success: boolean;
      handler: string;
      id: string;
    };

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      handler: "deleteDocument",
      id: "doc-123",
    });
    expect(deleteDocumentMock).toHaveBeenCalledTimes(1);
  });

  it("routes GET /:id/status/stream to streamDocumentStatus", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/doc-123/status/stream`);
    const body = (await response.json()) as {
      success: boolean;
      handler: string;
      id: string;
    };

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      handler: "streamDocumentStatus",
      id: "doc-123",
    });
    expect(streamDocumentStatusMock).toHaveBeenCalledTimes(1);
  });
});
