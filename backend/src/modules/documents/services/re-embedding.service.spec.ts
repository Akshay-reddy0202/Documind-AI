import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGenerateEmbedding,
  mockGetAllChunks,
  mockUpdateEmbedding,
} = vi.hoisted(() => ({
  mockGenerateEmbedding: vi.fn(),
  mockGetAllChunks: vi.fn(),
  mockUpdateEmbedding: vi.fn(),
}));

vi.mock("../../../config/prisma.js", () => ({
  prisma: {},
}));

vi.mock("../../embeddings/gemini-embedding.provider.js", () => ({
  GeminiEmbeddingProvider: vi.fn(function () {
    return {
      generateEmbedding: mockGenerateEmbedding,
    };
  }),
}));

vi.mock("../repositories/prisma-document-chunk.repository.js", () => ({
  PrismaDocumentChunkRepository: vi.fn(function () {
    return {
      getAllChunks: mockGetAllChunks,
      updateEmbedding: mockUpdateEmbedding,
    };
  }),
}));

import { reEmbedAllChunks } from "./re-embedding.service.js";

describe("re-embedding.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("does not generate or update embeddings when there are 0 chunks", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    mockGetAllChunks.mockResolvedValue([]);

    await reEmbedAllChunks();

    expect(mockGetAllChunks).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith("Found 0 chunks to re-embed");
    expect(mockGenerateEmbedding).not.toHaveBeenCalled();
    expect(mockUpdateEmbedding).not.toHaveBeenCalled();
  });

  it("generates embeddings and updates each chunk in order", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const callOrder: string[] = [];

    mockGetAllChunks.mockResolvedValue([
      { id: "chunk-1", content: "first text" },
      { id: "chunk-2", content: "second text" },
    ]);

    mockGenerateEmbedding.mockImplementation(async (content: string) => {
      callOrder.push(`embed:${content}`);
      return content === "first text" ? [0.1, 0.2] : [0.3, 0.4];
    });

    mockUpdateEmbedding.mockImplementation(async (id: string) => {
      callOrder.push(`update:${id}`);
    });

    await reEmbedAllChunks();

    expect(logSpy).toHaveBeenCalledWith("Found 2 chunks to re-embed");
    expect(mockGenerateEmbedding).toHaveBeenNthCalledWith(1, "first text");
    expect(mockGenerateEmbedding).toHaveBeenNthCalledWith(2, "second text");
    expect(mockUpdateEmbedding).toHaveBeenNthCalledWith(1, "chunk-1", [0.1, 0.2]);
    expect(mockUpdateEmbedding).toHaveBeenNthCalledWith(2, "chunk-2", [0.3, 0.4]);
    expect(callOrder).toEqual([
      "embed:first text",
      "update:chunk-1",
      "embed:second text",
      "update:chunk-2",
    ]);
  });

  it("propagates errors from generateEmbedding", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    mockGetAllChunks.mockResolvedValue([{ id: "chunk-1", content: "fail text" }]);
    mockGenerateEmbedding.mockRejectedValue(new Error("Embedding API error"));

    await expect(reEmbedAllChunks()).rejects.toThrow("Embedding API error");
    expect(mockUpdateEmbedding).not.toHaveBeenCalled();
  });

  it("propagates errors from updateEmbedding", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    mockGetAllChunks.mockResolvedValue([{ id: "chunk-1", content: "ok text" }]);
    mockGenerateEmbedding.mockResolvedValue([0.1, 0.2]);
    mockUpdateEmbedding.mockRejectedValue(new Error("DB update failed"));

    await expect(reEmbedAllChunks()).rejects.toThrow("DB update failed");
  });
});
