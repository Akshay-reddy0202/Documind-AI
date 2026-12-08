import { afterEach, describe, expect, it, vi } from "vitest";

const {
  mockLlmProviderInstance,
  MockGeminiLlmProvider,
  mockRetrievalService,
  mockIssueRepository,
  mockIssueRetrievalServiceInstance,
  MockIssueRetrievalService,
  mockQueryRewriterInstance,
  MockQueryRewriterService,
  mockRagServiceInstance,
  MockRagService,
} = vi.hoisted(() => {
  const mockLlmProviderInstance = { tag: "llmProvider" };
  const mockRetrievalService = { tag: "retrievalService" };
  const mockIssueRepository = { tag: "issueRepository" };
  const mockIssueRetrievalServiceInstance = { tag: "issueRetrievalService" };
  const mockQueryRewriterInstance = { tag: "queryRewriter" };
  const mockRagServiceInstance = { tag: "ragService" };

  return {
    mockLlmProviderInstance,
    MockGeminiLlmProvider: vi.fn(function () {
      return mockLlmProviderInstance;
    }),
    mockRetrievalService,
    mockIssueRepository,
    mockIssueRetrievalServiceInstance,
    MockIssueRetrievalService: vi.fn(function () {
      return mockIssueRetrievalServiceInstance;
    }),
    mockQueryRewriterInstance,
    MockQueryRewriterService: vi.fn(function () {
      return mockQueryRewriterInstance;
    }),
    mockRagServiceInstance,
    MockRagService: vi.fn(function () {
      return mockRagServiceInstance;
    }),
  };
});

vi.mock("../llm/gemini-llm.provider.js", () => ({
  GeminiLlmProvider: MockGeminiLlmProvider,
}));

vi.mock("../retrieval/retrieval.factory.js", () => ({
  retrievalService: mockRetrievalService,
}));

vi.mock("../issues/issues.factory.js", () => ({
  issueRepository: mockIssueRepository,
}));

vi.mock("./services/issue-retrieval.service.js", () => ({
  IssueRetrievalService: MockIssueRetrievalService,
}));

vi.mock("./services/query-rewriter.service.js", () => ({
  QueryRewriterService: MockQueryRewriterService,
}));

vi.mock("./rag.service.js", () => ({
  RagService: MockRagService,
}));

describe("rag.factory", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("constructs ragService with (retrievalService, llmProvider, issueRetrievalService, queryRewriter)", async () => {
    vi.resetModules();
    const { ragService } = await import("./rag.factory.js");

    expect(MockGeminiLlmProvider).toHaveBeenCalledTimes(1);
    expect(MockIssueRetrievalService).toHaveBeenCalledTimes(1);
    expect(MockIssueRetrievalService).toHaveBeenCalledWith(mockIssueRepository);
    expect(MockQueryRewriterService).toHaveBeenCalledTimes(1);

    expect(MockRagService).toHaveBeenCalledTimes(1);
    expect(MockRagService).toHaveBeenCalledWith(
      mockRetrievalService,
      mockLlmProviderInstance,
      mockIssueRetrievalServiceInstance,
      mockQueryRewriterInstance,
    );

    expect(ragService).toBe(mockRagServiceInstance);
  });
});
