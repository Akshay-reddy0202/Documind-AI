import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mocked } from "vitest";
import { IssuesService } from "./issues.service.js";
import type { IssueRepository } from "../repositories/issue.repository.js";
import type {
  ClientOption,
  IssueFilterQuery,
  IssueListItem,
  IssueStats,
} from "../types/index.js";

function createIssueFixture(overrides: Partial<IssueListItem> = {}): IssueListItem {
  const now = new Date("2026-01-15T10:00:00.000Z");
  return {
    id: "issue-1",
    documentId: "doc-1",
    issueCode: "ISS-001",
    title: "Database connection pool exhausted",
    severity: "P1 - Critical",
    component: "Auth Service",
    status: "OPEN",
    firstObservedAt: now,
    description: "Pool limit reached under peak load",
    logSnippet: "TimeoutError: pool exhausted",
    workaround: "Restart pod",
    resolution: null,
    createdAt: now,
    updatedAt: now,
    document: {
      id: "doc-1",
      fileName: "incident-report.pdf",
      clientId: "client-acme",
      clientName: "Acme Corp",
      environment: "production",
      reportingPeriod: "2026-01",
    },
    ...overrides,
  };
}

describe("IssuesService", () => {
  let mockRepository: Mocked<IssueRepository>;
  let service: IssuesService;

  const defaultStats: IssueStats = {
    total: 45,
    p1Count: 5,
    openCount: 12,
  };

  const defaultClients: ClientOption[] = [
    { clientId: "client-acme", clientName: "Acme Corp" },
    { clientId: "client-globex", clientName: "Globex" },
  ];

  beforeEach(() => {
    mockRepository = {
      findIssues: vi.fn(),
      findIssueById: vi.fn(),
      getStats: vi.fn(),
      getAvailableClients: vi.fn(),
    };
    service = new IssuesService(mockRepository);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe("listIssues", () => {
    it("uses default page 1 and limit 20, queries repository in parallel, and returns formatted response", async () => {
      const issues = [createIssueFixture()];
      mockRepository.findIssues.mockResolvedValue({ issues, totalCount: 1 });
      mockRepository.getStats.mockResolvedValue(defaultStats);
      mockRepository.getAvailableClients.mockResolvedValue(defaultClients);

      const result = await service.listIssues({});

      expect(mockRepository.findIssues).toHaveBeenCalledWith({
        page: 1,
        limit: 20,
      });
      expect(mockRepository.getStats).toHaveBeenCalledTimes(1);
      expect(mockRepository.getAvailableClients).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        issues,
        pagination: {
          page: 1,
          limit: 20,
          totalCount: 1,
          totalPages: 1,
        },
        stats: defaultStats,
        clients: defaultClients,
      });
    });

    it("passes explicit filters, page, and limit to findIssues", async () => {
      const filters: IssueFilterQuery = {
        clientId: "client-acme",
        severity: "P1",
        status: "open",
        search: "timeout",
        page: 2,
        limit: 10,
      };
      mockRepository.findIssues.mockResolvedValue({ issues: [], totalCount: 15 });
      mockRepository.getStats.mockResolvedValue(defaultStats);
      mockRepository.getAvailableClients.mockResolvedValue(defaultClients);

      const result = await service.listIssues(filters);

      expect(mockRepository.findIssues).toHaveBeenCalledWith({
        clientId: "client-acme",
        severity: "P1",
        status: "open",
        search: "timeout",
        page: 2,
        limit: 10,
      });
      expect(result.pagination).toEqual({
        page: 2,
        limit: 10,
        totalCount: 15,
        totalPages: 2,
      });
    });

    it("calculates totalPages as 1 when totalCount is 0", async () => {
      mockRepository.findIssues.mockResolvedValue({ issues: [], totalCount: 0 });
      mockRepository.getStats.mockResolvedValue({ total: 0, p1Count: 0, openCount: 0 });
      mockRepository.getAvailableClients.mockResolvedValue([]);

      const result = await service.listIssues({});

      expect(result.pagination).toEqual({
        page: 1,
        limit: 20,
        totalCount: 0,
        totalPages: 1,
      });
    });

    it("calculates totalPages as 3 when totalCount is 45 and limit is 20", async () => {
      mockRepository.findIssues.mockResolvedValue({
        issues: [createIssueFixture()],
        totalCount: 45,
      });
      mockRepository.getStats.mockResolvedValue(defaultStats);
      mockRepository.getAvailableClients.mockResolvedValue(defaultClients);

      const result = await service.listIssues({ limit: 20 });

      expect(result.pagination).toEqual({
        page: 1,
        limit: 20,
        totalCount: 45,
        totalPages: 3,
      });
    });

    it("propagates repository errors", async () => {
      const dbError = new Error("Database connection failed");
      mockRepository.findIssues.mockRejectedValue(dbError);
      mockRepository.getStats.mockResolvedValue(defaultStats);
      mockRepository.getAvailableClients.mockResolvedValue(defaultClients);

      await expect(service.listIssues({})).rejects.toThrow("Database connection failed");
    });
  });

  describe("getIssueById", () => {
    it("delegates to findIssueById and returns the issue when found", async () => {
      const issue = createIssueFixture({ id: "issue-42" });
      mockRepository.findIssueById.mockResolvedValue(issue);

      const result = await service.getIssueById("issue-42");

      expect(mockRepository.findIssueById).toHaveBeenCalledWith("issue-42");
      expect(result).toEqual(issue);
    });

    it("delegates to findIssueById and returns null when not found", async () => {
      mockRepository.findIssueById.mockResolvedValue(null);

      const result = await service.getIssueById("missing-id");

      expect(mockRepository.findIssueById).toHaveBeenCalledWith("missing-id");
      expect(result).toBeNull();
    });

    it("propagates errors from findIssueById", async () => {
      mockRepository.findIssueById.mockRejectedValue(new Error("Query failed"));

      await expect(service.getIssueById("issue-1")).rejects.toThrow("Query failed");
    });
  });
});
