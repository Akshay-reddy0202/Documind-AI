import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtractedPage, TextChunk } from "../../chunking/chunking.types.js";
import type { EmbeddingProvider } from "../../embeddings/embedding.provider.js";
import type { DocumentChunkRepository } from "../repositories/document-chunk.repository.js";

const { mockChunkPages } = vi.hoisted(() => ({
  mockChunkPages: vi.fn(),
}));

vi.mock("../../chunking/chunking.service.js", () => ({
  chunkPages: mockChunkPages,
}));

import { PrismaDocumentProcessingService } from "./prisma-document-processing.service.js";

describe("PrismaDocumentProcessingService", () => {
  let mockEmbeddingProvider: EmbeddingProvider;
  let mockChunkRepository: DocumentChunkRepository;
  let service: PrismaDocumentProcessingService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockEmbeddingProvider = {
      generateEmbedding: vi.fn(),
    };
    mockChunkRepository = {
      createChunk: vi.fn(),
      createManyChunks: vi.fn(),
      getAllChunks: vi.fn(),
      updateEmbedding: vi.fn(),
    };
    service = new PrismaDocumentProcessingService(
      mockEmbeddingProvider,
      mockChunkRepository,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("chunks pages, embeds chunks with concurrency limit of 5, and stores them", async () => {
    const pages: ExtractedPage[] = [
      { pageNumber: 1, text: "Page 1 content" },
      { pageNumber: 2, text: "Page 2 content" },
    ];
    const chunks: TextChunk[] = Array.from({ length: 8 }, (_, index) => ({
      content: `chunk-${index}`,
      pageNumber: index < 4 ? 1 : 2,
      chunkIndex: index,
    }));

    mockChunkPages.mockReturnValue(chunks);

    let activeCount = 0;
    let maxActiveCount = 0;

    vi.mocked(mockEmbeddingProvider.generateEmbedding).mockImplementation(
      async (text: string) => {
        activeCount += 1;
        maxActiveCount = Math.max(maxActiveCount, activeCount);
        await new Promise((resolve) => setTimeout(resolve, 10));
        activeCount -= 1;
        return [text.length, 0.5];
      },
    );
    vi.mocked(mockChunkRepository.createManyChunks).mockResolvedValue(undefined);

    await service.processDocument("doc-123", pages);

    expect(mockChunkPages).toHaveBeenCalledWith(pages);
    expect(mockEmbeddingProvider.generateEmbedding).toHaveBeenCalledTimes(8);
    expect(maxActiveCount).toBeLessThanOrEqual(5);
    expect(maxActiveCount).toBeGreaterThan(1);

    expect(mockChunkRepository.createManyChunks).toHaveBeenCalledTimes(1);
    expect(mockChunkRepository.createManyChunks).toHaveBeenCalledWith(
      chunks.map((chunk) => ({
        documentId: "doc-123",
        content: chunk.content,
        pageNumber: chunk.pageNumber,
        chunkIndex: chunk.chunkIndex,
        embedding: [chunk.content.length, 0.5],
      })),
    );
  });

  it("calls createManyChunks with an empty array when pages produce no chunks", async () => {
    mockChunkPages.mockReturnValue([]);
    vi.mocked(mockChunkRepository.createManyChunks).mockResolvedValue(undefined);

    await service.processDocument("doc-empty", []);

    expect(mockChunkPages).toHaveBeenCalledWith([]);
    expect(mockEmbeddingProvider.generateEmbedding).not.toHaveBeenCalled();
    expect(mockChunkRepository.createManyChunks).toHaveBeenCalledWith([]);
  });

  it("propagates embedding generation errors and skips createManyChunks", async () => {
    const chunks: TextChunk[] = [
      { content: "chunk-0", pageNumber: 1, chunkIndex: 0 },
    ];
    mockChunkPages.mockReturnValue(chunks);
    vi.mocked(mockEmbeddingProvider.generateEmbedding).mockRejectedValue(
      new Error("Gemini rate limit"),
    );

    await expect(
      service.processDocument("doc-err", [{ pageNumber: 1, text: "text" }]),
    ).rejects.toThrow("Gemini rate limit");

    expect(mockChunkRepository.createManyChunks).not.toHaveBeenCalled();
  });
});
