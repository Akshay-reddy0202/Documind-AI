import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { ZodError } from "zod";
import type { ChatRequest } from "./chat.types.js";

const { mockRagService, mockRepo } = vi.hoisted(() => ({
  mockRagService: {
    answerQuestion: vi.fn(),
    answerQuestionStream: vi.fn(),
  },
  mockRepo: {
    createConversation: vi.fn(),
    saveMessage: vi.fn(),
    getConversationMessages: vi.fn(),
    getRecentConversationTurns: vi.fn(),
    getConversationById: vi.fn(),
    getAllConversations: vi.fn(),
    updateConversationTitle: vi.fn(),
    deleteConversation: vi.fn(),
  },
}));

vi.mock("../rag/rag.factory.js", () => ({
  ragService: mockRagService,
}));

vi.mock("./repositories/conversation.repository.js", () => ({
  ConversationRepository: class MockConversationRepository {
    createConversation = mockRepo.createConversation;
    saveMessage = mockRepo.saveMessage;
    getConversationMessages = mockRepo.getConversationMessages;
    getRecentConversationTurns = mockRepo.getRecentConversationTurns;
    getConversationById = mockRepo.getConversationById;
    getAllConversations = mockRepo.getAllConversations;
    updateConversationTitle = mockRepo.updateConversationTitle;
    deleteConversation = mockRepo.deleteConversation;
  },
}));

import {
  chat,
  chatStream,
  deleteConversation,
  getAllConversations,
  getConversationHistory,
} from "./chat.controller.js";

interface MockResponseSpies {
  res: Response;
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
  setHeader: ReturnType<typeof vi.fn>;
  flushHeaders: ReturnType<typeof vi.fn>;
  write: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
}

const createMockResponse = (): MockResponseSpies => {
  const json = vi.fn();
  const status = vi.fn();
  const setHeader = vi.fn();
  const flushHeaders = vi.fn();
  const write = vi.fn().mockReturnValue(true);
  const end = vi.fn();

  const resObj = {
    status,
    json,
    setHeader,
    flushHeaders,
    write,
    end,
  };

  status.mockReturnValue(resObj);
  json.mockReturnValue(resObj);
  setHeader.mockReturnValue(resObj);

  return {
    res: resObj as unknown as Response,
    status,
    json,
    setHeader,
    flushHeaders,
    write,
    end,
  };
};

interface MockRequestOptions<P, B> {
  body?: B;
  params?: P;
}

const createMockRequest = <P = Record<string, string>, B = ChatRequest>(
  options: MockRequestOptions<P, B> = {},
) => {
  let closeListener: (() => void) | undefined;

  const on = vi.fn((event: string, listener: () => void) => {
    if (event === "close") {
      closeListener = listener;
    }
  });

  const reqObj = {
    body: options.body ?? ({} as B),
    params: options.params ?? ({} as P),
    on,
  };

  return {
    req: reqObj as unknown as Request<P, Record<string, never>, B>,
    on,
    triggerClose: () => {
      closeListener?.();
    },
  };
};

