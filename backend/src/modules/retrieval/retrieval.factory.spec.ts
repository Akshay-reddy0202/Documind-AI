import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const prismaInstance = { __type: "PrismaClient" };
  const embeddingProviderInstance = { __type: "GeminiEmbeddingProvider" };
  const vectorSearchRepositoryInstance = {
    __type: "PrismaVectorSearchRepository",
  };
  const keywordSearchRepositoryInstance = {
    __type: "PrismaKeywordSearchRepository",
  };
  const retrievalServiceInstance = { __type: "RetrievalService" };

  const GeminiEmbeddingProviderMock = vi.fn(function () {
    return embeddingProviderInstance;
  });
  const PrismaVectorSearchRepositoryMock = vi.fn(function () {
    return vectorSearchRepositoryInstance;
  });
  const PrismaKeywordSearchRepositoryMock = vi.fn(function () {
    return keywordSearchRepositoryInstance;
  });
  const RetrievalServiceMock = vi.fn(function () {
    return retrievalServiceInstance;
  });

  return {
    prismaInstance,
    embeddingProviderInstance,
    vectorSearchRepositoryInstance,
    keywordSearchRepositoryInstance,
    retrievalServiceInstance,
    GeminiEmbeddingProviderMock,
    PrismaVectorSearchRepositoryMock,
    PrismaKeywordSearchRepositoryMock,
    RetrievalServiceMock,
  };
});

vi.mock("../../config/prisma.js", () => ({
  prisma: mocks.prismaInstance,
}));

vi.mock("../embeddings/gemini-embedding.provider.js", () => ({
  GeminiEmbeddingProvider: mocks.GeminiEmbeddingProviderMock,
}));

vi.mock("./repositories/prisma-vector-search.repository.js", () => ({
  PrismaVectorSearchRepository: mocks.PrismaVectorSearchRepositoryMock,
}));

vi.mock("./repositories/prisma-keyword-search.repository.js", () => ({
  PrismaKeywordSearchRepository: mocks.PrismaKeywordSearchRepositoryMock,
}));

vi.mock("./retrieval.service.js", () => ({
  RetrievalService: mocks.RetrievalServiceMock,
}));

describe("retrieval.factory", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("wires GeminiEmbeddingProvider, Prisma repositories with prisma, and RetrievalService", async () => {
    vi.resetModules();
    const { retrievalService } = await import("./retrieval.factory.js");

    expect(mocks.GeminiEmbeddingProviderMock).toHaveBeenCalledTimes(1);
    expect(mocks.PrismaVectorSearchRepositoryMock).toHaveBeenCalledTimes(1);
    expect(mocks.PrismaVectorSearchRepositoryMock).toHaveBeenCalledWith(
      mocks.prismaInstance,
    );
    expect(mocks.PrismaKeywordSearchRepositoryMock).toHaveBeenCalledTimes(1);
    expect(mocks.PrismaKeywordSearchRepositoryMock).toHaveBeenCalledWith(
      mocks.prismaInstance,
    );
    expect(mocks.RetrievalServiceMock).toHaveBeenCalledTimes(1);
    expect(mocks.RetrievalServiceMock).toHaveBeenCalledWith(
      mocks.embeddingProviderInstance,
      mocks.vectorSearchRepositoryInstance,
      mocks.keywordSearchRepositoryInstance,
    );
    expect(retrievalService).toBe(mocks.retrievalServiceInstance);
  });
});
