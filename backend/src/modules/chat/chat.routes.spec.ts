import http from "node:http";
import type { AddressInfo } from "node:net";
import express, { type Request, type Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

const controllerMocks = vi.hoisted(() => ({
  chat: vi.fn((_req: Request, res: Response) => {
    res.status(200).json({ handler: "chat" });
  }),
  chatStream: vi.fn((_req: Request, res: Response) => {
    res.status(200).json({ handler: "chatStream" });
  }),
  getAllConversations: vi.fn((_req: Request, res: Response) => {
    res.status(200).json({ handler: "getAllConversations" });
  }),
  getConversationHistory: vi.fn((req: Request, res: Response) => {
    res.status(200).json({
      handler: "getConversationHistory",
      conversationId: req.params.conversationId,
    });
  }),
  deleteConversation: vi.fn((req: Request, res: Response) => {
    res.status(200).json({
      handler: "deleteConversation",
      conversationId: req.params.conversationId,
    });
  }),
}));

vi.mock("./chat.controller.js", () => controllerMocks);

import router from "./chat.routes.js";

let activeServer: http.Server | null = null;

async function startTestServer(): Promise<string> {
  const app = express();
  app.use(express.json());
  app.use("/", router);

  const server = http.createServer(app);
  activeServer = server;

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo | null;
  if (!address) {
    throw new Error("Failed to bind ephemeral test server address");
  }

  return `http://127.0.0.1:${address.port}`;
}

describe("chat.routes", () => {
  afterEach(async () => {
    if (activeServer) {
      const serverToClose = activeServer;
      activeServer = null;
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

  it("dispatches POST / to chat", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Hello" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ handler: "chat" });
    expect(controllerMocks.chat).toHaveBeenCalledTimes(1);
    expect(controllerMocks.chatStream).not.toHaveBeenCalled();
  });

  it("dispatches POST /stream to chatStream", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Stream this" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ handler: "chatStream" });
    expect(controllerMocks.chatStream).toHaveBeenCalledTimes(1);
    expect(controllerMocks.chat).not.toHaveBeenCalled();
  });

  it("dispatches GET / to getAllConversations", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/`, {
      method: "GET",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ handler: "getAllConversations" });
    expect(controllerMocks.getAllConversations).toHaveBeenCalledTimes(1);
    expect(controllerMocks.getConversationHistory).not.toHaveBeenCalled();
  });

  it("dispatches GET /:conversationId to getConversationHistory with req.params.conversationId", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/conv-abc-123`, {
      method: "GET",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      handler: "getConversationHistory",
      conversationId: "conv-abc-123",
    });
    expect(controllerMocks.getConversationHistory).toHaveBeenCalledTimes(1);
    const firstCallReq = controllerMocks.getConversationHistory.mock.calls[0]?.[0];
    expect(firstCallReq?.params.conversationId).toBe("conv-abc-123");
  });

  it("dispatches DELETE /:conversationId to deleteConversation with req.params.conversationId", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/conv-xyz-789`, {
      method: "DELETE",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      handler: "deleteConversation",
      conversationId: "conv-xyz-789",
    });
    expect(controllerMocks.deleteConversation).toHaveBeenCalledTimes(1);
    const firstCallReq = controllerMocks.deleteConversation.mock.calls[0]?.[0];
    expect(firstCallReq?.params.conversationId).toBe("conv-xyz-789");
  });

  it("does not invoke any handler for unmatched method/path (PUT /)", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/`, {
      method: "PUT",
    });

    expect(response.status).toBe(404);
    expect(controllerMocks.chat).not.toHaveBeenCalled();
    expect(controllerMocks.chatStream).not.toHaveBeenCalled();
    expect(controllerMocks.getAllConversations).not.toHaveBeenCalled();
    expect(controllerMocks.getConversationHistory).not.toHaveBeenCalled();
    expect(controllerMocks.deleteConversation).not.toHaveBeenCalled();
  });
});
