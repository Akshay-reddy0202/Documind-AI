import http from "node:http";
import type { AddressInfo } from "node:net";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface RecordedUseCall {
  args: readonly unknown[];
}

interface HttpResult {
  status: number;
  headers: Headers;
  body: unknown;
}

const startServer = async (
  appHandler: http.RequestListener,
): Promise<{ server: http.Server; baseUrl: string }> => {
  const server = http.createServer(appHandler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address() as AddressInfo | null;
  if (!address) {
    throw new Error("Expected ephemeral server address");
  }
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
};

const closeServer = async (server: http.Server | null): Promise<void> => {
  if (!server || !server.listening) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    server.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
};

const requestJson = async (
  url: string,
  init?: RequestInit,
): Promise<HttpResult> => {
  const response = await fetch(url, init);
  const text = await response.text();
  const body = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  return {
    status: response.status,
    headers: response.headers,
    body,
  };
};

describe("app", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.doUnmock("express");
    vi.doUnmock("helmet");
    vi.doUnmock("cors");
    vi.doUnmock("./config/env.js");
    vi.doUnmock("./routes/index.js");
    vi.doUnmock("./middleware/not-found.middleware.js");
    vi.doUnmock("./middleware/error.middleware.js");
  });

  describe("middleware registration order and configuration", () => {
    it("registers helmet, cors, express.json, /api router, notFoundMiddleware, and errorMiddleware in exact order", async () => {
      const useCalls: RecordedUseCall[] = [];
      const mockApp = {
        use: vi.fn((...args: unknown[]) => {
          useCalls.push({ args });
          return mockApp;
        }),
      };

      const helmetMiddleware = vi.fn();
      const corsMiddleware = vi.fn();
      const jsonMiddleware = vi.fn();
      const apiRouter = vi.fn();
      const notFoundMiddleware = vi.fn();
      const errorMiddleware = vi.fn();

      const helmetFactory = vi.fn(() => helmetMiddleware);
      const corsFactory = vi.fn(() => corsMiddleware);
      const jsonFactory = vi.fn(() => jsonMiddleware);
      const expressFactory = Object.assign(
        vi.fn(() => mockApp),
        { json: jsonFactory },
      );

      const clientUrl = "https://app.documind.test";

      vi.doMock("express", () => ({
        default: expressFactory,
      }));
      vi.doMock("helmet", () => ({
        default: helmetFactory,
      }));
      vi.doMock("cors", () => ({
        default: corsFactory,
      }));
      vi.doMock("./config/env.js", () => ({
        env: {
          CLIENT_URL: clientUrl,
        },
      }));
      vi.doMock("./routes/index.js", () => ({
        default: apiRouter,
      }));
      vi.doMock("./middleware/not-found.middleware.js", () => ({
        default: notFoundMiddleware,
      }));
      vi.doMock("./middleware/error.middleware.js", () => ({
        default: errorMiddleware,
      }));

      const { default: app } = await import("./app.js");

      expect(app).toBe(mockApp);
      expect(expressFactory).toHaveBeenCalledTimes(1);
      expect(helmetFactory).toHaveBeenCalledTimes(1);
      expect(helmetFactory).toHaveBeenCalledWith();

      expect(corsFactory).toHaveBeenCalledTimes(1);
      expect(corsFactory).toHaveBeenCalledWith({
        origin: clientUrl,
        credentials: true,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        allowedHeaders: ["Content-Type", "Authorization"],
      });

      expect(jsonFactory).toHaveBeenCalledTimes(1);
      expect(jsonFactory).toHaveBeenCalledWith();

      expect(useCalls).toHaveLength(6);
      expect(useCalls[0]?.args).toEqual([helmetMiddleware]);
      expect(useCalls[1]?.args).toEqual([corsMiddleware]);
      expect(useCalls[2]?.args).toEqual([jsonMiddleware]);
      expect(useCalls[3]?.args).toEqual(["/api", apiRouter]);
      expect(useCalls[4]?.args).toEqual([notFoundMiddleware]);
      expect(useCalls[5]?.args).toEqual([errorMiddleware]);
    });
  });

  describe("HTTP request dispatch", () => {
    let activeServer: http.Server | null = null;
    const clientUrl = "https://client.documind.test";

    const setupHttpApp = async () => {
      const mockRouter = express.Router();
      mockRouter.get("/ping", (_req: Request, res: Response) => {
        res.status(200).json({ ok: true });
      });
      mockRouter.post("/echo", (req: Request, res: Response) => {
        res.status(200).json({ received: req.body as unknown });
      });
      mockRouter.get("/sync-error", () => {
        throw new Error("sync route failure");
      });
      mockRouter.get(
        "/next-error",
        (_req: Request, _res: Response, next: NextFunction) => {
          next(new Error("forwarded route failure"));
        },
      );

      const notFoundSpy = vi.fn(
        (_req: Request, res: Response, _next: NextFunction) => {
          res.status(404).json({
            success: false,
            message: "Route not found",
          });
        },
      );

      const errorSpy = vi.fn(
        (err: Error, _req: Request, res: Response, _next: NextFunction) => {
          res.status(500).json({
            success: false,
            message: err.message,
          });
        },
      );

      const errorMiddlewareStub = (
        err: Error,
        req: Request,
        res: Response,
        next: NextFunction,
      ): void => {
        errorSpy(err, req, res, next);
      };

      vi.doMock("./config/env.js", () => ({
        env: {
          CLIENT_URL: clientUrl,
        },
      }));
      vi.doMock("./routes/index.js", () => ({
        default: mockRouter,
      }));
      vi.doMock("./middleware/not-found.middleware.js", () => ({
        default: notFoundSpy,
      }));
      vi.doMock("./middleware/error.middleware.js", () => ({
        default: errorMiddlewareStub,
      }));

      const { default: app } = await import("./app.js");
      const started = await startServer(app);
      activeServer = started.server;

      return {
        baseUrl: started.baseUrl,
        notFoundSpy,
        errorSpy,
      };
    };

    afterEach(async () => {
      await closeServer(activeServer);
      activeServer = null;
    });

    it("dispatches /api routes to the mounted router and sets helmet security headers", async () => {
      const { baseUrl, notFoundSpy, errorSpy } = await setupHttpApp();

      const result = await requestJson(`${baseUrl}/api/ping`);

      expect(result.status).toBe(200);
      expect(result.body).toEqual({ ok: true });
      expect(result.headers.get("x-content-type-options")).toBe("nosniff");
      expect(result.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      expect(notFoundSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it("parses JSON request bodies via express.json()", async () => {
      const { baseUrl, notFoundSpy, errorSpy } = await setupHttpApp();

      const payload = { query: "summarize notes", topK: 5 };
      const result = await requestJson(`${baseUrl}/api/echo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      expect(result.status).toBe(200);
      expect(result.body).toEqual({ received: payload });
      expect(notFoundSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it("forwards malformed JSON body errors to errorMiddleware", async () => {
      const { baseUrl, notFoundSpy, errorSpy } = await setupHttpApp();

      const result = await requestJson(`${baseUrl}/api/echo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{invalid-json",
      });

      expect(result.status).toBe(500);
      expect(result.body).toMatchObject({ success: false });
      expect(notFoundSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it("falls through unknown routes and unmatched /api paths to notFoundMiddleware", async () => {
      const { baseUrl, notFoundSpy, errorSpy } = await setupHttpApp();

      const rootMissing = await requestJson(`${baseUrl}/unknown`);
      const apiMissing = await requestJson(`${baseUrl}/api/non-existent`);

      expect(rootMissing.status).toBe(404);
      expect(rootMissing.body).toEqual({
        success: false,
        message: "Route not found",
      });

      expect(apiMissing.status).toBe(404);
      expect(apiMissing.body).toEqual({
        success: false,
        message: "Route not found",
      });

      expect(notFoundSpy).toHaveBeenCalledTimes(2);
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it("forwards synchronously thrown errors and next(err) calls to errorMiddleware", async () => {
      const { baseUrl, notFoundSpy, errorSpy } = await setupHttpApp();

      const syncResult = await requestJson(`${baseUrl}/api/sync-error`);
      const nextResult = await requestJson(`${baseUrl}/api/next-error`);

      expect(syncResult.status).toBe(500);
      expect(syncResult.body).toEqual({
        success: false,
        message: "sync route failure",
      });

      expect(nextResult.status).toBe(500);
      expect(nextResult.body).toEqual({
        success: false,
        message: "forwarded route failure",
      });

      expect(notFoundSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledTimes(2);
    });

    it("applies CORS headers reflecting env.CLIENT_URL, credentials, methods, and allowedHeaders", async () => {
      const { baseUrl } = await setupHttpApp();

      const allowedResponse = await requestJson(`${baseUrl}/api/ping`, {
        headers: { Origin: clientUrl },
      });

      expect(allowedResponse.status).toBe(200);
      expect(allowedResponse.headers.get("access-control-allow-origin")).toBe(
        clientUrl,
      );
      expect(
        allowedResponse.headers.get("access-control-allow-credentials"),
      ).toBe("true");

      const preflightResponse = await fetch(`${baseUrl}/api/ping`, {
        method: "OPTIONS",
        headers: {
          Origin: clientUrl,
          "Access-Control-Request-Method": "PATCH",
          "Access-Control-Request-Headers": "Content-Type, Authorization",
        },
      });

      expect(preflightResponse.status).toBe(204);
      expect(preflightResponse.headers.get("access-control-allow-origin")).toBe(
        clientUrl,
      );
      expect(
        preflightResponse.headers.get("access-control-allow-credentials"),
      ).toBe("true");
      expect(
        preflightResponse.headers.get("access-control-allow-methods"),
      ).toBe("GET,POST,PUT,PATCH,DELETE");
      expect(
        preflightResponse.headers.get("access-control-allow-headers"),
      ).toBe("Content-Type,Authorization");

      const untrustedResponse = await requestJson(`${baseUrl}/api/ping`, {
        headers: { Origin: "https://untrusted.example.com" },
      });

      expect(untrustedResponse.status).toBe(200);
      expect(
        untrustedResponse.headers.get("access-control-allow-origin"),
      ).toBe(clientUrl);
    });
  });
});
