import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { PrismaIssueRepository } from "./prisma-issue.repository.js";
import type { IssueListItem } from "../types/index.js";

type MockPrismaClient = {
  issue: {
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
  };
  document: {
    findMany: ReturnType<typeof vi.fn>;
  };
};

function createIssueFixture(overrides: Partial<IssueListItem> = {}): IssueListItem {
  const now = new Date("2026-01-15T10:00:00.000Z");
  return {
    id: "issue-1",
    documentId: "doc-1",
    issueCode: "ISS-001",
    title: "API latency spike",
    severity: "P1 - Critical",
    component: "Gateway",
    status: "OPEN",
    firstObservedAt: now,
    description: "P99 latency exceeded 5s",
    logSnippet: null,
    workaround: null,
    resolution: null,
    createdAt: now,
    updatedAt: now,
    document: {
      id: "doc-1",
      fileName: "weekly-report.pdf",
      clientId: "acme",
      clientName: "Acme Corp",
      environment: "prod",
      reportingPeriod: "2026-W03",
    },
    ...overrides,
  };
}

const EXPECTED_DOCUMENT_SELECT = {
  id: true,
  fileName: true,
  clientId: true,
  clientName: true,
  environment: true,
  reportingPeriod: true,
};

describe("PrismaIssueRepository", () => {
  let mockPrisma: MockPrismaClient;
  let repository: PrismaIssueRepository;

  beforeEach(() => {
    mockPrisma = {
      issue: {
        findMany: vi.fn(),
        count: vi.fn(),
        findUnique: vi.fn(),
      },
      document: {
        findMany: vi.fn(),
      },
    };
    repository = new PrismaIssueRepository(mockPrisma as unknown as PrismaClient);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe("findIssues", () => {
    it("uses empty where, default pagination (skip 0, take 20), and createdAt desc ordering for empty filters", async () => {
      const issues = [createIssueFixture()];
      mockPrisma.issue.findMany.mockResolvedValue(issues);
      mockPrisma.issue.count.mockResolvedValue(1);

      const result = await repository.findIssues({});

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith({
        where: {},
        skip: 0,
        take: 20,
        orderBy: { createdAt: "desc" },
        include: {
          document: {
            select: EXPECTED_DOCUMENT_SELECT,
          },
        },
      });
      expect(mockPrisma.issue.count).toHaveBeenCalledWith({ where: {} });
      expect(result).toEqual({ issues, totalCount: 1 });
    });

    it("ignores whitespace-only filter strings", async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({
        clientId: "   ",
        severity: " ",
        status: "\t",
        search: "  ",
      });

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {},
        }),
      );
    });

    it("applies trimmed clientId filter matching document clientId equals or clientName contains case-insensitively", async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({ clientId: "  acme  " });

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              {
                document: {
                  OR: [
                    { clientId: { equals: "acme", mode: "insensitive" } },
                    { clientName: { contains: "acme", mode: "insensitive" } },
                  ],
                },
              },
            ],
          },
        }),
      );
    });

    it("applies trimmed severity filter with case-insensitive contains", async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({ severity: " P1 " });

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              {
                severity: {
                  contains: "P1",
                  mode: "insensitive",
                },
              },
            ],
          },
        }),
      );
    });

    it('maps status "resolved" to OR of RESOLVED and FIXED', async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({ status: " resolved " });

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              {
                OR: [
                  { status: { contains: "RESOLVED", mode: "insensitive" } },
                  { status: { contains: "FIXED", mode: "insensitive" } },
                ],
              },
            ],
          },
        }),
      );
    });

    it('maps status "open" to OR of OPEN and INVESTIGATING', async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({ status: "open" });

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              {
                OR: [
                  { status: { contains: "OPEN", mode: "insensitive" } },
                  { status: { contains: "INVESTIGATING", mode: "insensitive" } },
                ],
              },
            ],
          },
        }),
      );
    });

    it('maps status "in_progress" to OR of IN_PROGRESS and PROGRESS', async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({ status: "in_progress" });

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              {
                OR: [
                  { status: { contains: "IN_PROGRESS", mode: "insensitive" } },
                  { status: { contains: "PROGRESS", mode: "insensitive" } },
                ],
              },
            ],
          },
        }),
      );
    });

    it('maps custom status "BLOCKED" to case-insensitive contains', async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({ status: " BLOCKED " });

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              {
                status: {
                  contains: "BLOCKED",
                  mode: "insensitive",
                },
              },
            ],
          },
        }),
      );
    });

    it("applies 7-branch OR condition for search filter", async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({ search: "  latency  " });

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              {
                OR: [
                  { issueCode: { contains: "latency", mode: "insensitive" } },
                  { title: { contains: "latency", mode: "insensitive" } },
                  { component: { contains: "latency", mode: "insensitive" } },
                  { description: { contains: "latency", mode: "insensitive" } },
                  { severity: { contains: "latency", mode: "insensitive" } },
                  { status: { contains: "latency", mode: "insensitive" } },
                  {
                    document: {
                      OR: [
                        { clientName: { contains: "latency", mode: "insensitive" } },
                        { clientId: { contains: "latency", mode: "insensitive" } },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        }),
      );
    });

    it("combines all filters with AND and computes skip/take for custom page and limit", async () => {
      mockPrisma.issue.findMany.mockResolvedValue([]);
      mockPrisma.issue.count.mockResolvedValue(0);

      await repository.findIssues({
        clientId: "acme",
        severity: "P1",
        status: "open",
        search: "timeout",
        page: 3,
        limit: 10,
      });

      const expectedWhere = {
        AND: [
          {
            document: {
              OR: [
                { clientId: { equals: "acme", mode: "insensitive" } },
                { clientName: { contains: "acme", mode: "insensitive" } },
              ],
            },
          },
          {
            severity: { contains: "P1", mode: "insensitive" },
          },
          {
            OR: [
              { status: { contains: "OPEN", mode: "insensitive" } },
              { status: { contains: "INVESTIGATING", mode: "insensitive" } },
            ],
          },
          {
            OR: [
              { issueCode: { contains: "timeout", mode: "insensitive" } },
              { title: { contains: "timeout", mode: "insensitive" } },
              { component: { contains: "timeout", mode: "insensitive" } },
              { description: { contains: "timeout", mode: "insensitive" } },
              { severity: { contains: "timeout", mode: "insensitive" } },
              { status: { contains: "timeout", mode: "insensitive" } },
              {
                document: {
                  OR: [
                    { clientName: { contains: "timeout", mode: "insensitive" } },
                    { clientId: { contains: "timeout", mode: "insensitive" } },
                  ],
                },
              },
            ],
          },
        ],
      };

      expect(mockPrisma.issue.findMany).toHaveBeenCalledWith({
        where: expectedWhere,
        skip: 20,
        take: 10,
        orderBy: { createdAt: "desc" },
        include: {
          document: {
            select: EXPECTED_DOCUMENT_SELECT,
          },
        },
      });
      expect(mockPrisma.issue.count).toHaveBeenCalledWith({ where: expectedWhere });
    });
  });

  describe("findIssueById", () => {
    it("calls findUnique with id and document select and returns the issue", async () => {
      const issue = createIssueFixture({ id: "issue-99" });
      mockPrisma.issue.findUnique.mockResolvedValue(issue);

      const result = await repository.findIssueById("issue-99");

      expect(mockPrisma.issue.findUnique).toHaveBeenCalledWith({
        where: { id: "issue-99" },
        include: {
          document: {
            select: EXPECTED_DOCUMENT_SELECT,
          },
        },
      });
      expect(result).toEqual(issue);
    });

    it("returns null when issue is not found", async () => {
      mockPrisma.issue.findUnique.mockResolvedValue(null);

      const result = await repository.findIssueById("non-existent");

      expect(result).toBeNull();
    });
  });

  describe("getStats", () => {
    it("runs 3 parallel issue.count queries and returns total, p1Count, and openCount", async () => {
      mockPrisma.issue.count
        .mockResolvedValueOnce(42)
        .mockResolvedValueOnce(7)
        .mockResolvedValueOnce(15);

      const result = await repository.getStats();

      expect(mockPrisma.issue.count).toHaveBeenCalledTimes(3);
      expect(mockPrisma.issue.count).toHaveBeenNthCalledWith(1);
      expect(mockPrisma.issue.count).toHaveBeenNthCalledWith(2, {
        where: {
          severity: { contains: "P1", mode: "insensitive" },
        },
      });
      expect(mockPrisma.issue.count).toHaveBeenNthCalledWith(3, {
        where: {
          OR: [
            { status: { contains: "OPEN", mode: "insensitive" } },
            { status: { contains: "INVESTIGATING", mode: "insensitive" } },
          ],
        },
      });
      expect(result).toEqual({
        total: 42,
        p1Count: 7,
        openCount: 15,
      });
    });
  });

  describe("getAvailableClients", () => {
    it("queries distinct non-null clientIds, filters out null clientId, and falls back clientName to clientId", async () => {
      mockPrisma.document.findMany.mockResolvedValue([
        { clientId: "acme", clientName: "Acme Corp" },
        { clientId: null, clientName: "Ignored" },
        { clientId: "globex", clientName: null },
      ]);

      const result = await repository.getAvailableClients();

      expect(mockPrisma.document.findMany).toHaveBeenCalledWith({
        where: {
          clientId: { not: null },
        },
        select: {
          clientId: true,
          clientName: true,
        },
        distinct: ["clientId"],
      });
      expect(result).toEqual([
        { clientId: "acme", clientName: "Acme Corp" },
        { clientId: "globex", clientName: "globex" },
      ]);
    });
  });
});