describe("chat.controller", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe("chat", () => {
    it("throws ZodError when question is empty or invalid", async () => {
      const { req } = createMockRequest({ body: { question: "   " } });
      const { res } = createMockResponse();

      await expect(chat(req, res)).rejects.toThrow(ZodError);
      expect(mockRepo.createConversation).not.toHaveBeenCalled();
      expect(mockRepo.getConversationById).not.toHaveBeenCalled();
      expect(mockRagService.answerQuestion).not.toHaveBeenCalled();
    });

    it("creates a new conversation with exact title when <= 60 chars and returns mapped response", async () => {
      const question = "  What are the critical findings?  ";
      const trimmedTitle = "What are the critical findings?";
      const createdConv = { id: "conv-1", title: "New Chat" };
      const updatedConv = { id: "conv-1", title: trimmedTitle };

      mockRepo.createConversation.mockResolvedValue(createdConv);
      mockRepo.updateConversationTitle.mockResolvedValue(updatedConv);
      mockRepo.saveMessage.mockResolvedValue({});
      mockRagService.answerQuestion.mockResolvedValue({
        answer: "There are two critical findings.",
        sources: [
          {
            documentId: "doc-1",
            pageNumber: 3,
            chunkIndex: 1,
            matchSource: "hybrid",
            extraField: "ignored",
          },
        ],
        relatedIssues: [
          {
            id: "issue-1",
            issueCode: "ISS-001",
            title: "SQL Injection",
            severity: "CRITICAL",
            status: "OPEN",
            document: { clientName: "Acme Corp" },
          },
        ],
      });

      const { req } = createMockRequest({ body: { question } });
      const { res, status, json } = createMockResponse();

      await chat(req, res);

      expect(mockRepo.createConversation).toHaveBeenCalledTimes(1);
      expect(mockRepo.updateConversationTitle).toHaveBeenCalledWith(
        "conv-1",
        trimmedTitle,
      );
      expect(mockRepo.saveMessage).toHaveBeenNthCalledWith(
        1,
        "conv-1",
        "USER",
        trimmedTitle,
      );
      expect(mockRagService.answerQuestion).toHaveBeenCalledWith(
        trimmedTitle,
        [],
      );
      expect(mockRepo.saveMessage).toHaveBeenNthCalledWith(
        2,
        "conv-1",
        "ASSISTANT",
        "There are two critical findings.",
      );
      expect(status).toHaveBeenCalledWith(200);
      expect(json).toHaveBeenCalledWith({
        success: true,
        data: {
          conversationId: "conv-1",
          title: trimmedTitle,
          answer: "There are two critical findings.",
          sources: [
            {
              documentId: "doc-1",
              pageNumber: 3,
              chunkIndex: 1,
              matchSource: "hybrid",
            },
          ],
          relatedIssues: [
            {
              id: "issue-1",
              issueCode: "ISS-001",
              title: "SQL Injection",
              severity: "CRITICAL",
              status: "OPEN",
              clientName: "Acme Corp",
            },
          ],
        },
      });
    });

    it("truncates title to 59 chars with trimEnd and ellipsis when trimmed question > 60 chars", async () => {
      const question = `${"a".repeat(58)} ${"b".repeat(5)}`;
      const expectedTitle = `${"a".repeat(58)}…`;

      mockRepo.createConversation.mockResolvedValue({
        id: "conv-2",
        title: "New Chat",
      });
      mockRepo.updateConversationTitle.mockResolvedValue({
        id: "conv-2",
        title: expectedTitle,
      });
      mockRepo.saveMessage.mockResolvedValue({});
      mockRagService.answerQuestion.mockResolvedValue({
        answer: "Answer",
        sources: [],
      });

      const { req } = createMockRequest({ body: { question } });
      const { res, status } = createMockResponse();

      await chat(req, res);

      expect(mockRepo.updateConversationTitle).toHaveBeenCalledWith(
        "conv-2",
        expectedTitle,
      );
      expect(status).toHaveBeenCalledWith(200);
    });

    it("fetches existing conversation and recent history before saving user message", async () => {
      const existingConv = { id: "conv-existing", title: "Existing Chat" };
      const recentHistory = [
        { role: "USER" as const, content: "Previous question" },
        { role: "ASSISTANT" as const, content: "Previous answer" },
      ];

      mockRepo.getConversationById.mockResolvedValue(existingConv);
      mockRepo.getRecentConversationTurns.mockResolvedValue(recentHistory);
      mockRepo.saveMessage.mockResolvedValue({});
      mockRagService.answerQuestion.mockResolvedValue({
        answer: "Follow-up answer",
        sources: [],
        relatedIssues: [],
      });

      const { req } = createMockRequest({
        body: { question: "Follow-up?", conversationId: "conv-existing" },
      });
      const { res, status, json } = createMockResponse();

      await chat(req, res);

      expect(mockRepo.getConversationById).toHaveBeenCalledWith(
        "conv-existing",
      );
      expect(mockRepo.getRecentConversationTurns).toHaveBeenCalledWith(
        "conv-existing",
        2,
      );

      const historyCallOrder =
        mockRepo.getRecentConversationTurns.mock.invocationCallOrder[0];
      const saveUserCallOrder = mockRepo.saveMessage.mock.invocationCallOrder[0];
      expect(historyCallOrder).toBeLessThan(saveUserCallOrder);

      expect(mockRagService.answerQuestion).toHaveBeenCalledWith(
        "Follow-up?",
        recentHistory,
      );
      expect(status).toHaveBeenCalledWith(200);
      expect(json).toHaveBeenCalledWith({
        success: true,
        data: {
          conversationId: "conv-existing",
          title: "Existing Chat",
          answer: "Follow-up answer",
          sources: [],
          relatedIssues: [],
        },
      });
    });

    it("returns 404 when conversationId is not found without saving messages or calling ragService", async () => {
      mockRepo.getConversationById.mockResolvedValue(null);

      const { req } = createMockRequest({
        body: { question: "Hello?", conversationId: "missing-id" },
      });
      const { res, status, json } = createMockResponse();

      await chat(req, res);

      expect(status).toHaveBeenCalledWith(404);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "Conversation not found",
      });
      expect(mockRepo.getRecentConversationTurns).not.toHaveBeenCalled();
      expect(mockRepo.saveMessage).not.toHaveBeenCalled();
      expect(mockRagService.answerQuestion).not.toHaveBeenCalled();
    });
  });

  describe("chatStream", () => {
    it("throws ZodError when question is empty or invalid", async () => {
      const { req } = createMockRequest({ body: { question: "" } });
      const { res, setHeader, flushHeaders } = createMockResponse();

      await expect(chatStream(req, res)).rejects.toThrow(ZodError);
      expect(setHeader).not.toHaveBeenCalled();
      expect(flushHeaders).not.toHaveBeenCalled();
      expect(mockRagService.answerQuestionStream).not.toHaveBeenCalled();
    });

    it("returns 404 before writing SSE headers when conversationId is not found", async () => {
      mockRepo.getConversationById.mockResolvedValue(null);

      const { req } = createMockRequest({
        body: { question: "Stream?", conversationId: "missing-id" },
      });
      const { res, status, json, setHeader, flushHeaders } =
        createMockResponse();

      await chatStream(req, res);

      expect(status).toHaveBeenCalledWith(404);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "Conversation not found",
      });
      expect(setHeader).not.toHaveBeenCalled();
      expect(flushHeaders).not.toHaveBeenCalled();
      expect(mockRepo.saveMessage).not.toHaveBeenCalled();
      expect(mockRagService.answerQuestionStream).not.toHaveBeenCalled();
    });

    it("sets SSE headers, streams metadata/token/done events, saves assistant message, and ends response for new conversation", async () => {
      const question = "Explain the audit report";
      mockRepo.createConversation.mockResolvedValue({
        id: "conv-stream-1",
        title: "New Chat",
      });
      mockRepo.updateConversationTitle.mockResolvedValue({
        id: "conv-stream-1",
        title: question,
      });
      mockRepo.saveMessage.mockResolvedValue({});

      mockRagService.answerQuestionStream.mockImplementation(
        async (
          _q: string,
          _history: { role: "USER" | "ASSISTANT"; content: string }[],
          callbacks: {
            onMetadata: (meta: {
              sources: {
                documentId: string;
                pageNumber: number;
                chunkIndex: number;
                matchSource?: string;
              }[];
              relatedIssues: {
                id: string;
                issueCode: string;
                title: string;
                severity: string;
                status: string;
                document: { clientName: string | null };
              }[];
            }) => void;
            onToken: (token: string) => void;
          },
        ) => {
          callbacks.onMetadata({
            sources: [
              {
                documentId: "doc-9",
                pageNumber: 2,
                chunkIndex: 0,
                matchSource: "vector",
              },
            ],
            relatedIssues: [
              {
                id: "iss-9",
                issueCode: "ISS-009",
                title: "Weak TLS",
                severity: "HIGH",
                status: "OPEN",
                document: { clientName: "Beta LLC" },
              },
            ],
          });
          callbacks.onToken("Hello ");
          callbacks.onToken("world");
          return { answer: "Hello world" };
        },
      );

      const { req } = createMockRequest({ body: { question } });
      const { res, setHeader, flushHeaders, write, end } = createMockResponse();

      await chatStream(req, res);

      expect(mockRepo.createConversation).toHaveBeenCalledTimes(1);
      expect(mockRepo.updateConversationTitle).toHaveBeenCalledWith(
        "conv-stream-1",
        question,
      );
      expect(mockRepo.saveMessage).toHaveBeenNthCalledWith(
        1,
        "conv-stream-1",
        "USER",
        question,
      );
      expect(setHeader).toHaveBeenCalledWith(
        "Content-Type",
        "text/event-stream",
      );
      expect(setHeader).toHaveBeenCalledWith(
        "Cache-Control",
        "no-cache, no-transform",
      );
      expect(setHeader).toHaveBeenCalledWith("Connection", "keep-alive");
      expect(flushHeaders).toHaveBeenCalledTimes(1);

      expect(mockRagService.answerQuestionStream).toHaveBeenCalledWith(
        question,
        [],
        expect.objectContaining({
          onMetadata: expect.any(Function),
          onToken: expect.any(Function),
        }),
      );

      expect(write).toHaveBeenNthCalledWith(
        1,
        `event: metadata\ndata: ${JSON.stringify({
          conversationId: "conv-stream-1",
          title: question,
          sources: [
            {
              documentId: "doc-9",
              pageNumber: 2,
              chunkIndex: 0,
              matchSource: "vector",
            },
          ],
          relatedIssues: [
            {
              id: "iss-9",
              issueCode: "ISS-009",
              title: "Weak TLS",
              severity: "HIGH",
              status: "OPEN",
              clientName: "Beta LLC",
            },
          ],
        })}\n\n`,
      );
      expect(write).toHaveBeenNthCalledWith(
        2,
        `event: token\ndata: ${JSON.stringify({ token: "Hello " })}\n\n`,
      );
      expect(write).toHaveBeenNthCalledWith(
        3,
        `event: token\ndata: ${JSON.stringify({ token: "world" })}\n\n`,
      );
      expect(write).toHaveBeenNthCalledWith(
        4,
        `event: done\ndata: ${JSON.stringify({
          conversationId: "conv-stream-1",
          answer: "Hello world",
        })}\n\n`,
      );

      expect(mockRepo.saveMessage).toHaveBeenNthCalledWith(
        2,
        "conv-stream-1",
        "ASSISTANT",
        "Hello world",
      );
      expect(end).toHaveBeenCalledTimes(1);
    });

    it("uses existing conversation recent history in chatStream", async () => {
      const existingConv = { id: "conv-stream-2", title: "Existing Stream" };
      const recentHistory = [{ role: "USER" as const, content: "Earlier" }];

      mockRepo.getConversationById.mockResolvedValue(existingConv);
      mockRepo.getRecentConversationTurns.mockResolvedValue(recentHistory);
      mockRepo.saveMessage.mockResolvedValue({});
      mockRagService.answerQuestionStream.mockResolvedValue({
        answer: "Streamed reply",
      });

      const { req } = createMockRequest({
        body: { question: "Next?", conversationId: "conv-stream-2" },
      });
      const { res, end } = createMockResponse();

      await chatStream(req, res);

      expect(mockRepo.getConversationById).toHaveBeenCalledWith(
        "conv-stream-2",
      );
      expect(mockRepo.getRecentConversationTurns).toHaveBeenCalledWith(
        "conv-stream-2",
        2,
      );
      expect(mockRagService.answerQuestionStream).toHaveBeenCalledWith(
        "Next?",
        recentHistory,
        expect.any(Object),
      );
      expect(end).toHaveBeenCalledTimes(1);
    });

    it("stops writing metadata, token, and done events and skips res.end on client abort while still persisting assistant message", async () => {
      mockRepo.createConversation.mockResolvedValue({
        id: "conv-abort",
        title: "New Chat",
      });
      mockRepo.updateConversationTitle.mockResolvedValue({
        id: "conv-abort",
        title: "Abort test",
      });
      mockRepo.saveMessage.mockResolvedValue({});

      const { req, triggerClose } = createMockRequest({
        body: { question: "Abort test" },
      });
      const { res, write, end } = createMockResponse();

      mockRagService.answerQuestionStream.mockImplementation(
        async (
          _q: string,
          _h: { role: "USER" | "ASSISTANT"; content: string }[],
          callbacks: {
            onMetadata: (meta: {
              sources: never[];
              relatedIssues: never[];
            }) => void;
            onToken: (token: string) => void;
          },
        ) => {
          triggerClose();
          callbacks.onMetadata({ sources: [], relatedIssues: [] });
          callbacks.onToken("Should not be written");
          return { answer: "Persisted despite abort" };
        },
      );

      await chatStream(req, res);

      expect(write).not.toHaveBeenCalled();
      expect(end).not.toHaveBeenCalled();
      expect(mockRepo.saveMessage).toHaveBeenNthCalledWith(
        2,
        "conv-abort",
        "ASSISTANT",
        "Persisted despite abort",
      );
    });

    it("does not write error event or call res.end when stream errors after client abort", async () => {
      mockRepo.createConversation.mockResolvedValue({
        id: "conv-abort-err",
        title: "New Chat",
      });
      mockRepo.updateConversationTitle.mockResolvedValue({
        id: "conv-abort-err",
        title: "Abort error test",
      });
      mockRepo.saveMessage.mockResolvedValue({});

      const { req, triggerClose } = createMockRequest({
        body: { question: "Abort error test" },
      });
      const { res, write, end } = createMockResponse();

      mockRagService.answerQuestionStream.mockImplementation(async () => {
        triggerClose();
        throw new Error("Stream failed after abort");
      });

      await chatStream(req, res);

      expect(write).not.toHaveBeenCalled();
      expect(end).not.toHaveBeenCalled();
    });

    it("writes error event with error.message and ends response when stream rejects with Error", async () => {
      mockRepo.createConversation.mockResolvedValue({
        id: "conv-err-1",
        title: "New Chat",
      });
      mockRepo.updateConversationTitle.mockResolvedValue({
        id: "conv-err-1",
        title: "Error test",
      });
      mockRepo.saveMessage.mockResolvedValue({});
      mockRagService.answerQuestionStream.mockRejectedValue(
        new Error("LLM rate limit exceeded"),
      );

      const { req } = createMockRequest({ body: { question: "Error test" } });
      const { res, write, end } = createMockResponse();

      await chatStream(req, res);

      expect(write).toHaveBeenCalledTimes(1);
      expect(write).toHaveBeenCalledWith(
        `event: error\ndata: ${JSON.stringify({ message: "LLM rate limit exceeded" })}\n\n`,
      );
      expect(end).toHaveBeenCalledTimes(1);
      expect(mockRepo.saveMessage).toHaveBeenCalledTimes(1);
    });

    it("writes fallback error event message and ends response when stream rejects with non-Error", async () => {
      mockRepo.createConversation.mockResolvedValue({
        id: "conv-err-2",
        title: "New Chat",
      });
      mockRepo.updateConversationTitle.mockResolvedValue({
        id: "conv-err-2",
        title: "Non-error test",
      });
      mockRepo.saveMessage.mockResolvedValue({});
      mockRagService.answerQuestionStream.mockRejectedValue("unexpected failure");

      const { req } = createMockRequest({
        body: { question: "Non-error test" },
      });
      const { res, write, end } = createMockResponse();

      await chatStream(req, res);

      expect(write).toHaveBeenCalledTimes(1);
      expect(write).toHaveBeenCalledWith(
        `event: error\ndata: ${JSON.stringify({ message: "Failed to generate answer" })}\n\n`,
      );
      expect(end).toHaveBeenCalledTimes(1);
    });
  });

  describe("getConversationHistory", () => {
    it("returns 200 with conversation and messages when found", async () => {
      const conversation = { id: "conv-1", title: "Audit Chat" };
      const messages = [
        { id: "msg-1", role: "USER", content: "Hi" },
        { id: "msg-2", role: "ASSISTANT", content: "Hello" },
      ];

      mockRepo.getConversationById.mockResolvedValue(conversation);
      mockRepo.getConversationMessages.mockResolvedValue(messages);

      const { req } = createMockRequest<{ conversationId: string }>({
        params: { conversationId: "conv-1" },
      });
      const { res, status, json } = createMockResponse();

      await getConversationHistory(req, res);

      expect(mockRepo.getConversationById).toHaveBeenCalledWith("conv-1");
      expect(mockRepo.getConversationMessages).toHaveBeenCalledWith("conv-1");
      expect(status).toHaveBeenCalledWith(200);
      expect(json).toHaveBeenCalledWith({
        success: true,
        data: { conversation, messages },
      });
    });

    it("returns 404 without calling getConversationMessages when conversation is not found", async () => {
      mockRepo.getConversationById.mockResolvedValue(null);

      const { req } = createMockRequest<{ conversationId: string }>({
        params: { conversationId: "missing" },
      });
      const { res, status, json } = createMockResponse();

      await getConversationHistory(req, res);

      expect(status).toHaveBeenCalledWith(404);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "conversation not found",
      });
      expect(mockRepo.getConversationMessages).not.toHaveBeenCalled();
    });
  });

  describe("getAllConversations", () => {
    it("returns 200 with all conversations", async () => {
      const conversations = [
        { id: "conv-1", title: "First" },
        { id: "conv-2", title: "Second" },
      ];
      mockRepo.getAllConversations.mockResolvedValue(conversations);

      const { req } = createMockRequest();
      const { res, status, json } = createMockResponse();

      await getAllConversations(req, res);

      expect(mockRepo.getAllConversations).toHaveBeenCalledTimes(1);
      expect(status).toHaveBeenCalledWith(200);
      expect(json).toHaveBeenCalledWith({
        success: true,
        data: { conversations },
      });
    });
  });

  describe("deleteConversation", () => {
    it("deletes conversation and returns 200 success message", async () => {
      mockRepo.deleteConversation.mockResolvedValue(undefined);

      const { req } = createMockRequest<{ conversationId: string }>({
        params: { conversationId: "conv-del" },
      });
      const { res, status, json } = createMockResponse();

      await deleteConversation(req, res);

      expect(mockRepo.deleteConversation).toHaveBeenCalledWith("conv-del");
      expect(status).toHaveBeenCalledWith(200);
      expect(json).toHaveBeenCalledWith({
        success: true,
        message: "Conversation deleted successfully",
      });
    });

    it("propagates repository errors", async () => {
      mockRepo.deleteConversation.mockRejectedValue(
        new Error("Record to delete does not exist"),
      );

      const { req } = createMockRequest<{ conversationId: string }>({
        params: { conversationId: "conv-missing" },
      });
      const { res } = createMockResponse();

      await expect(deleteConversation(req, res)).rejects.toThrow(
        "Record to delete does not exist",
      );
    });
  });
});
