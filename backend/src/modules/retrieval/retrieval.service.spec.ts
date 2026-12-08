import { afterEach, beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import type { EmbeddingProvider } from "../embeddings/embedding.provider.js";
import type { KeywordSearchRepository } from "./repositories/keyword-search.repository.js";
import type { VectorSearchRepository } from "./repositories/vector-search.repository.js";
import {
  DEFAULT_RETRIEVAL_DISTANCE_THRESHOLD,
  DEFAULT_RRF_K,
} from "./retrieval.constants.js";
import { RetrievalService } from "./retrieval.service.js";
import type { KeywordChunk, SimilarChunk } from "./retrieval.types.js";

function makeSimilarChunk(
  id: string,
  overrides: Partial<SimilarChunk> = {},
): SimilarChunk {
  return {
    id,
    documentId: `doc-${id}`,
    content: `vector content ${id}`,
    pageNumber: 1,
    chunkIndex: 0,
    distance: 0.2,
    ...overrides,
  };
}

function makeKeywordChunk(
  id: string,
  overrides: Partial<KeywordChunk> = {},
): KeywordChunk {
  return {
    id,
    documentId: `doc-${id}`,
    content: `keyword content ${id}`,
    pageNumber: 1,
    chunkIndex: 0,
    rank: 0.8,
    ...overrides,
  };
}

describe("RetrievalService", () => {
  let embeddingProvider: Mocked<EmbeddingProvider>;
  let vectorSearchRepository: Mocked<VectorSearchRepository>;
  let keywordSearchRepository: Mocked<KeywordSearchRepository>;
  let service: RetrievalService;

  beforeEach(() => {
    embeddingProvider = {
      generateEmbedding: vi.fn(),
    };
    vectorSearchRepository = {
      searchSimilarChunks: vi.fn(),
    };
    keywordSearchRepository = {
      searchByKeywords: vi.fn(),
    };

    service = new RetrievalService(
      embeddingProvider,
      vectorSearchRepository,
      keywordSearchRepository,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe("retrieve", () => {
    it("returns [] for empty string without calling providers or repositories", async () => {
      const results = await service.retrieve("");

      expect(results).toEqual([]);
      expect(embeddingProvider.generateEmbedding).not.toHaveBeenCalled();
      expect(vectorSearchRepository.searchSimilarChunks).not.toHaveBeenCalled();
      expect(keywordSearchRepository.searchByKeywords).not.toHaveBeenCalled();
    });

    it("returns [] for whitespace-only input without calling providers or repositories", async () => {
      const results = await service.retrieve("   \n\t ");

      expect(results).toEqual([]);
      expect(embeddingProvider.generateEmbedding).not.toHaveBeenCalled();
      expect(vectorSearchRepository.searchSimilarChunks).not.toHaveBeenCalled();
      expect(keywordSearchRepository.searchByKeywords).not.toHaveBeenCalled();
    });

    it("trims question and uses candidateLimit = 20 for default limit (10)", async () => {
      const embedding = [0.1, 0.2, 0.3];
      embeddingProvider.generateEmbedding.mockResolvedValue(embedding);
      vectorSearchRepository.searchSimilarChunks.mockResolvedValue([
        makeSimilarChunk("c1"),
      ]);
      keywordSearchRepository.searchByKeywords.mockResolvedValue([
        makeKeywordChunk("c2"),
      ]);

      const results = await service.retrieve("  what is rag? \n");

      expect(embeddingProvider.generateEmbedding).toHaveBeenCalledWith(
        "what is rag?",
      );
      expect(vectorSearchRepository.searchSimilarChunks).toHaveBeenCalledWith(
        embedding,
        20,
        DEFAULT_RETRIEVAL_DISTANCE_THRESHOLD,
      );
      expect(keywordSearchRepository.searchByKeywords).toHaveBeenCalledWith(
        "what is rag?",
        20,
      );
      expect(results).toHaveLength(2);
    });

    it("uses minimum candidateLimit = 20 when limit = 5", async () => {
      const embedding = [0.4, 0.5];
      embeddingProvider.generateEmbedding.mockResolvedValue(embedding);
      vectorSearchRepository.searchSimilarChunks.mockResolvedValue([]);
      keywordSearchRepository.searchByKeywords.mockResolvedValue([]);

      await service.retrieve("query", 5);

      expect(vectorSearchRepository.searchSimilarChunks).toHaveBeenCalledWith(
        embedding,
        20,
        DEFAULT_RETRIEVAL_DISTANCE_THRESHOLD,
      );
      expect(keywordSearchRepository.searchByKeywords).toHaveBeenCalledWith(
        "query",
        20,
      );
    });

    it("uses candidateLimit = 30 when limit = 15", async () => {
      const embedding = [0.7, 0.8];
      embeddingProvider.generateEmbedding.mockResolvedValue(embedding);
      vectorSearchRepository.searchSimilarChunks.mockResolvedValue([]);
      keywordSearchRepository.searchByKeywords.mockResolvedValue([]);

      await service.retrieve("query", 15);

      expect(vectorSearchRepository.searchSimilarChunks).toHaveBeenCalledWith(
        embedding,
        30,
        DEFAULT_RETRIEVAL_DISTANCE_THRESHOLD,
      );
      expect(keywordSearchRepository.searchByKeywords).toHaveBeenCalledWith(
        "query",
        30,
      );
    });

    it("logs console.warn and falls back to keyword results when generateEmbedding rejects", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const embeddingError = new Error("Embedding API down");
      embeddingProvider.generateEmbedding.mockRejectedValue(embeddingError);
      keywordSearchRepository.searchByKeywords.mockResolvedValue([
        makeKeywordChunk("k1"),
      ]);

      const results = await service.retrieve("fallback query");

      expect(warnSpy).toHaveBeenCalledWith(
        "Vector search failed, falling back to keyword search:",
        embeddingError,
      );
      expect(vectorSearchRepository.searchSimilarChunks).not.toHaveBeenCalled();
      expect(results).toEqual([
        {
          id: "k1",
          documentId: "doc-k1",
          content: "keyword content k1",
          pageNumber: 1,
          chunkIndex: 0,
          score: 1 / (DEFAULT_RRF_K + 1),
          matchSource: "keyword",
        },
      ]);
    });

    it("logs console.warn and falls back to keyword results when searchSimilarChunks rejects", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const vectorError = new Error("Vector DB error");
      embeddingProvider.generateEmbedding.mockResolvedValue([0.1, 0.2]);
      vectorSearchRepository.searchSimilarChunks.mockRejectedValue(vectorError);
      keywordSearchRepository.searchByKeywords.mockResolvedValue([
        makeKeywordChunk("k1"),
      ]);

      const results = await service.retrieve("vector fail query");

      expect(warnSpy).toHaveBeenCalledWith(
        "Vector search failed, falling back to keyword search:",
        vectorError,
      );
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        id: "k1",
        matchSource: "keyword",
      });
    });

    it("logs console.warn and falls back to vector results when searchByKeywords rejects", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const keywordError = new Error("Keyword DB error");
      embeddingProvider.generateEmbedding.mockResolvedValue([0.1, 0.2]);
      vectorSearchRepository.searchSimilarChunks.mockResolvedValue([
        makeSimilarChunk("v1"),
      ]);
      keywordSearchRepository.searchByKeywords.mockRejectedValue(keywordError);

      const results = await service.retrieve("keyword fail query");

      expect(warnSpy).toHaveBeenCalledWith(
        "Keyword search failed, falling back to vector search:",
        keywordError,
      );
      expect(results).toEqual([
        {
          id: "v1",
          documentId: "doc-v1",
          content: "vector content v1",
          pageNumber: 1,
          chunkIndex: 0,
          score: 1 / (DEFAULT_RRF_K + 1),
          matchSource: "vector",
        },
      ]);
    });

    it("returns [] when both vector and keyword searches fail", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      embeddingProvider.generateEmbedding.mockRejectedValue(
        new Error("Vector failed"),
      );
      keywordSearchRepository.searchByKeywords.mockRejectedValue(
        new Error("Keyword failed"),
      );

      const results = await service.retrieve("both fail");

      expect(warnSpy).toHaveBeenCalledTimes(2);
      expect(results).toEqual([]);
    });
  });

  describe("reciprocalRankFusion", () => {
    it("scores pure vector results with 1 / (k + rank)", () => {
      const vectorChunks = [makeSimilarChunk("v1"), makeSimilarChunk("v2")];

      const results = service.reciprocalRankFusion(vectorChunks, [], 10);

      expect(results).toEqual([
        {
          id: "v1",
          documentId: "doc-v1",
          content: "vector content v1",
          pageNumber: 1,
          chunkIndex: 0,
          score: 1 / (DEFAULT_RRF_K + 1),
          matchSource: "vector",
        },
        {
          id: "v2",
          documentId: "doc-v2",
          content: "vector content v2",
          pageNumber: 1,
          chunkIndex: 0,
          score: 1 / (DEFAULT_RRF_K + 2),
          matchSource: "vector",
        },
      ]);
    });

    it("scores pure keyword results with 1 / (k + rank)", () => {
      const keywordChunks = [makeKeywordChunk("k1"), makeKeywordChunk("k2")];

      const results = service.reciprocalRankFusion([], keywordChunks, 10);

      expect(results).toEqual([
        {
          id: "k1",
          documentId: "doc-k1",
          content: "keyword content k1",
          pageNumber: 1,
          chunkIndex: 0,
          score: 1 / (DEFAULT_RRF_K + 1),
          matchSource: "keyword",
        },
        {
          id: "k2",
          documentId: "doc-k2",
          content: "keyword content k2",
          pageNumber: 1,
          chunkIndex: 0,
          score: 1 / (DEFAULT_RRF_K + 2),
          matchSource: "keyword",
        },
      ]);
    });

    it("combines overlapping chunks as hybrid with summed RRF scores and sorts descending", () => {
      const vectorChunks = [
        makeSimilarChunk("v-only"),
        makeSimilarChunk("shared"),
      ];
      const keywordChunks = [
        makeKeywordChunk("k-only"),
        makeKeywordChunk("shared"),
      ];

      const results = service.reciprocalRankFusion(
        vectorChunks,
        keywordChunks,
        10,
      );

      expect(results.map((r) => r.id)).toEqual(["shared", "v-only", "k-only"]);
      expect(results[0]).toMatchObject({
        id: "shared",
        matchSource: "hybrid",
        score: 1 / (DEFAULT_RRF_K + 2) + 1 / (DEFAULT_RRF_K + 2),
      });
      expect(results[1]).toMatchObject({
        id: "v-only",
        matchSource: "vector",
        score: 1 / (DEFAULT_RRF_K + 1),
      });
      expect(results[2]).toMatchObject({
        id: "k-only",
        matchSource: "keyword",
        score: 1 / (DEFAULT_RRF_K + 1),
      });
    });

    it("supports a custom k constant", () => {
      const vectorChunks = [makeSimilarChunk("shared"), makeSimilarChunk("v2")];
      const keywordChunks = [makeKeywordChunk("k1"), makeKeywordChunk("shared")];

      const results = service.reciprocalRankFusion(
        vectorChunks,
        keywordChunks,
        10,
        10,
      );

      expect(results[0]).toMatchObject({
        id: "shared",
        matchSource: "hybrid",
        score: 1 / (10 + 1) + 1 / (10 + 2),
      });
      expect(results[1]).toMatchObject({
        id: "k1",
        matchSource: "keyword",
        score: 1 / (10 + 1),
      });
      expect(results[2]).toMatchObject({
        id: "v2",
        matchSource: "vector",
        score: 1 / (10 + 2),
      });
    });

    it("returns [] for empty vector and keyword inputs", () => {
      expect(service.reciprocalRankFusion([], [], 10)).toEqual([]);
    });

    it("slices fused results to limit (limit = 2 and limit = 0)", () => {
      const vectorChunks = [
        makeSimilarChunk("c1"),
        makeSimilarChunk("c2"),
        makeSimilarChunk("c3"),
      ];
      const keywordChunks = [makeKeywordChunk("c4")];

      const topTwo = service.reciprocalRankFusion(
        vectorChunks,
        keywordChunks,
        2,
      );
      expect(topTwo).toHaveLength(2);
      expect(topTwo.map((r) => r.id)).toEqual(["c1", "c4"]);

      const topZero = service.reciprocalRankFusion(
        vectorChunks,
        keywordChunks,
        0,
      );
      expect(topZero).toEqual([]);
    });
  });
});
