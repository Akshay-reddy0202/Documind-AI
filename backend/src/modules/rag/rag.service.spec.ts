import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RagService } from "./rag.service.js";
import { DEFAULT_RETRIEVAL_LIMIT } from "../retrieval/retrieval.constants.js";
import type { ChatHistoryTurn, LlmProvider } from "../llm/llm.provider.js";
import type { FusedChunk } from "../retrieval/retrieval.types.js";
import type { RetrievalService } from "../retrieval/retrieval.service.js";
import type { IssueRetrievalService } from "./services/issue-retrieval.service.js";
import type { QueryRewriterService } from "./services/query-rewriter.service.js";
import type { IssueListItem } from "../issues/types/index.js";

function makeChunk(overrides: Partial<FusedChunk> = {}): FusedChunk {
  return {
    id: "chunk-1",
    documentId: "doc-1",
    content: "Database connection pool exhausted at 12:00 UTC.",
    pageNumber: 1,
    chunkIndex: 0,
    score: 0.85,
    matchSource: "hybrid",
    ...overrides,
  };
}

function makeIssue(
  overrides: Partial<IssueListItem> = {},
  docOverrides: Partial<IssueListItem["document"]> = {},
): IssueListItem {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: "issue-1",
    documentId: "doc-1",
    issueCode: "ISS-C1-101",
    title: "Connection pool exhaustion",
    severity: "P1",
    component: "database",
    status: "OPEN",
    firstObservedAt: now,
    description: "Pool timed out under load.",
    logSnippet: "TimeoutError: pool exhausted",
    workaround: "Restart worker",
    resolution: "Increased max connections",
    createdAt: now,
    updatedAt: now,
    ...overrides,
    document: {
      id: "doc-1",
      fileName: "incident-report.pdf",
      clientId: "client-1",
      clientName: "AlphaCorp",
      environment: "production",
      reportingPeriod: "2026-Q1",
      ...docOverrides,
    },
  };
}

