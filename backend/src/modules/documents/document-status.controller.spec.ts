import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class MockSubscriber extends EventEmitter {
  subscribe = vi.fn<(channel: string) => Promise<number>>(async () => 1);
  unsubscribe = vi.fn<(channel: string) => Promise<number>>(async () => 1);
  disconnect = vi.fn<() => void>();
}

const { findUniqueMock, duplicateMock, DOCUMENT_STATUS_CHANNEL } = vi.hoisted(
  () => ({
    findUniqueMock: vi.fn(),
    duplicateMock: vi.fn(),
    DOCUMENT_STATUS_CHANNEL: "document-status",
  }),
);

vi.mock("../../config/prisma.js", () => ({
  prisma: {
    document: {
      findUnique: findUniqueMock,
    },
  },
}));

vi.mock("../../config/redis-subscriber.js", () => ({
  DOCUMENT_STATUS_CHANNEL,
  redisSubscriber: {
    duplicate: duplicateMock,
  },
}));

import { streamDocumentStatus } from "./document-status.controller.js";

type MockRequest = EventEmitter & {
  params: { id: string };
};

type MockResponse = {
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
  setHeader: ReturnType<typeof vi.fn>;
  flushHeaders: ReturnType<typeof vi.fn>;
  write: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
};

const createMockRequest = (id: string): MockRequest => {
  const emitter = new EventEmitter() as MockRequest;
  emitter.params = { id };
  return emitter;
};

const createMockResponse = (): { res: Response; mocks: MockResponse } => {
  const status = vi.fn();
  const json = vi.fn();
  const setHeader = vi.fn();
  const flushHeaders = vi.fn();
  const write = vi.fn();
  const end = vi.fn();

  const resObj = {
    status,
    json,
    setHeader,
    flushHeaders,
    write,
    end,
  };

  status.mockReturnValue(resObj);
  json.mockReturnValue(resObj);

  return {
    res: resObj as unknown as Response,
    mocks: { status, json, setHeader, flushHeaders, write, end },
  };
};

