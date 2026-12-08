import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useConversations } from "./useConversations";
import { deleteConversation, getConversations } from "../api/chat.api";
import type { Conversation } from "../types/chat.types";

vi.mock("../api/chat.api", () => ({
  getConversations: vi.fn(),
  deleteConversation: vi.fn(),
}));

const mockGetConversations = vi.mocked(getConversations);
const mockDeleteConversation = vi.mocked(deleteConversation);

const sampleConversations: Conversation[] = [
  {
    id: "conv-1",
    title: "First chat",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "conv-2",
    title: "Second chat",
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  },
];

describe("useConversations", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("fetches conversations automatically on mount and updates loading state", async () => {
    let resolveFetch!: (value: {
      success: boolean;
      data: { conversations: Conversation[] };
    }) => void;

    mockGetConversations.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { result, rerender } = renderHook(() => useConversations());

    expect(mockGetConversations).toHaveBeenCalledTimes(1);
    expect(result.current.isLoading).toBe(true);

    rerender();
    expect(mockGetConversations).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFetch({
        success: true,
        data: { conversations: sampleConversations },
      });
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.conversations).toEqual(sampleConversations);
    expect(result.current.error).toBeNull();
  });

  it("handles fetch Error rejection on mount", async () => {
    mockGetConversations.mockRejectedValueOnce(
      new Error("Unable to load list"),
    );

    const { result } = renderHook(() => useConversations());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.error).toBe("Unable to load list");
    expect(result.current.conversations).toEqual([]);
  });

  it("handles non-Error fetch rejection with fallback message", async () => {
    mockGetConversations.mockRejectedValueOnce("unexpected error");

    const { result } = renderHook(() => useConversations());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.error).toBe("Failed to fetch conversations");
    expect(result.current.conversations).toEqual([]);
  });

  it("refreshes conversations when fetchConversations is called manually", async () => {
    mockGetConversations
      .mockResolvedValueOnce({
        success: true,
        data: { conversations: [sampleConversations[0]] },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { conversations: sampleConversations },
      });

    const { result } = renderHook(() => useConversations());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.conversations).toEqual([sampleConversations[0]]);

    await act(async () => {
      await result.current.fetchConversations();
    });

    expect(mockGetConversations).toHaveBeenCalledTimes(2);
    expect(result.current.conversations).toEqual(sampleConversations);
    expect(result.current.error).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it("removes a conversation on successful deleteConversation", async () => {
    mockGetConversations.mockResolvedValueOnce({
      success: true,
      data: { conversations: sampleConversations },
    });
    mockDeleteConversation.mockResolvedValueOnce({
      success: true,
      message: "Deleted",
    });

    const { result } = renderHook(() => useConversations());

    await waitFor(() => {
      expect(result.current.conversations).toEqual(sampleConversations);
    });

    await act(async () => {
      await result.current.removeConversation("conv-1");
    });

    expect(mockDeleteConversation).toHaveBeenCalledWith("conv-1");
    expect(result.current.conversations).toEqual([sampleConversations[1]]);
    expect(result.current.error).toBeNull();
  });

  it("handles removeConversation Error and non-Error rejections without removing item", async () => {
    mockGetConversations.mockResolvedValueOnce({
      success: true,
      data: { conversations: sampleConversations },
    });
    mockDeleteConversation
      .mockRejectedValueOnce(new Error("Delete forbidden"))
      .mockRejectedValueOnce(403);

    const { result } = renderHook(() => useConversations());

    await waitFor(() => {
      expect(result.current.conversations).toEqual(sampleConversations);
    });

    await act(async () => {
      await result.current.removeConversation("conv-1");
    });

    expect(result.current.error).toBe("Delete forbidden");
    expect(result.current.conversations).toEqual(sampleConversations);

    await act(async () => {
      await result.current.removeConversation("conv-2");
    });

    expect(result.current.error).toBe("Failed to delete conversation");
    expect(result.current.conversations).toEqual(sampleConversations);
  });
});
