import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IssueRetrievalService } from "./issue-retrieval.service.js";
import type { IssueRepository } from "../../issues/repositories/issue.repository.js";
import type {
  ClientOption,
  IssueFilterQuery,
  IssueListItem,
} from "../../issues/types/index.js";

function makeIssue(
  overrides: Partial<IssueListItem> = {},
  docOverrides: Partial<IssueListItem["document"]> = {},
): IssueListItem {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: "issue-1",
    documentId: "doc-1",
    issueCode: "ISS-C1-101",
    title: "Database connection timeout",
    severity: "P1",
    component: "database",
    status: "OPEN",
    firstObservedAt: now,
    description: "Pool exhausted during peak traffic.",
    logSnippet: null,
    workaround: null,
    resolution: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
    document: {
      id: overrides.documentId ?? docOverrides.id ?? "doc-1",
      fileName: "report.pdf",
      clientId: "client-alpha",
      clientName: "AlphaCorp",
      environment: "production",
      reportingPeriod: "2026-Q1",
      ...docOverrides,
    },
  };
}

describe("IssueRetrievalService", () => {
  let findIssuesMock: ReturnType<typeof vi.fn<IssueRepository["findIssues"]>>;
  let findIssueByIdMock: ReturnType<typeof vi.fn<IssueRepository["findIssueById"]>>;
  let getStatsMock: ReturnType<typeof vi.fn<IssueRepository["getStats"]>>;
  let getAvailableClientsMock: ReturnType<
    typeof vi.fn<IssueRepository["getAvailableClients"]>
  >;
  let issueRepository: IssueRepository;
  let service: IssueRetrievalService;

  beforeEach(() => {
    findIssuesMock = vi
      .fn<IssueRepository["findIssues"]>()
      .mockResolvedValue({ issues: [], totalCount: 0 });
    findIssueByIdMock = vi
      .fn<IssueRepository["findIssueById"]>()
      .mockResolvedValue(null);
    getStatsMock = vi.fn<IssueRepository["getStats"]>().mockResolvedValue({
      total: 0,
      p1Count: 0,
      openCount: 0,
    });
    getAvailableClientsMock = vi
      .fn<IssueRepository["getAvailableClients"]>()
      .mockResolvedValue([]);

    issueRepository = {
      findIssues: findIssuesMock,
      findIssueById: findIssueByIdMock,
      getStats: getStatsMock,
      getAvailableClients: getAvailableClientsMock,
    };

    service = new IssueRetrievalService(issueRepository);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("returns [] without calling repository for empty or whitespace-only questions", async () => {
    expect(await service.retrieveRelevantIssues("")).toEqual([]);
    expect(await service.retrieveRelevantIssues("   \n\t  ")).toEqual([]);

    expect(findIssuesMock).not.toHaveBeenCalled();
    expect(getAvailableClientsMock).not.toHaveBeenCalled();
  });

  it("extracts explicit issue codes (ISS-C1-101, ABC-XYZ-42) and scores them +100", async () => {
    const issueCode1 = makeIssue({ id: "i-code-1", issueCode: "ISS-C1-101" });
    const issueCode2 = makeIssue({ id: "i-code-2", issueCode: "ABC-XYZ-42" });
    const issueTechOnly = makeIssue({ id: "i-tech", issueCode: "ISS-999" });

    findIssuesMock.mockImplementation(async (filters: IssueFilterQuery) => {
      if (filters.search === "ISS-C1-101") {
        return { issues: [issueCode1], totalCount: 1 };
      }
      if (filters.search === "ABC-XYZ-42") {
        return { issues: [issueCode2], totalCount: 1 };
      }
      if (filters.search === "timeout") {
        return { issues: [issueTechOnly], totalCount: 1 };
      }
      return { issues: [], totalCount: 0 };
    });

    const results = await service.retrieveRelevantIssues(
      "Check ISS-C1-101 and ABC-XYZ-42 timeout",
    );

    expect(findIssuesMock).toHaveBeenCalledWith({ search: "ISS-C1-101", limit: 5 });
    expect(findIssuesMock).toHaveBeenCalledWith({ search: "ABC-XYZ-42", limit: 5 });
    expect(results.map((r) => r.id)).toEqual(["i-code-1", "i-code-2", "i-tech"]);
  });

  it("detects client mentions (>= 4 chars on clientName/clientId) and boosts technical matches by +30 on top of +10", async () => {
    const clients: ClientOption[] = [
      { clientId: "org-beta", clientName: "Acme Solutions" },
      { clientId: "c2", clientName: "Co" },
    ];
    getAvailableClientsMock.mockResolvedValue(clients);

    const acmeIssue = makeIssue(
      { id: "i-acme", documentId: "doc-acme" },
      { id: "doc-acme", clientId: "org-beta", clientName: "Acme Solutions" },
    );
    const shortClientIssue = makeIssue(
      { id: "i-short", documentId: "doc-short" },
      { id: "doc-short", clientId: "c2", clientName: "Co" },
    );
    const coOccurringOtherIssue = makeIssue(
      { id: "i-doc-boost", documentId: "doc-other" },
      { id: "doc-other", clientId: "other-client", clientName: "Other" },
    );

    findIssuesMock.mockImplementation(async (filters: IssueFilterQuery) => {
      if (filters.search === "database") {
        // acmeIssue: +10 (term) + 30 (client match via "beta" >= 4 chars) = 40
        // shortClientIssue: +10 (term), no client boost because "c2" and "Co" are < 4 chars = 10
        // coOccurringOtherIssue: +10 (term) + 15 (co-occurrence) = 25
        return {
          issues: [shortClientIssue, coOccurringOtherIssue, acmeIssue],
          totalCount: 3,
        };
      }
      if (filters.limit === 10) {
        return { issues: [coOccurringOtherIssue], totalCount: 1 };
      }
      return { issues: [], totalCount: 0 };
    });

    const resultsByClientIdPart = await service.retrieveRelevantIssues(
      "Show database issues for beta and c2",
      ["doc-other"],
    );
    expect(resultsByClientIdPart.map((r) => r.id)).toEqual([
      "i-acme",
      "i-doc-boost",
      "i-short",
    ]);

    const resultsByClientNamePart = await service.retrieveRelevantIssues(
      "Show database issues for Acme",
      ["doc-other"],
    );
    expect(resultsByClientNamePart.map((r) => r.id)).toEqual([
      "i-acme",
      "i-doc-boost",
      "i-short",
    ]);
  });

  it("strips stopwords and < 3 char tokens and caps technical token searches at 4 tokens", async () => {
    await service.retrieveRelevantIssues(
      "What is the ab database pool timeout webhook latency retry issue?",
    );

    const searchCalls = findIssuesMock.mock.calls.map(([filters]) => filters.search);
    expect(searchCalls).toEqual(["database", "pool", "timeout", "webhook"]);
    expect(searchCalls).not.toContain("ab");
    expect(searchCalls).not.toContain("what");
    expect(searchCalls).not.toContain("issue");
    expect(searchCalls).not.toContain("latency");
    expect(searchCalls).not.toContain("retry");
  });

  it("applies +15 co-occurrence boost only for the first 3 contextDocumentIds matching item.documentId", async () => {
    const doc1Issue = makeIssue({ id: "i-doc1", documentId: "doc-1" });
    const doc4Issue = makeIssue({ id: "i-doc4", documentId: "doc-4" });

    findIssuesMock.mockImplementation(async (filters: IssueFilterQuery) => {
      if (filters.limit === 10) {
        return { issues: [doc1Issue, doc4Issue], totalCount: 2 };
      }
      return { issues: [], totalCount: 0 };
    });

    const results = await service.retrieveRelevantIssues(
      "the",
      ["doc-1", "doc-2", "doc-3", "doc-4"],
    );

    const docLimitCalls = findIssuesMock.mock.calls.filter(
      ([filters]) => filters.limit === 10,
    );
    expect(docLimitCalls).toHaveLength(3);
    expect(results.map((r) => r.id)).toEqual(["i-doc1"]);
  });

  it("aggregates scores across multiple signals, sorts descending, and caps at limit (default 5)", async () => {
    getAvailableClientsMock.mockResolvedValue([
      { clientId: "client-alpha", clientName: "AlphaCorp" },
    ]);

    const sevenIssues = Array.from({ length: 7 }, (_, idx) =>
      makeIssue(
        {
          id: `i-${idx + 1}`,
          documentId: idx === 5 ? "doc-hit" : `doc-${idx + 1}`,
          issueCode: `ISS-${idx + 1}`,
        },
        {
          id: idx === 5 ? "doc-hit" : `doc-${idx + 1}`,
          clientId: idx === 4 ? "client-alpha" : `client-${idx + 1}`,
          clientName: idx === 4 ? "AlphaCorp" : `Client${idx + 1}`,
        },
      ),
    );

    findIssuesMock.mockImplementation(async (filters: IssueFilterQuery) => {
      if (filters.search === "ISS-7") {
        // i-7: +100 (code) = 100 (plus +10 if matched as term)
        return { issues: [sevenIssues[6]], totalCount: 1 };
      }
      if (filters.search === "database") {
        // i-1..i-4: +10, i-5: +40 (client), i-6: +10
        return { issues: sevenIssues.slice(0, 6), totalCount: 6 };
      }
      if (filters.search === "pool") {
        // i-5: +40 (total 80), i-6: +10 (total 20)
        return { issues: [sevenIssues[4], sevenIssues[5]], totalCount: 2 };
      }
      if (filters.limit === 10) {
        // i-6: +15 (co-occurrence, total 35)
        return { issues: sevenIssues, totalCount: 7 };
      }
      return { issues: [], totalCount: 0 };
    });

    const defaultLimitResults = await service.retrieveRelevantIssues(
      "AlphaCorp ISS-7 database pool",
      ["doc-hit"],
    );

    expect(defaultLimitResults).toHaveLength(5);
    // Expected top 3: i-7 (100), i-5 (80), i-6 (35), then two from i-1..i-4 (10 each)
    expect(defaultLimitResults.slice(0, 3).map((r) => r.id)).toEqual([
      "i-7",
      "i-5",
      "i-6",
    ]);

    const customLimitResults = await service.retrieveRelevantIssues(
      "AlphaCorp ISS-7 database pool",
      ["doc-hit"],
      2,
    );
    expect(customLimitResults.map((r) => r.id)).toEqual(["i-7", "i-5"]);
  });
});
