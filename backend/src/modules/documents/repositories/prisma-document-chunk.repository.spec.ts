import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import type { DocumentChunkInput } from "./document-chunk.repository.js";

const { mockCreateId } = vi.hoisted(() => ({
  mockCreateId: vi.fn(),
}));

vi.mock("@paralleldrive/cuid2", () => ({
  createId: mockCreateId,
}));

import { PrismaDocumentChunkRepository } from "./prisma-document-chunk.repository.js";

describe("PrismaDocumentChunkRepository", () => {
  let mockExecuteRaw: ReturnType<typeof vi.fn>;
  let mockQueryRaw: ReturnType<typeof vi.fn>;
  let repository: PrismaDocumentChunkRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    mockExecuteRaw = vi.fn();
    mockQueryRaw = vi.fn();
    const mockPrisma = {
      $executeRaw: mockExecuteRaw,
      $queryRaw: mockQueryRaw,
    } as unknown as PrismaClient;

    repository = new PrismaDocumentChunkRepository(mockPrisma);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe("createChunk", () => {
    it("generates an id, formats the vector, and executes raw INSERT", async () => {
      mockCreateId.mockReturnValue("cuid-1");
      mockExecuteRaw.mockResolvedValue(1);

      await repository.createChunk("doc-1", "hello world", 2, 5, [0.1, 0.2, 0.3]);

      expect(mockCreateId).toHaveBeenCalledTimes(1);
      expect(mockExecuteRaw).toHaveBeenCalledTimes(1);

      const [strings, ...values] = mockExecuteRaw.mock.calls[0] as [
        TemplateStringsArray,
        ...unknown[],
      ];
      expect(strings.join("?")).toContain('INSERT INTO "DocumentChunk"');
      expect(values).toEqual([
        "cuid-1",
        "doc-1",
        "hello world",
        2,
        5,
        "[0.1,0.2,0.3]",
      ]);
    });

    it("propagates DB errors from $executeRaw", async () => {
      mockCreateId.mockReturnValue("cuid-1");
      mockExecuteRaw.mockRejectedValue(new Error("Insert failed"));

      await expect(
        repository.createChunk("doc-1", "text", 1, 0, [0.1]),
      ).rejects.toThrow("Insert failed");
    });
  });

  describe("createManyChunks", () => {
    it("returns early without calling $executeRaw or createId when chunks array is empty", async () => {
      await repository.createManyChunks([]);

      expect(mockCreateId).not.toHaveBeenCalled();
      expect(mockExecuteRaw).not.toHaveBeenCalled();
    });

    it("passes parallel arrays to unnest in $executeRaw for non-empty chunks", async () => {
      mockCreateId
        .mockReturnValueOnce("cuid-a")
        .mockReturnValueOnce("cuid-b");
      mockExecuteRaw.mockResolvedValue(2);

      const chunks: DocumentChunkInput[] = [
        {
          documentId: "doc-1",
          content: "chunk A",
          pageNumber: 1,
          chunkIndex: 0,
          embedding: [0.1, 0.2],
        },
        {
          documentId: "doc-1",
          content: "chunk B",
          pageNumber: 2,
          chunkIndex: 1,
          embedding: [0.3, 0.4],
        },
      ];

      await repository.createManyChunks(chunks);

      expect(mockCreateId).toHaveBeenCalledTimes(2);
      expect(mockExecuteRaw).toHaveBeenCalledTimes(1);

      const [strings, ...values] = mockExecuteRaw.mock.calls[0] as [
        TemplateStringsArray,
        ...unknown[],
      ];
      expect(strings.join("?")).toContain("FROM unnest(");
      expect(values).toEqual([
        ["cuid-a", "cuid-b"],
        ["doc-1", "doc-1"],
        ["chunk A", "chunk B"],
        [1, 2],
        [0, 1],
        ["[0.1,0.2]", "[0.3,0.4]"],
      ]);
    });

    it("propagates DB errors from $executeRaw", async () => {
      mockCreateId.mockReturnValue("cuid-a");
      mockExecuteRaw.mockRejectedValue(new Error("Bulk insert failed"));

      await expect(
        repository.createManyChunks([
          {
            documentId: "doc-1",
            content: "chunk A",
            pageNumber: 1,
            chunkIndex: 0,
            embedding: [0.1],
          },
        ]),
      ).rejects.toThrow("Bulk insert failed");
    });
  });

  describe("getAllChunks", () => {
    it("queries id and content from DocumentChunk", async () => {
      const expected = [
        { id: "c-1", content: "first" },
        { id: "c-2", content: "second" },
      ];
      mockQueryRaw.mockResolvedValue(expected);

      const result = await repository.getAllChunks();

      expect(mockQueryRaw).toHaveBeenCalledTimes(1);
      const [strings] = mockQueryRaw.mock.calls[0] as [TemplateStringsArray];
      expect(strings.join("")).toContain(
        'SELECT "id","content" FROM "DocumentChunk"',
      );
      expect(result).toEqual(expected);
    });

    it("propagates DB errors from $queryRaw", async () => {
      mockQueryRaw.mockRejectedValue(new Error("Query failed"));

      await expect(repository.getAllChunks()).rejects.toThrow("Query failed");
    });
  });

  describe("updateEmbedding", () => {
    it("formats vector and executes raw UPDATE for chunkId", async () => {
      mockExecuteRaw.mockResolvedValue(1);

      await repository.updateEmbedding("chunk-99", [0.5, 0.6]);

      expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
      const [strings, ...values] = mockExecuteRaw.mock.calls[0] as [
        TemplateStringsArray,
        ...unknown[],
      ];
      expect(strings.join("?")).toContain('Update "DocumentChunk" SET "embedding"');
      expect(values).toEqual(["[0.5,0.6]", "chunk-99"]);
    });

    it("propagates DB errors from $executeRaw", async () => {
      mockExecuteRaw.mockRejectedValue(new Error("Update failed"));

      await expect(
        repository.updateEmbedding("chunk-99", [0.5]),
      ).rejects.toThrow("Update failed");
    });
  });
});
