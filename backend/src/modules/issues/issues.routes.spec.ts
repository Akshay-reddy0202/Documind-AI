import http from "node:http";
import type { AddressInfo } from "node:net";
import express, { type Request, type Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

const { mockGetIssues, mockGetIssueById } = vi.hoisted(() => ({
  mockGetIssues: vi.fn((_req: Request, res: Response) => {
    res.status(200).json({ route: "getIssues" });
  }),
  mockGetIssueById: vi.fn((req: Request, res: Response) => {
    res.status(200).json({ route: "getIssueById", id: req.params.id });
  }),
}));

vi.mock("./issues.controller.js", () => ({
  getIssues: mockGetIssues,
  getIssueById: mockGetIssueById,
}));

import issuesRouter from "./issues.routes.js";

describe("issues.routes", () => {
  let server: http.Server | undefined;

  async function startTestServer(): Promise<string> {
    const app = express();
    app.use("/", issuesRouter);

    const createdServer = http.createServer(app);
    await new Promise<void>((resolve) => {
      createdServer.listen(0, "127.0.0.1", () => resolve());
    });

    server = createdServer;
    const address = createdServer.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  afterEach(async () => {
    if (server) {
      const serverToClose = server;
      server = undefined;
      await new Promise<void>((resolve, reject) => {
        serverToClose.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    }
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("dispatches GET / to getIssues", async () => {
    const baseUrl = await startTestServer();

    const response = await fetch(`${baseUrl}/`);
    const body = (await response.json()) as { route: string };

    expect(response.status).toBe(200);
    expect(body).toEqual({ route: "getIssues" });
    expect(mockGetIssues).toHaveBeenCalledTimes(1);
    expect(mockGetIssueById).not.toHaveBeenCalled();
  });

  it("dispatches GET /:id to getIssueById with req.params.id", async () => {
    const baseUrl = await startTestServer();

    const response = await fetch(`${baseUrl}/issue-123`);
    const body = (await response.json()) as { route: string; id: string };

    expect(response.status).toBe(200);
    expect(body).toEqual({ route: "getIssueById", id: "issue-123" });
    expect(mockGetIssueById).toHaveBeenCalledTimes(1);
    expect(mockGetIssues).not.toHaveBeenCalled();
    const firstCallReq = mockGetIssueById.mock.calls[0]?.[0];
    expect(firstCallReq?.params.id).toBe("issue-123");
  });

  it("returns 404 for unmatched method or path without calling handlers", async () => {
    const baseUrl = await startTestServer();

    const postResponse = await fetch(`${baseUrl}/`, { method: "POST" });
    const nestedGetResponse = await fetch(`${baseUrl}/nested/path`);

    expect(postResponse.status).toBe(404);
    expect(nestedGetResponse.status).toBe(404);
    expect(mockGetIssues).not.toHaveBeenCalled();
    expect(mockGetIssueById).not.toHaveBeenCalled();
  });
});
