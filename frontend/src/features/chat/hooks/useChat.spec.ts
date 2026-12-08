import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useChat } from "./useChat";
import {
  getConversationHistory,
  streamChatMessage,
} from "../api/chat.api";
import type {
  ChatIssueCitation,
  ChatSource,
  ConversationHistoryResponse,
} from "../types/chat.types";

vi.mock("../api/chat.api", () => ({
  streamChatMessage: vi.fn(),
  getConversationHistory: vi.fn(),
}));

const mockStreamChatMessage = vi.mocked(streamChatMessage);
const mockGetConversationHistory = vi.mocked(getConversationHistory);

describe("useChat", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("returns expected initial state", () => {
    const { result } = renderHook(() => useChat());

    expect(result.current.messages).toEqual([]);
    expect(result.current.conversationId).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sends a message, handles metadata, tokens, error callback, and resets loading", async () => {
    const sources: ChatSource[] = [
      {
        documentId: "doc-1",
        pageNumber: 2,
        chunkIndex: 0,
        matchSource: "hybrid",
      },
    ];
    const relatedIssues: ChatIssueCitation[] = [
      {
        id: "issue-1",
        issueCode: "ISS-101",
        title: "Timeout on upload",
        severity: "HIGH",
        status: "OPEN",
        clientName: "Acme Corp",
      },
    ];

    let resolveStream!: (value: {
      conversationId: string;
      answer: string;
    }) => void;

    mockStreamChatMessage.mockImplementationOnce(async (_req, callbacks) => {
      callbacks.onMetadata?.({
        conversationId: "conv-123",
        title: "Test chat",
        sources,
        relatedIssues,
      });
      callbacks.onToken("Hello");
      callbacks.onToken(" world");
      callbacks.onError?.("Stream warning");

      return await new Promise<{ conversationId: string; answer: string }>(
        (resolve) => {
          resolveStream = resolve;
        },
      );
    });

    const { result } = renderHook(() => useChat());

    let returnedPromise!: Promise<string | null>;
    act(() => {
      returnedPromise = result.current.sendMessage("Hi there");
    });

    expect(result.current.isLoading).toBe(true);
    expect(mockStreamChatMessage).toHaveBeenCalledTimes(1);
    expect(mockStreamChatMessage).toHaveBeenCalledWith(
      { question: "Hi there" },
      expect.objectContaining({
        onMetadata: expect.any(Function),
        onToken: expect.any(Function),
        onError: expect.any(Function),
      }),
    );

    expect(result.current.conversationId).toBe("conv-123");
    expect(result.current.error).toBe("Stream warning");
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[0]).toMatchObject({
      role: "user",
      content: "Hi there",
    });
    expect(result.current.messages[1]).toMatchObject({
      role: "assistant",
      content: "Hello world",
      sources,
      relatedIssues,
    });

    let returnedId: string | null = null;
    await act(async () => {
      resolveStream({ conversationId: "conv-final", answer: "Hello world" });
      returnedId = await returnedPromise;
    });

    expect(returnedId).toBe("conv-final");
    expect(result.current.conversationId).toBe("conv-final");
    expect(result.current.isLoading).toBe(false);
  });

  it("passes conversationId in subsequent sendMessage calls when already set", async () => {
    mockStreamChatMessage
      .mockResolvedValueOnce({ conversationId: "conv-1", answer: "First" })
      .mockResolvedValueOnce({ conversationId: "conv-1", answer: "Second" });

    const { result } = renderHook(() => useChat());

    await act(async () => {
      await result.current.sendMessage("First question");
    });

    expect(mockStreamChatMessage).toHaveBeenNthCalledWith(
      1,
      { question: "First question" },
      expect.any(Object),
    );

    await act(async () => {
      await result.current.sendMessage("Second question");
    });

    expect(mockStreamChatMessage).toHaveBeenNthCalledWith(
      2,
      { question: "Second question", conversationId: "conv-1" },
      expect.any(Object),
    );
  });

  it("handles sendMessage Error rejection and removes empty assistant placeholder", async () => {
    mockStreamChatMessage.mockRejectedValueOnce(new Error("Network failure"));

    const { result } = renderHook(() => useChat());

    let returnedId: string | null = "unexpected";
    await act(async () => {
      returnedId = await result.current.sendMessage("Will fail");
    });

    expect(returnedId).toBeNull();
    expect(result.current.error).toBe("Network failure");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({
      role: "user",
      content: "Will fail",
    });
  });

  it("handles non-Error rejection with fallback message and keeps partial assistant content", async () => {
    mockStreamChatMessage.mockImplementationOnce(async (_req, callbacks) => {
      callbacks.onToken("Partial answer");
      throw "unknown failure";
    });

    const { result } = renderHook(() => useChat());

    let returnedId: string | null = "unexpected";
    await act(async () => {
      returnedId = await result.current.sendMessage("Partial stream");
    });

    expect(returnedId).toBeNull();
    expect(result.current.error).toBe("Failed to send chat message");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[0]).toMatchObject({
      role: "user",
      content: "Partial stream",
    });
    expect(result.current.messages[1]).toMatchObject({
      role: "assistant",
      content: "Partial answer",
    });
  });

  it("loads conversation history and maps message roles", async () => {
    const historyResponse: ConversationHistoryResponse = {
      success: true,
      data: {
        conversation: {
          id: "conv-42",
          title: "Architecture",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:05:00.000Z",
        },
        messages: [
          {
            id: "msg-1",
            role: "USER",
            content: "How does it work?",
            createdAt: "2026-01-01T00:01:00.000Z",
          },
          {
            id: "msg-2",
            role: "ASSISTANT",
            content: "It uses RAG.",
            createdAt: "2026-01-01T00:02:00.000Z",
          },
        ],
      },
    };

    mockGetConversationHistory.mockResolvedValueOnce(historyResponse);

    const { result } = renderHook(() => useChat());

    await act(async () => {
      await result.current.loadConversation("conv-42");
    });

    expect(mockGetConversationHistory).toHaveBeenCalledWith("conv-42");
    expect(result.current.conversationId).toBe("conv-42");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.messages).toEqual([
      {
        id: "msg-1",
        role: "user",
        content: "How does it work?",
      },
      {
        id: "msg-2",
        role: "assistant",
        content: "It uses RAG.",
      },
    ]);
  });

  it("handles loadConversation Error and non-Error rejections", async () => {
    mockGetConversationHistory
      .mockRejectedValueOnce(new Error("History not found"))
      .mockRejectedValueOnce(500);

    const { result } = renderHook(() => useChat());

    await act(async () => {
      await result.current.loadConversation("conv-missing");
    });

    expect(result.current.error).toBe("History not found");
    expect(result.current.isLoading).toBe(false);

    await act(async () => {
      await result.current.loadConversation("conv-error");
    });

    expect(result.current.error).toBe("Failed to load conversation");
    expect(result.current.isLoading).toBe(false);
  });

  it("resets conversation state on startNewConversation", async () => {
    mockStreamChatMessage.mockRejectedValueOnce(new Error("Some error"));

    const { result } = renderHook(() => useChat());

    await act(async () => {
      await result.current.sendMessage("Hello");
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.error).toBe("Some error");

    mockStreamChatMessage.mockResolvedValueOnce({
      conversationId: "conv-99",
      answer: "Ok",
    });

    await act(async () => {
      await result.current.sendMessage("Set conv");
    });

    expect(result.current.conversationId).toBe("conv-99");

    act(() => {
      result.current.startNewConversation();
    });

    expect(result.current.conversationId).toBeNull();
    expect(result.current.messages).toEqual([]);
    expect(result.current.error).toBeNull();
  });
});
