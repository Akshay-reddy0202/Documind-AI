import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue, IssueListResponse } from "../types/issue.types";

const API_URL = "http://localhost:3000/api";

const mockIssue: Issue = {
  id: "issue-123",
  documentId: "doc-456",
  issueCode: "ISS-001",
  title: "Database connection pool exhausted",
  severity: "P1",
  component: "Database",
  status: "OPEN",
  firstObservedAt: "2026-01-15T10:00:00.000Z",
  description: "Connection pool reached maximum capacity during peak load.",
  logSnippet: "ERROR: remaining connection slots are reserved",
  workaround: "Restart worker pods",
  resolution: null,
  createdAt: "2026-01-15T10:05:00.000Z",
  updatedAt: "2026-01-15T10:05:00.000Z",
  document: {
    id: "doc-456",
    fileName: "incident-report.pdf",
    clientId: "client-1",
    clientName: "Acme Corp",
    environment: "production",
    reportingPeriod: "2026-01",
  },
};

const mockIssueListResponse: IssueListResponse = {
  issues: [mockIssue],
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
  clients: [
    {
      clientId: "client-1",
      clientName: "Acme Corp",
    },
  ],
};

describe("issues.api", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  const loadApi = async () => import("./issues.api");

  beforeEach(() => {
    vi.stubEnv("VITE_API_URL", API_URL);
    vi.resetModules();
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("fetchIssues", () => {
    it("calls ${API_URL}/issues with no trailing query string by default and returns result.data", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: mockIssueListResponse }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      const { fetchIssues } = await loadApi();
      const result = await fetchIssues();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/issues`);
      expect(result).toEqual(mockIssueListResponse);
    });

    it("serializes clientId, severity, status, trimmed search, page, and limit into URLSearchParams", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: mockIssueListResponse }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      const { fetchIssues } = await loadApi();
      await fetchIssues({
        clientId: "client-1",
        severity: "P1",
        status: "OPEN",
        search: "  connection pool  ",
        page: 2,
        limit: 25,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const calledUrl = fetchMock.mock.calls[0][0];
      expect(typeof calledUrl).toBe("string");

      const parsed = new URL(calledUrl as string);
      expect(`${parsed.origin}${parsed.pathname}`).toBe(`${API_URL}/issues`);
      expect(parsed.searchParams.get("clientId")).toBe("client-1");
      expect(parsed.searchParams.get("severity")).toBe("P1");
      expect(parsed.searchParams.get("status")).toBe("OPEN");
      expect(parsed.searchParams.get("search")).toBe("connection pool");
      expect(parsed.searchParams.get("page")).toBe("2");
      expect(parsed.searchParams.get("limit")).toBe("25");
    });

    it("omits empty or whitespace-only search and falsy or undefined optional params", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: mockIssueListResponse }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      const { fetchIssues } = await loadApi();
      await fetchIssues({
        clientId: "",
        severity: undefined,
        status: "",
        search: "   ",
        page: 0,
        limit: 0,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/issues`);
    });

    it("throws the JSON error message when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Unauthorized access" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const { fetchIssues } = await loadApi();

      await expect(fetchIssues()).rejects.toThrow("Unauthorized access");
    });

    it('falls back to "Failed to fetch issues" when non-ok response has invalid JSON', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response("Internal Server Error", { status: 500 }),
      );

      const { fetchIssues } = await loadApi();

      await expect(fetchIssues()).rejects.toThrow("Failed to fetch issues");
    });

    it('falls back to "Failed to fetch issues" when non-ok response JSON has no message', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Bad Request" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const { fetchIssues } = await loadApi();

      await expect(fetchIssues()).rejects.toThrow("Failed to fetch issues");
    });
  });

  describe("fetchIssueById", () => {
    it("calls ${API_URL}/issues/${id} and returns result.data", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: mockIssue }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const { fetchIssueById } = await loadApi();
      const result = await fetchIssueById("issue-123");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/issues/issue-123`);
      expect(result).toEqual(mockIssue);
    });

    it("throws the JSON error message when response is not ok", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Issue not found" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const { fetchIssueById } = await loadApi();

      await expect(fetchIssueById("missing-id")).rejects.toThrow(
        "Issue not found",
      );
    });

    it('falls back to "Failed to fetch issue details" when non-ok response has invalid JSON', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response("Bad Gateway", { status: 502 }),
      );

      const { fetchIssueById } = await loadApi();

      await expect(fetchIssueById("issue-123")).rejects.toThrow(
        "Failed to fetch issue details",
      );
    });

    it('falls back to "Failed to fetch issue details" when non-ok response JSON has no message', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({}), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const { fetchIssueById } = await loadApi();

      await expect(fetchIssueById("issue-123")).rejects.toThrow(
        "Failed to fetch issue details",
      );
    });
  });
});
