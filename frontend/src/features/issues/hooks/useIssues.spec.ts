import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchIssues } from "../api/issues.api";
import type { Issue, IssueListResponse } from "../types/issue.types";
import { useIssues } from "./useIssues";

vi.mock("../api/issues.api", () => ({
  fetchIssues: vi.fn(),
}));

const mockedFetchIssues = vi.mocked(fetchIssues);

const createMockIssue = (overrides: Partial<Issue> = {}): Issue => ({
  id: "issue-1",
  documentId: "doc-1",
  issueCode: "ISS-001",
  title: "Database connection timeout",
  severity: "P1",
  component: "Database",
  status: "Open",
  firstObservedAt: "2026-01-15T10:00:00Z",
  description: "Connection pool exhausted under load.",
  logSnippet: "ERROR: timeout waiting for connection",
  workaround: "Increase pool size",
  resolution: null,
  createdAt: "2026-01-15T10:05:00Z",
  updatedAt: "2026-01-15T10:05:00Z",
  document: {
    id: "doc-1",
    fileName: "incident-report.pdf",
    clientId: "client-1",
    clientName: "Acme Corp",
    environment: "Production",
    reportingPeriod: "2026-01",
  },
  ...overrides,
});

const createMockResponse = (
  overrides: Partial<IssueListResponse> = {},
): IssueListResponse => ({
  issues: [createMockIssue()],
  pagination: {
    page: 1,
    limit: 20,
    totalCount: 1,
    totalPages: 1,
  },
  stats: {
    total: 1,
    p1Count: 1,
    openCount: 1,
  },
  clients: [{ clientId: "client-1", clientName: "Acme Corp" }],
  ...overrides,
});

