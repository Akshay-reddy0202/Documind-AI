import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import type { KeywordChunk } from "../retrieval.types.js";
import { PrismaKeywordSearchRepository } from "./prisma-keyword-search.repository.js";

function createMockPrisma() {
  const queryRaw = vi.fn<
    (strings: TemplateStringsArray, ...values: unknown[]) => Promise<KeywordChunk[]>
  >();
  const prisma = {
    $queryRaw: queryRaw,
  } as unknown as PrismaClient;

  return { prisma, queryRaw };
}

describe("PrismaKeywordSearchRepository", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("returns an empty array without calling $queryRaw for an empty query", async () => {
    const { prisma, queryRaw } = createMockPrisma();
    const repository = new PrismaKeywordSearchRepository(prisma);

    const result = await repository.searchByKeywords("", 10);

    expect(result).toEqual([]);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("returns an empty array without calling $queryRaw for a whitespace-only query", async () => {
    const { prisma, queryRaw } = createMockPrisma();
    const repository = new PrismaKeywordSearchRepository(prisma);

    const result = await repository.searchByKeywords("   \n\t ", 10);

    expect(result).toEqual([]);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("trims the query and passes trimmed query and limit to $queryRaw with expected SQL, returning chunks", async () => {
    const { prisma, queryRaw } = createMockPrisma();
    const repository = new PrismaKeywordSearchRepository(prisma);
    const expectedChunks: KeywordChunk[] = [
      {
        id: "chunk-2",
        documentId: "doc-1",
        content: "Configuring database pool settings",
        pageNumber: 4,
        chunkIndex: 1,
        rank: 0.75,
      },
    ];
    queryRaw.mockResolvedValueOnce(expectedChunks);

    const result = await repository.searchByKeywords("  database pool  ", 5);

    expect(result).toEqual(expectedChunks);
    expect(queryRaw).toHaveBeenCalledTimes(1);

    const [strings, ...values] = queryRaw.mock.calls[0];
    const sql = strings.join("?");
    expect(sql).toContain("websearch_to_tsquery");
    expect(sql).toContain("PROCESSED");
    expect(values).toEqual(["database pool", "database pool", 5]);
  });

  it("returns an empty array when $queryRaw resolves with no matching chunks", async () => {
    const { prisma, queryRaw } = createMockPrisma();
    const repository = new PrismaKeywordSearchRepository(prisma);
    queryRaw.mockResolvedValueOnce([]);

    const result = await repository.searchByKeywords("nonexistent term", 5);

    expect(result).toEqual([]);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("propagates rejections from $queryRaw", async () => {
    const { prisma, queryRaw } = createMockPrisma();
    const repository = new PrismaKeywordSearchRepository(prisma);
    const dbError = new Error("Query execution failed");
    queryRaw.mockRejectedValueOnce(dbError);

    await expect(
      repository.searchByKeywords("database pool", 5),
    ).rejects.toThrow("Query execution failed");
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });
});
