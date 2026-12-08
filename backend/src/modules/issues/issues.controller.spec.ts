import type { Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IssueListItem, IssueListResponseData } from "./types/index.js";

const { mockListIssues, mockGetIssueById } = vi.hoisted(() => ({
  mockListIssues: vi.fn(),
  mockGetIssueById: vi.fn(),
}));

vi.mock("./issues.factory.js", () => ({
  issuesService: {
    listIssues: mockListIssues,
    getIssueById: mockGetIssueById,
  },
}));

import { getIssueById, getIssues } from "./issues.controller.js";

interface MockResponseContext {
  res: Response;
  statusMock: ReturnType<typeof vi.fn>;
  jsonMock: ReturnType<typeof vi.fn>;
}

const createMockResponse = (): MockResponseContext => {
  const jsonMock = vi.fn();
  const statusMock = vi.fn();

  const res = {
    status: statusMock,
    json: jsonMock,
  } as unknown as Response;

  statusMock.mockReturnValue(res);
  jsonMock.mockReturnValue(res);

  return { res, statusMock, jsonMock };
};

const createMockRequest = (overrides?: {
  query?: Record<string, unknown>;
  params?: Record<string, string>;
}): Request =>
  ({
    query: overrides?.query ?? {},
    params: overrides?.params ?? {},
  }) as unknown as Request;

const createSampleIssue = (): IssueListItem => ({
  id: "issue-1",
  documentId: "doc-1",
  issueCode: "ISS-001",
  title: "Database connection timeout",
  severity: "P1",
  component: "postgres",
  status: "OPEN",
  firstObservedAt: new Date("2026-01-01T00:00:00.000Z"),
  description: "Connections time out under peak load",
  logSnippet: "ERROR: timeout expired",
  workaround: "Increase pool size",
  resolution: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-02T00:00:00.000Z"),
  document: {
    id: "doc-1",
    fileName: "incident-report.pdf",
    clientId: "client-1",
    clientName: "Acme Corp",
    environment: "production",
    reportingPeriod: "2026-01",
  },
});

const createSampleListResponse = (): IssueListResponseData => ({
  issues: [createSampleIssue()],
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
});

describe("issues.controller", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe("getIssues", () => {
    it("uses default pagination and returns 200 with retrieved issues", async () => {
      const data = createSampleListResponse();
      mockListIssues.mockResolvedValue(data);

      const req = createMockRequest({ query: {} });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssues(req, res);

      expect(mockListIssues).toHaveBeenCalledTimes(1);
      expect(mockListIssues).toHaveBeenCalledWith({
        clientId: undefined,
        severity: undefined,
        status: undefined,
        search: undefined,
        page: 1,
        limit: 20,
      });
      expect(statusMock).toHaveBeenCalledWith(200);
      expect(jsonMock).toHaveBeenCalledWith({
        success: true,
        message: "Issues retrieved successfully",
        data,
      });
    });

    it("passes explicit trimmed filters and coerced pagination to listIssues", async () => {
      const data = createSampleListResponse();
      mockListIssues.mockResolvedValue(data);

      const req = createMockRequest({
        query: {
          clientId: "  client-1  ",
          severity: " P1 ",
          status: " OPEN ",
          search: " timeout ",
          page: "2",
          limit: "50",
        },
      });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssues(req, res);

      expect(mockListIssues).toHaveBeenCalledTimes(1);
      expect(mockListIssues).toHaveBeenCalledWith({
        clientId: "client-1",
        severity: "P1",
        status: "OPEN",
        search: "timeout",
        page: 2,
        limit: 50,
      });
      expect(statusMock).toHaveBeenCalledWith(200);
      expect(jsonMock).toHaveBeenCalledWith({
        success: true,
        message: "Issues retrieved successfully",
        data,
      });
    });

    it("returns 400 without calling listIssues when page is 0", async () => {
      const req = createMockRequest({ query: { page: "0" } });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssues(req, res);

      expect(mockListIssues).not.toHaveBeenCalled();
      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: expect.any(String),
      });
    });

    it("returns 400 without calling listIssues when limit exceeds 100", async () => {
      const req = createMockRequest({ query: { limit: "101" } });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssues(req, res);

      expect(mockListIssues).not.toHaveBeenCalled();
      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: expect.any(String),
      });
    });

    it("returns 500 with error.message when listIssues throws an Error", async () => {
      mockListIssues.mockRejectedValue(new Error("Database connection lost"));

      const req = createMockRequest({ query: {} });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssues(req, res);

      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Database connection lost",
      });
    });

    it("returns 500 with fallback message when listIssues throws a non-Error value", async () => {
      mockListIssues.mockRejectedValue("unexpected string error");

      const req = createMockRequest({ query: {} });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssues(req, res);

      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Failed to retrieve issues",
      });
    });
  });

  describe("getIssueById", () => {
    it("trims valid id and returns 200 with issue details when found", async () => {
      const issue = createSampleIssue();
      mockGetIssueById.mockResolvedValue(issue);

      const req = createMockRequest({ params: { id: "  issue-1  " } });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssueById(req, res);

      expect(mockGetIssueById).toHaveBeenCalledTimes(1);
      expect(mockGetIssueById).toHaveBeenCalledWith("issue-1");
      expect(statusMock).toHaveBeenCalledWith(200);
      expect(jsonMock).toHaveBeenCalledWith({
        success: true,
        message: "Issue details retrieved successfully",
        data: issue,
      });
    });

    it("returns 404 when issue is not found", async () => {
      mockGetIssueById.mockResolvedValue(null);

      const req = createMockRequest({ params: { id: "missing-id" } });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssueById(req, res);

      expect(mockGetIssueById).toHaveBeenCalledTimes(1);
      expect(mockGetIssueById).toHaveBeenCalledWith("missing-id");
      expect(statusMock).toHaveBeenCalledWith(404);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Issue not found",
      });
    });

    it("returns 400 without calling getIssueById when id is empty", async () => {
      const req = createMockRequest({ params: { id: "" } });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssueById(req, res);

      expect(mockGetIssueById).not.toHaveBeenCalled();
      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Issue ID is required",
      });
    });

    it("returns 400 without calling getIssueById when id is whitespace only", async () => {
      const req = createMockRequest({ params: { id: "   " } });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssueById(req, res);

      expect(mockGetIssueById).not.toHaveBeenCalled();
      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Issue ID is required",
      });
    });

    it("returns 500 with error.message when getIssueById throws an Error", async () => {
      mockGetIssueById.mockRejectedValue(new Error("Query failed"));

      const req = createMockRequest({ params: { id: "issue-1" } });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssueById(req, res);

      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Query failed",
      });
    });

    it("returns 500 with fallback message when getIssueById throws a non-Error value", async () => {
      mockGetIssueById.mockRejectedValue(42);

      const req = createMockRequest({ params: { id: "issue-1" } });
      const { res, statusMock, jsonMock } = createMockResponse();

      await getIssueById(req, res);

      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Failed to retrieve issue details",
      });
    });
  });
});
