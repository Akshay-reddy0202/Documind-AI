import { afterEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockIssueRepositoryInstance,
  mockIssuesServiceInstance,
  MockPrismaIssueRepository,
  MockIssuesService,
} = vi.hoisted(() => {
  const prismaToken = { __mockPrisma: true };
  const repoInstance = { __mockIssueRepository: true };
  const serviceInstance = { __mockIssuesService: true };

  return {
    mockPrisma: prismaToken,
    mockIssueRepositoryInstance: repoInstance,
    mockIssuesServiceInstance: serviceInstance,
    MockPrismaIssueRepository: vi.fn(function () {
      return repoInstance;
    }),
    MockIssuesService: vi.fn(function () {
      return serviceInstance;
    }),
  };
});

vi.mock("../../config/prisma.js", () => ({
  prisma: mockPrisma,
}));

vi.mock("./repositories/prisma-issue.repository.js", () => ({
  PrismaIssueRepository: MockPrismaIssueRepository,
}));

vi.mock("./services/issues.service.js", () => ({
  IssuesService: MockIssuesService,
}));

describe("issues.factory", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("constructs PrismaIssueRepository with prisma and exports it as issueRepository", async () => {
    vi.resetModules();
    const { issueRepository } = await import("./issues.factory.js");

    expect(MockPrismaIssueRepository).toHaveBeenCalledTimes(1);
    expect(MockPrismaIssueRepository).toHaveBeenCalledWith(mockPrisma);
    expect(issueRepository).toBe(mockIssueRepositoryInstance);
  });

  it("constructs IssuesService with issueRepository and exports it as issuesService", async () => {
    vi.resetModules();
    const { issueRepository, issuesService } = await import("./issues.factory.js");

    expect(MockIssuesService).toHaveBeenCalledTimes(1);
    expect(MockIssuesService).toHaveBeenCalledWith(issueRepository);
    expect(issuesService).toBe(mockIssuesServiceInstance);
  });
});
