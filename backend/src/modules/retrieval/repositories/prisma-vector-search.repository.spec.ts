import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import type { SimilarChunk } from "../retrieval.types.js";
import { PrismaVectorSearchRepository } from "./prisma-vector-search.repository.js";

function createMockPrisma() {
  const queryRaw = vi.fn<
    (strings: TemplateStringsArray, ...values: unknown[]) => Promise<SimilarChunk[]>
  >();
  const prisma = {
    $queryRaw: queryRaw,
  } as unknown as PrismaClient;

  return { prisma, queryRaw };
}

describe("PrismaVectorSearchRepository", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("calls $queryRaw once with formatted vector, limit, distanceThreshold, and expected SQL, returning chunks", async () => {
    const { prisma, queryRaw } = createMockPrisma();
    const repository = new PrismaVectorSearchRepository(prisma);
    const expectedChunks: SimilarChunk[] = [
      {
        id: "chunk-1",
        documentId: "doc-1",
        content: "Vector search result content",
        pageNumber: 2,
        chunkIndex: 0,
        distance: 0.15,
      },
    ];
    queryRaw.mockResolvedValueOnce(expectedChunks);

    const result = await repository.searchSimilarChunks([0.1, 0.2, 0.3], 10, 0.4);

    expect(result).toEqual(expectedChunks);
    expect(queryRaw).toHaveBeenCalledTimes(1);

    const [strings, ...values] = queryRaw.mock.calls[0];
    const sql = strings.join("?");
    expect(sql).toContain("halfvec(3072)");
    expect(sql).toContain("PROCESSED");
    expect(values).toEqual(["[0.1,0.2,0.3]", "[0.1,0.2,0.3]", 10, 0.4]);
  });

  it("returns an empty array when $queryRaw resolves with no matching chunks", async () => {
    const { prisma, queryRaw } = createMockPrisma();
    const repository = new PrismaVectorSearchRepository(prisma);
    queryRaw.mockResolvedValueOnce([]);

    const result = await repository.searchSimilarChunks([0.1, 0.2, 0.3], 5, 0.25);

    expect(result).toEqual([]);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("propagates rejections from $queryRaw", async () => {
    const { prisma, queryRaw } = createMockPrisma();
    const repository = new PrismaVectorSearchRepository(prisma);
    const dbError = new Error("Database connection failed");
    queryRaw.mockRejectedValueOnce(dbError);

    await expect(
      repository.searchSimilarChunks([0.1, 0.2, 0.3], 10, 0.4),
    ).rejects.toThrow("Database connection failed");
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });
});