describe("RagService", () => {
  let retrieveMock: ReturnType<typeof vi.fn<RetrievalService["retrieve"]>>;
  let generateAnswerMock: ReturnType<typeof vi.fn<LlmProvider["generateAnswer"]>>;
  let generateAnswerStreamMock: ReturnType<typeof vi.fn<LlmProvider["generateAnswerStream"]>>;
  let retrieveRelevantIssuesMock: ReturnType<
    typeof vi.fn<IssueRetrievalService["retrieveRelevantIssues"]>
  >;
  let rewriteMock: ReturnType<typeof vi.fn<QueryRewriterService["rewrite"]>>;

  let retrievalService: RetrievalService;
  let llmProvider: LlmProvider;
  let issueRetrievalService: IssueRetrievalService;
  let queryRewriter: QueryRewriterService;
  let ragService: RagService;

  beforeEach(() => {
    retrieveMock = vi.fn<RetrievalService["retrieve"]>().mockResolvedValue([]);
    generateAnswerMock = vi.fn<LlmProvider["generateAnswer"]>().mockResolvedValue("answer");
    generateAnswerStreamMock = vi
      .fn<LlmProvider["generateAnswerStream"]>()
      .mockResolvedValue("streamed answer");
    retrieveRelevantIssuesMock = vi
      .fn<IssueRetrievalService["retrieveRelevantIssues"]>()
      .mockResolvedValue([]);
    rewriteMock = vi
      .fn<QueryRewriterService["rewrite"]>()
      .mockImplementation(async (q: string) => q);

    retrievalService = {
      retrieve: retrieveMock,
    } as unknown as RetrievalService;

    llmProvider = {
      generateAnswer: generateAnswerMock,
      generateAnswerStream: generateAnswerStreamMock,
    };

    issueRetrievalService = {
      retrieveRelevantIssues: retrieveRelevantIssuesMock,
    } as unknown as IssueRetrievalService;

    queryRewriter = {
      rewrite: rewriteMock,
    } as unknown as QueryRewriterService;

    ragService = new RagService(
      retrievalService,
      llmProvider,
      issueRetrievalService,
      queryRewriter,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe("validation", () => {
    it("throws 'Question cannot be empty' for empty or whitespace-only questions", async () => {
      await expect(ragService.answerQuestionStream("")).rejects.toThrow(
        "Question cannot be empty",
      );
      await expect(ragService.answerQuestionStream("   \t\n  ")).rejects.toThrow(
        "Question cannot be empty",
      );

      expect(retrieveMock).not.toHaveBeenCalled();
      expect(generateAnswerStreamMock).not.toHaveBeenCalled();
    });
  });

  describe("greeting fast-path", () => {
    it.each([
      { input: "hello", expectedTrimmed: "hello" },
      { input: "  Hi!  ", expectedTrimmed: "Hi!" },
      { input: "what's up?", expectedTrimmed: "what's up?" },
      { input: "what can you do", expectedTrimmed: "what can you do" },
    ])(
      "bypasses retrieval and rewriter for greeting '$input'",
      async ({ input, expectedTrimmed }) => {
        const onMetadata = vi.fn<(meta: {
          sources: FusedChunk[];
          relatedIssues: IssueListItem[];
          searchQuery?: string;
        }) => void>();
        const onToken = vi.fn<(token: string) => void>();
        const history: ChatHistoryTurn[] = [{ role: "USER", content: "earlier" }];

        generateAnswerStreamMock.mockImplementation(
          async (_q, _ctx, _hist, tokenCb) => {
            tokenCb?.("Hello there!");
            return "Hello there!";
          },
        );

        const result = await ragService.answerQuestionStream(input, history, {
          onMetadata,
          onToken,
        });

        expect(rewriteMock).not.toHaveBeenCalled();
        expect(retrieveMock).not.toHaveBeenCalled();
        expect(retrieveRelevantIssuesMock).not.toHaveBeenCalled();

        expect(onMetadata).toHaveBeenCalledTimes(1);
        expect(onMetadata).toHaveBeenCalledWith({
          sources: [],
          relatedIssues: [],
          searchQuery: expectedTrimmed,
        });

        expect(generateAnswerStreamMock).toHaveBeenCalledTimes(1);
        expect(generateAnswerStreamMock).toHaveBeenCalledWith(
          expectedTrimmed,
          "User is greeting or asking for an introduction. No specific document context required.",
          history,
          onToken,
        );
        expect(onToken).toHaveBeenCalledWith("Hello there!");

        expect(result).toEqual({
          answer: "Hello there!",
          sources: [],
          relatedIssues: [],
          searchQuery: expectedTrimmed,
        });
      },
    );
  });

  describe("historyOrLimit overload", () => {
    it("uses array history and maybeLimit when both are provided", async () => {
      const history: ChatHistoryTurn[] = [
        { role: "USER", content: "Tell me about AlphaCorp" },
        { role: "ASSISTANT", content: "AlphaCorp had a pool issue." },
      ];
      const chunk = makeChunk();
      retrieveMock.mockResolvedValue([chunk]);

      await ragService.answerQuestionStream(
        "What caused it?",
        history,
        undefined,
        7,
      );

      expect(rewriteMock).toHaveBeenCalledWith("What caused it?", history);
      expect(retrieveMock).toHaveBeenCalledWith("What caused it?", 7);
      expect(generateAnswerStreamMock).toHaveBeenCalledWith(
        "What caused it?",
        expect.any(String),
        history,
        undefined,
      );
    });

    it("uses numeric limit and undefined history when historyOrLimit is a number", async () => {
      const chunk = makeChunk();
      retrieveMock.mockResolvedValue([chunk]);

      await ragService.answerQuestionStream("Explain timeout error", 4);

      expect(rewriteMock).toHaveBeenCalledWith("Explain timeout error", undefined);
      expect(retrieveMock).toHaveBeenCalledWith("Explain timeout error", 4);
      expect(generateAnswerStreamMock).toHaveBeenCalledWith(
        "Explain timeout error",
        expect.any(String),
        undefined,
        undefined,
      );
    });

    it("defaults to DEFAULT_RETRIEVAL_LIMIT when no limit is provided", async () => {
      const chunk = makeChunk();
      retrieveMock.mockResolvedValue([chunk]);

      await ragService.answerQuestionStream("Explain timeout error");

      expect(retrieveMock).toHaveBeenCalledWith(
        "Explain timeout error",
        DEFAULT_RETRIEVAL_LIMIT,
      );
    });
  });

  describe("query rewriting", () => {
    it("uses queryRewriter.rewrite when provided", async () => {
      const history: ChatHistoryTurn[] = [
        { role: "USER", content: "Tell me about ISS-C1-101" },
      ];
      rewriteMock.mockResolvedValue("ISS-C1-101 root cause");
      const chunk = makeChunk();
      retrieveMock.mockResolvedValue([chunk]);

      const result = await ragService.answerQuestionStream(
        "  What caused it?  ",
        history,
      );

      expect(rewriteMock).toHaveBeenCalledWith("What caused it?", history);
      expect(retrieveMock).toHaveBeenCalledWith(
        "ISS-C1-101 root cause",
        DEFAULT_RETRIEVAL_LIMIT,
      );
      expect(retrieveRelevantIssuesMock).toHaveBeenCalledWith(
        "ISS-C1-101 root cause",
        ["doc-1"],
        5,
      );
      expect(result.searchQuery).toBe("ISS-C1-101 root cause");
    });

    it("falls back to trimmedQuestion when queryRewriter is omitted", async () => {
      const serviceWithoutRewriter = new RagService(
        retrievalService,
        llmProvider,
        issueRetrievalService,
      );
      const chunk = makeChunk();
      retrieveMock.mockResolvedValue([chunk]);

      const result = await serviceWithoutRewriter.answerQuestionStream(
        "  database pool error  ",
      );

      expect(retrieveMock).toHaveBeenCalledWith(
        "database pool error",
        DEFAULT_RETRIEVAL_LIMIT,
      );
      expect(result.searchQuery).toBe("database pool error");
    });
  });

  describe("empty retrieval", () => {
    it("emits empty metadata, fallback token, and returns fallback message without calling llmProvider", async () => {
      retrieveMock.mockResolvedValue([]);
      retrieveRelevantIssuesMock.mockResolvedValue([]);
      rewriteMock.mockResolvedValue("rewritten empty query");

      const onMetadata = vi.fn<(meta: {
        sources: FusedChunk[];
        relatedIssues: IssueListItem[];
        searchQuery?: string;
      }) => void>();
      const onToken = vi.fn<(token: string) => void>();

      const result = await ragService.answerQuestionStream(
        "Something unknown",
        undefined,
        { onMetadata, onToken },
      );

      const expectedFallback =
        "No relevant information was found in the provided documents or issues";

      expect(onMetadata).toHaveBeenCalledTimes(1);
      expect(onMetadata).toHaveBeenCalledWith({
        sources: [],
        relatedIssues: [],
        searchQuery: "rewritten empty query",
      });
      expect(onToken).toHaveBeenCalledTimes(1);
      expect(onToken).toHaveBeenCalledWith(expectedFallback);
      expect(generateAnswerStreamMock).not.toHaveBeenCalled();

      expect(result).toEqual({
        answer: expectedFallback,
        sources: [],
        relatedIssues: [],
        searchQuery: "rewritten empty query",
      });
    });
  });

  describe("issueRetrievalService resilience", () => {
    it("logs console.warn and continues with chunks when issueRetrievalService rejects", async () => {
      const chunk = makeChunk();
      const dbError = new Error("Database connection lost");
      retrieveMock.mockResolvedValue([chunk]);
      retrieveRelevantIssuesMock.mockRejectedValue(dbError);
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      const result = await ragService.answerQuestionStream("Check database error");

      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "Issue retrieval failed, proceeding with chunk context only:",
        dbError,
      );
      expect(generateAnswerStreamMock).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        answer: "streamed answer",
        sources: [chunk],
        relatedIssues: [],
        searchQuery: "Check database error",
      });
    });
  });

  describe("dual-stream context assembly", () => {
    it("formats structured issues and verbatim chunks, emits metadata before tokens, and forwards args to llmProvider", async () => {
      const issueWithNameAndMeta = makeIssue(
        {
          id: "i-1",
          issueCode: "ISS-C1-101",
          title: "Pool Exhaustion",
          component: "database",
          severity: "P1",
          status: "OPEN",
          description: "Max pool reached.",
          workaround: "Restart service",
          resolution: "Increased pool size",
        },
        {
          id: "doc-1",
          clientName: "AlphaCorp",
          clientId: "client-1",
          environment: "production",
          reportingPeriod: "2026-Q1",
        },
      );

      const issueWithClientIdOnly = makeIssue(
        {
          id: "i-2",
          documentId: "doc-2",
          issueCode: "ISS-C2-202",
          title: "Webhook Delay",
          component: "webhooks",
          severity: "P2",
          status: "MITIGATED",
          description: "Delayed delivery.",
          workaround: null,
          resolution: null,
        },
        {
          id: "doc-2",
          clientName: null,
          clientId: "client-2",
          environment: null,
          reportingPeriod: null,
        },
      );

      const issueUnassigned = makeIssue(
        {
          id: "i-3",
          documentId: "doc-1",
          issueCode: "ISS-GEN-303",
          title: "Cache Miss",
          component: "cache",
          severity: "P3",
          status: "RESOLVED",
          description: "Cold cache on startup.",
          workaround: null,
          resolution: "Pre-warmed cache",
        },
        {
          id: "doc-1",
          clientName: null,
          clientId: null,
          environment: null,
          reportingPeriod: null,
        },
      );

      const chunk1 = makeChunk({ id: "c-1", documentId: "doc-1", content: "Log line A" });
      const chunk2 = makeChunk({ id: "c-2", documentId: "doc-1", content: "Log line B" });
      const chunk3 = makeChunk({ id: "c-3", documentId: "doc-2", content: "Log line C" });

      retrieveMock.mockResolvedValue([chunk1, chunk2, chunk3]);
      retrieveRelevantIssuesMock.mockResolvedValue([
        issueWithNameAndMeta,
        issueWithClientIdOnly,
        issueUnassigned,
      ]);

      const history: ChatHistoryTurn[] = [{ role: "USER", content: "Previous turn" }];
      const callOrder: string[] = [];

      const onMetadata = vi.fn(() => {
        callOrder.push("metadata");
      });
      const onToken = vi.fn((token: string) => {
        callOrder.push(`token:${token}`);
      });

      generateAnswerStreamMock.mockImplementation(
        async (_q, _ctx, _hist, tokenCb) => {
          tokenCb?.("Part 1");
          tokenCb?.("Part 2");
          return "Part 1Part 2";
        },
      );

      const result = await ragService.answerQuestionStream(
        "  Summarize issues  ",
        history,
        { onMetadata, onToken },
        3,
      );

      expect(retrieveRelevantIssuesMock).toHaveBeenCalledWith(
        "Summarize issues",
        ["doc-1", "doc-2"],
        5,
      );

      expect(callOrder).toEqual(["metadata", "token:Part 1", "token:Part 2"]);
      expect(onMetadata).toHaveBeenCalledWith({
        sources: [chunk1, chunk2, chunk3],
        relatedIssues: [issueWithNameAndMeta, issueWithClientIdOnly, issueUnassigned],
        searchQuery: "Summarize issues",
      });

      expect(generateAnswerStreamMock).toHaveBeenCalledTimes(1);
      const [forwardedQuestion, combinedContext, forwardedHistory, forwardedOnToken] =
        generateAnswerStreamMock.mock.calls[0];

      expect(forwardedQuestion).toBe("Summarize issues");
      expect(forwardedHistory).toEqual(history);
      expect(forwardedOnToken).toBe(onToken);

      expect(combinedContext).toContain("=== STRUCTURED CLIENT ISSUES (FROM DATABASE) ===");
      expect(combinedContext).toContain(
        "Client: AlphaCorp [Env: production] [Period: 2026-Q1] | Component: database",
      );
      expect(combinedContext).toContain("Workaround: Restart service");
      expect(combinedContext).toContain("Resolution: Increased pool size");

      expect(combinedContext).toContain("Client: client-2 | Component: webhooks");
      expect(combinedContext).toContain("Workaround: None reported");
      expect(combinedContext).toContain("Resolution: None reported");

      expect(combinedContext).toContain("Client: Unassigned Client | Component: cache");
      expect(combinedContext).toContain("=== VERBATIM DOCUMENT CHUNKS & LOG EVIDENCE ===");
      expect(combinedContext).toContain("Log line A\n\nLog line B\n\nLog line C");

      expect(result).toEqual({
        answer: "Part 1Part 2",
        sources: [chunk1, chunk2, chunk3],
        relatedIssues: [issueWithNameAndMeta, issueWithClientIdOnly, issueUnassigned],
        searchQuery: "Summarize issues",
      });
    });
  });

  describe("answerQuestion", () => {
    it("delegates to answerQuestionStream with undefined callbacks", async () => {
      const history: ChatHistoryTurn[] = [{ role: "USER", content: "Hi" }];
      const expectedResult = {
        answer: "Delegated answer",
        sources: [makeChunk()],
        relatedIssues: [makeIssue()],
        searchQuery: "What happened?",
      };

      const streamSpy = vi
        .spyOn(ragService, "answerQuestionStream")
        .mockResolvedValue(expectedResult);

      const result = await ragService.answerQuestion("What happened?", history, 6);

      expect(streamSpy).toHaveBeenCalledTimes(1);
      expect(streamSpy).toHaveBeenCalledWith("What happened?", history, undefined, 6);
      expect(result).toEqual(expectedResult);
    });
  });
});
