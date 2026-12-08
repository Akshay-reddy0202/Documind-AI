import { describe, it, expect, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import notFoundMiddleware from "./not-found.middleware.js";

const createMockResponse = () => {
  const json = vi.fn<(body: unknown) => Response>();
  const status = vi.fn<(code: number) => Response>();
  const res = {
    status,
    json,
  } as unknown as Response;

  status.mockReturnValue(res);
  json.mockReturnValue(res);

  return { res, status, json };
};

describe("notFoundMiddleware", () => {
  it("responds with HTTP 404 and the route not found JSON payload", () => {
    const req = {} as Request;
    const { res, status, json } = createMockResponse();
    const nextMock = vi.fn();
    const next = nextMock as unknown as NextFunction;

    notFoundMiddleware(req, res, next);

    expect(status).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledTimes(1);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: "Route not found",
    });
  });

  it("does not call next()", () => {
    const req = {} as Request;
    const { res } = createMockResponse();
    const nextMock = vi.fn();
    const next = nextMock as unknown as NextFunction;

    notFoundMiddleware(req, res, next);

    expect(nextMock).not.toHaveBeenCalled();
  });
});
