import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ChatRequest,
  ConversationHistoryResponse,
  ConversationListResponse,
  DeleteConversationResponse,
} from "../types/chat.types";

type ChatApiModule = typeof import("./chat.api");

const API_URL = "http://localhost:3000/api";

function createSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe("chat.api", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let chatApi: ChatApiModule;

  beforeEach(async () => {
    vi.stubEnv("VITE_API_URL", API_URL);
    vi.resetModules();

    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    chatApi = await import("./chat.api");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("streamChatMessage", () => {
    const baseRequest: ChatRequest = {
      question: "What is DocuMind?",
      conversationId: "conv-initial",
    };

    it("throws the server error message when response is not ok and JSON contains message", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        json: vi.fn().mockResolvedValueOnce({ message: "Rate limit exceeded" }),
      });

      await expect(
        chatApi.streamChatMessage(baseRequest, { onToken: vi.fn() }),
      ).rejects.toThrow("Rate limit exceeded");

      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/chat/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(baseRequest),
      });
    });

    it("throws fallback error message when response is not ok and JSON parsing fails", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        json: vi.fn().mockRejectedValueOnce(new SyntaxError("Invalid JSON")),
      });

      await expect(
        chatApi.streamChatMessage(baseRequest, { onToken: vi.fn() }),
      ).rejects.toThrow("Failed to stream chat message");
    });

    it("throws when response.body is missing", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        body: null,
      });

      await expect(
        chatApi.streamChatMessage(baseRequest, { onToken: vi.fn() }),
      ).rejects.toThrow("Streaming not supported by browser");
    });

    it("parses metadata, token, and done events across chunked SSE boundaries and ignores empty/non-data blocks", async () => {
      const metadataPayload = {
        conversationId: "conv-123",
        title: "DocuMind Overview",
        sources: [
          {
            documentId: "doc-1",
            pageNumber: 2,
            chunkIndex: 0,
            matchSource: "hybrid" as const,
          },
        ],
        relatedIssues: [
          {
            id: "issue-1",
            issueCode: "ISS-101",
            title: "Sample Issue",
            severity: "HIGH",
            status: "OPEN",
            clientName: null,
          },
        ],
      };

      const chunks = [
        // Empty block + comment/event-only block without data:
        "\n\n",
        "event: ping\n\n",
        // Split metadata event across two chunks
        `event: metadata\ndata: ${JSON.stringify(metadataPayload).slice(0, 20)}`,
        `${JSON.stringify(metadataPayload).slice(20)}\n\n`,
        // Multiple tokens, one split across chunk boundary
        'event: token\ndata: {"token":"Hello"}\n\nevent: token\ndata: {"tok',
        'en":" world"}\n\n',
        // Done event overriding/confirming final values
        'event: done\ndata: {"conversationId":"conv-final","answer":"Hello world!"}\n\n',
      ];

      fetchMock.mockResolvedValueOnce({
        ok: true,
        body: createSseStream(chunks),
      });

      const callOrder: string[] = [];
      const onMetadata = vi.fn((meta) => {
        callOrder.push(`metadata:${meta.conversationId}`);
      });
      const onToken = vi.fn((token: string) => {
        callOrder.push(`token:${token}`);
      });

      const result = await chatApi.streamChatMessage(baseRequest, {
        onMetadata,
        onToken,
      });

      expect(onMetadata).toHaveBeenCalledTimes(1);
      expect(onMetadata).toHaveBeenCalledWith(metadataPayload);
      expect(onToken).toHaveBeenCalledTimes(2);
      expect(callOrder).toEqual([
        "metadata:conv-123",
        "token:Hello",
        "token: world",
      ]);
      expect(result).toEqual({
        conversationId: "conv-final",
        answer: "Hello world!",
      });
    });

    it("accumulates tokens and preserves request conversationId when done omits them", async () => {
      const chunks = [
        'event: token\ndata: {"token":"Part 1 "}\n\n',
        'event: token\ndata: {"token":"Part 2"}\n\n',
        "event: done\ndata: {}\n\n",
      ];

      fetchMock.mockResolvedValueOnce({
        ok: true,
        body: createSseStream(chunks),
      });

      const onToken = vi.fn();
      const result = await chatApi.streamChatMessage(
        { question: "Hi", conversationId: "conv-keep" },
        { onToken },
      );

      expect(onToken).toHaveBeenNthCalledWith(1, "Part 1 ");
      expect(onToken).toHaveBeenNthCalledWith(2, "Part 2");
      expect(result).toEqual({
        conversationId: "conv-keep",
        answer: "Part 1 Part 2",
      });
    });

    it("invokes onError and logs console.warn when SSE error event includes a message", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const onError = vi.fn();

      fetchMock.mockResolvedValueOnce({
        ok: true,
        body: createSseStream([
          'event: error\ndata: {"message":"Model timeout"}\n\n',
        ]),
      });

      await chatApi.streamChatMessage(baseRequest, {
        onToken: vi.fn(),
        onError,
      });

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith("Model timeout");
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "SSE chunk parse warning:",
        expect.objectContaining({ message: "Model timeout" }),
      );
    });

    it("invokes onError with fallback 'Streaming error' when SSE error event has no message", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const onError = vi.fn();

      fetchMock.mockResolvedValueOnce({
        ok: true,
        body: createSseStream(["event: error\ndata: {}\n\n"]),
      });

      await chatApi.streamChatMessage(baseRequest, {
        onToken: vi.fn(),
        onError,
      });

      expect(onError).toHaveBeenCalledWith("Streaming error");
      expect(warnSpy).toHaveBeenCalledWith(
        "SSE chunk parse warning:",
        expect.objectContaining({ message: "Streaming error" }),
      );
    });

    it("logs console.warn on malformed JSON in data without crashing", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const onToken = vi.fn();

      fetchMock.mockResolvedValueOnce({
        ok: true,
        body: createSseStream([
          "event: token\ndata: {malformed-json\n\n",
          'event: token\ndata: {"token":"recovered"}\n\n',
        ]),
      });

      const result = await chatApi.streamChatMessage(baseRequest, { onToken });

      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "SSE chunk parse warning:",
        expect.any(SyntaxError),
      );
      expect(onToken).toHaveBeenCalledWith("recovered");
      expect(result.answer).toBe("recovered");
    });

    it("does not log console.warn when JSON.parse throws 'Unexpected end of JSON input'", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
        throw new SyntaxError("Unexpected end of JSON input");
      });

      fetchMock.mockResolvedValueOnce({
        ok: true,
        body: createSseStream([
          'event: token\ndata: {"token":"ignored"}\n\n',
          'event: token\ndata: {"token":"ok"}\n\n',
        ]),
      });

      const onToken = vi.fn();
      const result = await chatApi.streamChatMessage(baseRequest, { onToken });

      expect(warnSpy).not.toHaveBeenCalled();
      expect(onToken).toHaveBeenCalledTimes(1);
      expect(onToken).toHaveBeenCalledWith("ok");
      expect(result.answer).toBe("ok");
    });
  });

  describe("getConversations", () => {
    it("fetches conversations from GET /chat and returns JSON", async () => {
      const payload: ConversationListResponse = {
        success: true,
        data: {
          conversations: [
            {
              id: "conv-1",
              title: "First Chat",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        },
      };

      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValueOnce(payload),
      });

      const result = await chatApi.getConversations();

      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/chat`);
      expect(result).toEqual(payload);
    });

    it("throws when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
      });

      await expect(chatApi.getConversations()).rejects.toThrow(
        "Failed to fetch conversations",
      );
    });
  });

  describe("getConversationHistory", () => {
    it("encodes conversationId and returns conversation history JSON", async () => {
      const rawId = "conv/with spaces?and#chars";
      const encodedId = encodeURIComponent(rawId);
      const payload: ConversationHistoryResponse = {
        success: true,
        data: {
          conversation: {
            id: rawId,
            title: "History",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          messages: [
            {
              id: "msg-1",
              role: "USER",
              content: "Hello",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        },
      };

      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValueOnce(payload),
      });

      const result = await chatApi.getConversationHistory(rawId);

      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/chat/${encodedId}`);
      expect(result).toEqual(payload);
    });

    it("throws when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
      });

      await expect(chatApi.getConversationHistory("conv-1")).rejects.toThrow(
        "Failed to fetch conversation history",
      );
    });
  });

  describe("deleteConversation", () => {
    it("encodes conversationId, sends DELETE request, and returns JSON", async () => {
      const rawId = "conv/special id";
      const encodedId = encodeURIComponent(rawId);
      const payload: DeleteConversationResponse = {
        success: true,
        message: "Conversation deleted",
      };

      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValueOnce(payload),
      });

      const result = await chatApi.deleteConversation(rawId);

      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/chat/${encodedId}`, {
        method: "DELETE",
      });
      expect(result).toEqual(payload);
    });

    it("throws when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
      });

      await expect(chatApi.deleteConversation("conv-1")).rejects.toThrow(
        "Failed to delete conversation",
      );
    });
  });
});