describe("document-status.controller", () => {
  let mockSubscriber: MockSubscriber;

  beforeEach(() => {
    mockSubscriber = new MockSubscriber();
    duplicateMock.mockReturnValue(mockSubscriber);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("returns 404 without duplicating subscriber or setting SSE headers when document is not found", async () => {
    findUniqueMock.mockResolvedValueOnce(null);
    const req = createMockRequest("missing-doc");
    const { res, mocks } = createMockResponse();

    await streamDocumentStatus(req as unknown as Request, res);

    expect(findUniqueMock).toHaveBeenCalledWith({
      where: { id: "missing-doc" },
      select: { id: true, status: true },
    });
    expect(mocks.status).toHaveBeenCalledWith(404);
    expect(mocks.json).toHaveBeenCalledWith({
      success: false,
      message: "Document not found",
    });
    expect(duplicateMock).not.toHaveBeenCalled();
    expect(mocks.setHeader).not.toHaveBeenCalled();
    expect(mocks.flushHeaders).not.toHaveBeenCalled();
  });

  it("sets SSE headers, subscribes, and emits initial document-status event", async () => {
    findUniqueMock.mockResolvedValueOnce({
      id: "doc-1",
      status: "PROCESSING",
    });
    const req = createMockRequest("doc-1");
    const { res, mocks } = createMockResponse();

    await streamDocumentStatus(req as unknown as Request, res);

    expect(mocks.setHeader).toHaveBeenCalledWith(
      "Content-Type",
      "text/event-stream",
    );
    expect(mocks.setHeader).toHaveBeenCalledWith(
      "Cache-Control",
      "no-cache, no-transform",
    );
    expect(mocks.setHeader).toHaveBeenCalledWith("Connection", "keep-alive");
    expect(mocks.flushHeaders).toHaveBeenCalledTimes(1);

    expect(duplicateMock).toHaveBeenCalledTimes(1);
    expect(mockSubscriber.subscribe).toHaveBeenCalledWith("document-status");
    expect(mocks.write).toHaveBeenNthCalledWith(1, "event: document-status\n");
    expect(mocks.write).toHaveBeenNthCalledWith(
      2,
      `data: ${JSON.stringify({ documentId: "doc-1", status: "PROCESSING" })}\n\n`,
    );
  });

  it("filters Redis messages by channel, valid JSON, and matching documentId", async () => {
    findUniqueMock.mockResolvedValueOnce({
      id: "doc-1",
      status: "PENDING",
    });
    const req = createMockRequest("doc-1");
    const { res, mocks } = createMockResponse();

    await streamDocumentStatus(req as unknown as Request, res);
    mocks.write.mockClear();

    // Ignores other channels
    mockSubscriber.emit(
      "message",
      "other-channel",
      JSON.stringify({ documentId: "doc-1", status: "COMPLETED" }),
    );
    expect(mocks.write).not.toHaveBeenCalled();

    // Ignores malformed JSON without crashing
    expect(() => {
      mockSubscriber.emit("message", "document-status", "{not-valid-json");
    }).not.toThrow();
    expect(mocks.write).not.toHaveBeenCalled();

    // Ignores events for other documentIds
    mockSubscriber.emit(
      "message",
      "document-status",
      JSON.stringify({ documentId: "doc-2", status: "COMPLETED" }),
    );
    expect(mocks.write).not.toHaveBeenCalled();

    // Writes SSE event for matching documentId
    mockSubscriber.emit(
      "message",
      "document-status",
      JSON.stringify({ documentId: "doc-1", status: "COMPLETED" }),
    );
    expect(mocks.write).toHaveBeenCalledTimes(2);
    expect(mocks.write).toHaveBeenNthCalledWith(1, "event: document-status\n");
    expect(mocks.write).toHaveBeenNthCalledWith(
      2,
      `data: ${JSON.stringify({ documentId: "doc-1", status: "COMPLETED" })}\n\n`,
    );
  });

  it("cleans up close listener, unsubscribes, and disconnects subscriber on req close", async () => {
    findUniqueMock.mockResolvedValueOnce({
      id: "doc-1",
      status: "PROCESSING",
    });
    const req = createMockRequest("doc-1");
    const offSpy = vi.spyOn(req, "off");
    const { res } = createMockResponse();

    await streamDocumentStatus(req as unknown as Request, res);

    expect(req.listenerCount("close")).toBe(1);
    req.emit("close");

    await Promise.resolve();

    expect(offSpy).toHaveBeenCalledWith("close", expect.any(Function));
    expect(req.listenerCount("close")).toBe(0);
    expect(mockSubscriber.unsubscribe).toHaveBeenCalledWith("document-status");
    expect(mockSubscriber.disconnect).toHaveBeenCalledTimes(1);
  });

  it("runs cleanup, calls res.end, and rethrows when subscriber.subscribe fails", async () => {
    findUniqueMock.mockResolvedValueOnce({
      id: "doc-1",
      status: "PENDING",
    });
    mockSubscriber.subscribe.mockRejectedValueOnce(
      new Error("Redis subscribe failed"),
    );

    const req = createMockRequest("doc-1");
    const offSpy = vi.spyOn(req, "off");
    const { res, mocks } = createMockResponse();

    await expect(
      streamDocumentStatus(req as unknown as Request, res),
    ).rejects.toThrow("Redis subscribe failed");

    await Promise.resolve();

    expect(offSpy).toHaveBeenCalledWith("close", expect.any(Function));
    expect(mockSubscriber.unsubscribe).toHaveBeenCalledWith("document-status");
    expect(mockSubscriber.disconnect).toHaveBeenCalledTimes(1);
    expect(mocks.end).toHaveBeenCalledTimes(1);
  });
});
