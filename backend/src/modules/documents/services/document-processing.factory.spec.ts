import { afterEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockEmbeddingInstance,
  mockRepoInstance,
  mockServiceInstance,
  embeddingProviderCalls,
  chunkRepoCalls,
  processingServiceCalls,
} = vi.hoisted(() => {
  const prisma = { __brand: "MockPrismaClient" };
  const embeddingInstance = { generateEmbedding: vi.fn() };
  const repoInstance = {
    createChunk: vi.fn(),
    createManyChunks: vi.fn(),
    getAllChunks: vi.fn(),
    updateEmbedding: vi.fn(),
  };
  const serviceInstance = { processDocument: vi.fn() };

  return {
    mockPrisma: prisma,
    mockEmbeddingInstance: embeddingInstance,
    mockRepoInstance: repoInstance,
    mockServiceInstance: serviceInstance,
    embeddingProviderCalls: [] as unknown[][],
    chunkRepoCalls: [] as unknown[][],
    processingServiceCalls: [] as unknown[][],
  };
});

vi.mock("../../../config/prisma.js", () => ({
  prisma: mockPrisma,
}));

vi.mock("../../embeddings/gemini-embedding.provider.js", () => ({
  GeminiEmbeddingProvider: vi.fn(function (...args: unknown[]) {
    embeddingProviderCalls.push(args);
    return mockEmbeddingInstance;
  }),
}));

vi.mock("../repositories/prisma-document-chunk.repository.js", () => ({
  PrismaDocumentChunkRepository: vi.fn(function (...args: unknown[]) {
    chunkRepoCalls.push(args);
    return mockRepoInstance;
  }),
}));

vi.mock("./prisma-document-processing.service.js", () => ({
  PrismaDocumentProcessingService: vi.fn(function (...args: unknown[]) {
    processingServiceCalls.push(args);
    return mockServiceInstance;
  }),
}));

import { documentProcessingService } from "./document-processing.factory.js";

describe("document-processing.factory", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("constructs documentProcessingService with GeminiEmbeddingProvider and PrismaDocumentChunkRepository(prisma)", () => {
    expect(embeddingProviderCalls).toEqual([[]]);
    expect(chunkRepoCalls).toEqual([[mockPrisma]]);
    expect(processingServiceCalls).toEqual([
      [mockEmbeddingInstance, mockRepoInstance],
    ]);
    expect(documentProcessingService).toBe(mockServiceInstance);
  });
});
