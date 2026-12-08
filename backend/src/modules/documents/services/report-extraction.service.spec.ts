import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { documentUpdateMock, issueDeleteManyMock, issueCreateManyMock } =
  vi.hoisted(() => ({
    documentUpdateMock: vi.fn(),
    issueDeleteManyMock: vi.fn(),
    issueCreateManyMock: vi.fn(),
  }));

vi.mock("../../../config/prisma.js", () => ({
  prisma: {
    document: {
      update: documentUpdateMock,
    },
    issue: {
      deleteMany: issueDeleteManyMock,
      createMany: issueCreateManyMock,
    },
  },
}));

import {
  extractReportIssues,
  extractReportMetadata,
  processReportExtraction,
} from "./report-extraction.service.js";

describe("report-extraction.service", () => {
  beforeEach(() => {
    documentUpdateMock.mockReset().mockResolvedValue({});
    issueDeleteManyMock.mockReset().mockResolvedValue({ count: 0 });
    issueCreateManyMock.mockReset().mockResolvedValue({ count: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("extractReportMetadata", () => {
    it("extracts client-N slug when (Client N) is present along with period and environment", () => {
      const content = [
        "# Monthly Incident Report",
        "**Client Name:** AlphaCorp Enterprises (Client 1)",
        "**Reporting Period:** Q1 2026",
        "**Environment:** Production",
      ].join("\n");

      expect(extractReportMetadata(content)).toEqual({
        clientName: "AlphaCorp Enterprises (Client 1)",
        clientId: "client-1",
        reportingPeriod: "Q1 2026",
        environment: "Production",
      });
    });

    it("slugifies non-numbered client names", () => {
      const content = "**Client Name:** Alpha Corp!";

      expect(extractReportMetadata(content)).toEqual({
        clientName: "Alpha Corp!",
        clientId: "alpha-corp",
      });
    });

    it("returns an empty object when metadata fields are missing", () => {
      expect(extractReportMetadata("# Plain document\nNo metadata here.")).toEqual(
        {},
      );
    });
  });

  describe("extractReportIssues", () => {
    it("returns [] when no issue headers are present", () => {
      expect(extractReportIssues("# Report\nNo issue sections.")).toEqual([]);
    });

    it("parses a full issue block with valid date, logSnippet, description, workaround, and resolution", () => {
      const content = [
        "### [ISS-C1-101] Database connection pool exhausted",
        "- **Severity:** P1 - Critical",
        "- **Component:** Database",
        "- **Status:** RESOLVED",
        "- **First Observed:** 2026-03-10T14:30:00Z",
        "- **Description:** Connection pool reached max 100 connections during peak traffic.",
        "```text",
        "ERROR: remaining connection slots are reserved",
        "```",
        "- **Temporary Workaround:** Restarted read-replica pool.",
        "- **Resolution Summary:** Increased max_connections and added PgBouncer.",
      ].join("\n");

      const issues = extractReportIssues(content);

      expect(issues).toHaveLength(1);
      expect(issues[0]).toEqual({
        issueCode: "ISS-C1-101",
        title: "Database connection pool exhausted",
        severity: "P1 - Critical",
        component: "Database",
        status: "RESOLVED",
        firstObservedAt: new Date("2026-03-10T14:30:00Z"),
        description:
          "Connection pool reached max 100 connections during peak traffic.",
        logSnippet: "ERROR: remaining connection slots are reserved",
        workaround: "Restarted read-replica pool.",
        resolution: "Increased max_connections and added PgBouncer.",
      });
    });

    it("handles invalid First Observed date as null and supports Update / Workaround aliases", () => {
      const content = [
        "### ISS-C2-202: Cache eviction spike",
        "- **First Observed:** not-a-valid-date",
        "- **Update:** Eviction rate doubled after deploy.",
        "- **Workaround:** Increased Redis maxmemory.",
      ].join("\n");

      const issues = extractReportIssues(content);

      expect(issues).toEqual([
        {
          issueCode: "ISS-C2-202",
          title: "Cache eviction spike",
          severity: "Unspecified",
          component: "General",
          status: "OPEN",
          firstObservedAt: null,
          description: "Eviction rate doubled after deploy.",
          logSnippet: null,
          workaround: "Increased Redis maxmemory.",
          resolution: null,
        },
      ]);
    });

    it("uses defaults when optional fields are omitted", () => {
      const content = "### [ISS-001] Minimal issue header";

      const issues = extractReportIssues(content);

      expect(issues).toEqual([
        {
          issueCode: "ISS-001",
          title: "Minimal issue header",
          severity: "Unspecified",
          component: "General",
          status: "OPEN",
          firstObservedAt: null,
          description: "Minimal issue header",
          logSnippet: null,
          workaround: null,
          resolution: null,
        },
      ]);
    });

    it("parses multiple consecutive issues without bleeding fields across sections", () => {
      const content = [
        "### [ISS-1] First issue",
        "- **Severity:** High",
        "- **Resolution Summary:** Fixed via hotfix.",
        "### [ISS-2] Second issue",
        "- **Component:** Auth",
      ].join("\n");

      const issues = extractReportIssues(content);

      expect(issues).toHaveLength(2);
      expect(issues[0]).toMatchObject({
        issueCode: "ISS-1",
        title: "First issue",
        severity: "High",
        component: "General",
        description: "Fixed via hotfix.",
        resolution: "Fixed via hotfix.",
      });
      expect(issues[1]).toMatchObject({
        issueCode: "ISS-2",
        title: "Second issue",
        severity: "Unspecified",
        component: "Auth",
        description: "Second issue",
        resolution: null,
      });
    });
  });

  describe("processReportExtraction", () => {
    it("updates document metadata, deletes old issues, and creates extracted issues", async () => {
      const content = [
        "**Client Name:** Beta Systems (Client 2)",
        "**Environment:** Staging",
        "### [ISS-10] Timeout on /api/search",
        "- **Severity:** P2",
        "- **Component:** Search",
      ].join("\n");

      const result = await processReportExtraction("doc-1", content);

      expect(documentUpdateMock).toHaveBeenCalledTimes(1);
      expect(documentUpdateMock).toHaveBeenCalledWith({
        where: { id: "doc-1" },
        data: {
          clientId: "client-2",
          clientName: "Beta Systems (Client 2)",
          environment: "Staging",
          reportingPeriod: null,
        },
      });
      expect(issueDeleteManyMock).toHaveBeenCalledWith({
        where: { documentId: "doc-1" },
      });
      expect(issueCreateManyMock).toHaveBeenCalledTimes(1);
      expect(issueCreateManyMock).toHaveBeenCalledWith({
        data: [
          {
            documentId: "doc-1",
            issueCode: "ISS-10",
            title: "Timeout on /api/search",
            severity: "P2",
            component: "Search",
            firstObservedAt: null,
            status: "OPEN",
            description: "Timeout on /api/search",
            logSnippet: null,
            workaround: null,
            resolution: null,
          },
        ],
      });
      expect(
        issueDeleteManyMock.mock.invocationCallOrder[0],
      ).toBeLessThan(issueCreateManyMock.mock.invocationCallOrder[0]);
      expect(result).toEqual({
        metadata: {
          clientName: "Beta Systems (Client 2)",
          clientId: "client-2",
          environment: "Staging",
        },
        extractedIssuesCount: 1,
      });
    });

    it("skips document.update when metadata is empty and skips issue.createMany when 0 issues", async () => {
      const result = await processReportExtraction(
        "doc-2",
        "# Empty report\nNo metadata and no issues.",
      );

      expect(documentUpdateMock).not.toHaveBeenCalled();
      expect(issueDeleteManyMock).toHaveBeenCalledWith({
        where: { documentId: "doc-2" },
      });
      expect(issueCreateManyMock).not.toHaveBeenCalled();
      expect(result).toEqual({
        metadata: {},
        extractedIssuesCount: 0,
      });
    });
  });
});