describe("useIssues", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockedFetchIssues.mockResolvedValue(createMockResponse());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("debounces initial fetch by 250ms and populates state", async () => {
    const response = createMockResponse({
      issues: [createMockIssue({ id: "issue-42", title: "Cache miss spike" })],
      pagination: { page: 1, limit: 20, totalCount: 25, totalPages: 2 },
      stats: { total: 25, p1Count: 3, openCount: 10 },
      clients: [
        { clientId: "client-1", clientName: "Acme Corp" },
        { clientId: "client-2", clientName: "Globex" },
      ],
    });
    mockedFetchIssues.mockResolvedValueOnce(response);

    const { result } = renderHook(() => useIssues());

    expect(result.current.isLoading).toBe(true);
    expect(mockedFetchIssues).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(249);
    });
    expect(mockedFetchIssues).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(mockedFetchIssues).toHaveBeenCalledTimes(1);
    expect(mockedFetchIssues).toHaveBeenCalledWith({
      clientId: "",
      severity: "",
      status: "",
      search: "",
      page: 1,
      limit: 20,
    });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.issues).toEqual(response.issues);
    expect(result.current.stats).toEqual(response.stats);
    expect(result.current.clients).toEqual(response.clients);
    expect(result.current.pagination).toEqual(response.pagination);
  });

  it("debounces rapid filter changes within 250ms and fetches only once with final filters", async () => {
    const { result } = renderHook(() => useIssues());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    mockedFetchIssues.mockClear();

    act(() => {
      result.current.updateFilter("clientId", "client-1");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    act(() => {
      result.current.updateFilter("severity", "P1");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    act(() => {
      result.current.updateFilter("search", "timeout");
    });
    expect(mockedFetchIssues).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(mockedFetchIssues).toHaveBeenCalledTimes(1);
    expect(mockedFetchIssues).toHaveBeenCalledWith({
      clientId: "client-1",
      severity: "P1",
      status: "",
      search: "timeout",
      page: 1,
      limit: 20,
    });
  });

  it("resets page to 1 when changing non-page filters and preserves page when updating page", async () => {
    const { result } = renderHook(() => useIssues());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    act(() => {
      result.current.updateFilter("page", 3);
    });
    expect(result.current.filters.page).toBe(3);

    act(() => {
      result.current.updateFilter("clientId", "client-2");
    });
    expect(result.current.filters.page).toBe(1);
    expect(result.current.filters.clientId).toBe("client-2");

    act(() => {
      result.current.updateFilter("page", 4);
    });
    expect(result.current.filters.page).toBe(4);

    act(() => {
      result.current.updateFilter("severity", "P2");
    });
    expect(result.current.filters.page).toBe(1);
    expect(result.current.filters.severity).toBe("P2");

    act(() => {
      result.current.updateFilter("page", 2);
    });
    expect(result.current.filters.page).toBe(2);

    act(() => {
      result.current.updateFilter("status", "Resolved");
    });
    expect(result.current.filters.page).toBe(1);
    expect(result.current.filters.status).toBe("Resolved");

    act(() => {
      result.current.updateFilter("page", 5);
    });
    expect(result.current.filters.page).toBe(5);

    act(() => {
      result.current.updateFilter("search", "memory");
    });
    expect(result.current.filters.page).toBe(1);
    expect(result.current.filters.search).toBe("memory");
  });

  it("restores all filters to initial defaults on resetFilters", async () => {
    const { result } = renderHook(() => useIssues());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    act(() => {
      result.current.updateFilter("clientId", "client-1");
      result.current.updateFilter("severity", "P1");
      result.current.updateFilter("status", "Open");
      result.current.updateFilter("search", "crash");
      result.current.updateFilter("page", 3);
    });

    act(() => {
      result.current.resetFilters();
    });

    expect(result.current.filters).toEqual({
      clientId: "",
      severity: "",
      status: "",
      search: "",
      page: 1,
      limit: 20,
    });
  });

  it("ignores out-of-range pages and updates page when within range in goToPage", async () => {
    mockedFetchIssues.mockResolvedValueOnce(
      createMockResponse({
        pagination: { page: 1, limit: 20, totalCount: 55, totalPages: 3 },
      }),
    );

    const { result } = renderHook(() => useIssues());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    act(() => {
      result.current.goToPage(0);
    });
    expect(result.current.filters.page).toBe(1);

    act(() => {
      result.current.goToPage(4);
    });
    expect(result.current.filters.page).toBe(1);

    act(() => {
      result.current.goToPage(2);
    });
    expect(result.current.filters.page).toBe(2);
  });

  it("updates selectedIssue via setSelectedIssue", async () => {
    const { result } = renderHook(() => useIssues());
    const issue = createMockIssue({ id: "issue-99" });

    expect(result.current.selectedIssue).toBeNull();

    act(() => {
      result.current.setSelectedIssue(issue);
    });
    expect(result.current.selectedIssue).toEqual(issue);

    act(() => {
      result.current.setSelectedIssue(null);
    });
    expect(result.current.selectedIssue).toBeNull();
  });

  it("triggers an immediate fetch with current filters on refetch", async () => {
    const { result } = renderHook(() => useIssues());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    mockedFetchIssues.mockClear();

    const refreshedResponse = createMockResponse({
      issues: [createMockIssue({ id: "issue-refetched" })],
    });
    mockedFetchIssues.mockResolvedValueOnce(refreshedResponse);

    await act(async () => {
      await result.current.refetch();
    });

    expect(mockedFetchIssues).toHaveBeenCalledTimes(1);
    expect(mockedFetchIssues).toHaveBeenCalledWith(result.current.filters);
    expect(result.current.issues).toEqual(refreshedResponse.issues);
    expect(result.current.isLoading).toBe(false);
  });

  it("sets error message from Error instance and falls back for non-Error rejections", async () => {
    mockedFetchIssues.mockRejectedValueOnce(new Error("Network failure"));

    const { result } = renderHook(() => useIssues());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(result.current.error).toBe("Network failure");
    expect(result.current.isLoading).toBe(false);

    mockedFetchIssues.mockRejectedValueOnce("unexpected failure");

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBe("Failed to load issues");
    expect(result.current.isLoading).toBe(false);
  });
});
