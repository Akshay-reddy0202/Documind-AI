import type { NextFunction, Request, Response } from "express";
import { describe, it, expect, vi } from "vitest";
import { z } from "zod";
import { validate } from "./validate.middleware.js";

const createMockRequest = (
  overrides: Partial<Pick<Request, "body" | "params" | "query">> = {},
): Request => {
  return {
    body: undefined,
    params: undefined,
    query: undefined,
    ...overrides,
  } as unknown as Request;
};

const createMockResponse = () => {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;

  return { res, status, json };
};

const createMockNext = () => {
  const nextFn = vi.fn();
  const next = nextFn as unknown as NextFunction;

  return { next, nextFn };
};

describe("validate middleware", () => {
  it("calls next() and does not send a response when body, params, and query all pass validation", () => {
    const middleware = validate({
      body: z.object({ title: z.string().min(1) }),
      params: z.object({ id: z.string().uuid() }),
      query: z.object({ page: z.coerce.number().int().positive() }),
    });

    const req = createMockRequest({
      body: { title: "Study Notes" },
      params: { id: "550e8400-e29b-41d4-a716-446655440000" },
      query: { page: "2" },
    });
    const { res, status, json } = createMockResponse();
    const { next, nextFn } = createMockNext();

    middleware(req, res, next);

    expect(nextFn).toHaveBeenCalledTimes(1);
    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
  });

  it("calls next() when an empty schema {} is provided", () => {
    const middleware = validate({});

    const req = createMockRequest({
      body: { unexpected: "value" },
      params: { id: "123" },
      query: { search: "rag" },
    });
    const { res, status, json } = createMockResponse();
    const { next, nextFn } = createMockNext();

    middleware(req, res, next);

    expect(nextFn).toHaveBeenCalledTimes(1);
    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
  });

  it("returns 400 with the first issue message and does not call next() when body validation fails", () => {
    const middleware = validate({
      body: z.object({
        email: z.string().email("Valid email is required"),
      }),
      params: z.object({ id: z.string().min(1) }),
      query: z.object({ filter: z.string().min(1) }),
    });

    const req = createMockRequest({
      body: { email: "not-an-email" },
      params: { id: "doc-1" },
      query: { filter: "active" },
    });
    const { res, status, json } = createMockResponse();
    const { next, nextFn } = createMockNext();

    middleware(req, res, next);

    expect(nextFn).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: "Valid email is required",
    });
  });

  it("returns 400 with the first issue message and does not call next() when params validation fails", () => {
    const middleware = validate({
      body: z.object({ title: z.string().min(1) }),
      params: z.object({
        documentId: z.string().min(5, "Document ID must be at least 5 characters"),
      }),
      query: z.object({ includeChunks: z.enum(["true", "false"]) }),
    });

    const req = createMockRequest({
      body: { title: "Valid title" },
      params: { documentId: "abc" },
      query: { includeChunks: "true" },
    });
    const { res, status, json } = createMockResponse();
    const { next, nextFn } = createMockNext();

    middleware(req, res, next);

    expect(nextFn).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: "Document ID must be at least 5 characters",
    });
  });

  it("returns 400 with the first issue message and does not call next() when query validation fails", () => {
    const middleware = validate({
      body: z.object({ title: z.string().min(1) }),
      params: z.object({ id: z.string().min(1) }),
      query: z.object({
        limit: z.coerce.number().max(50, "Limit cannot exceed 50"),
      }),
    });

    const req = createMockRequest({
      body: { title: "Valid title" },
      params: { id: "doc-1" },
      query: { limit: "100" },
    });
    const { res, status, json } = createMockResponse();
    const { next, nextFn } = createMockNext();

    middleware(req, res, next);

    expect(nextFn).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: "Limit cannot exceed 50",
    });
  });

  describe("validation priority and issue message handling", () => {
    it("prioritizes body over params and query when all fail", () => {
      const middleware = validate({
        body: z.object({ name: z.string().min(1, "Body name is required") }),
        params: z.object({ id: z.string().min(1, "Param id is required") }),
        query: z.object({ tab: z.string().min(1, "Query tab is required") }),
      });

      const req = createMockRequest({
        body: { name: "" },
        params: { id: "" },
        query: { tab: "" },
      });
      const { res, status, json } = createMockResponse();
      const { next, nextFn } = createMockNext();

      middleware(req, res, next);

      expect(nextFn).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(400);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "Body name is required",
      });
    });

    it("prioritizes params over query when body passes and both params and query fail", () => {
      const middleware = validate({
        body: z.object({ name: z.string().min(1) }),
        params: z.object({ id: z.string().min(1, "Param id is required") }),
        query: z.object({ tab: z.string().min(1, "Query tab is required") }),
      });

      const req = createMockRequest({
        body: { name: "Valid" },
        params: { id: "" },
        query: { tab: "" },
      });
      const { res, status, json } = createMockResponse();
      const { next, nextFn } = createMockNext();

      middleware(req, res, next);

      expect(nextFn).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(400);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "Param id is required",
      });
    });

    it("uses the first Zod issue message when multiple issues occur in the same schema", () => {
      const middleware = validate({
        body: z.object({
          firstField: z.string().min(3, "First field is too short"),
          secondField: z.number({ error: "Second field must be a number" }),
        }),
      });

      const req = createMockRequest({
        body: { firstField: "a", secondField: "not-a-number" },
      });
      const { res, status, json } = createMockResponse();
      const { next, nextFn } = createMockNext();

      middleware(req, res, next);

      expect(nextFn).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(400);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "First field is too short",
      });
    });

    it('falls back to "Invalid request" when failed validation has an empty issues array', () => {
      const emptyIssuesSchema = {
        safeParse: () => ({
          success: false as const,
          error: { issues: [] },
        }),
      } as unknown as z.ZodType;

      const middleware = validate({ body: emptyIssuesSchema });

      const req = createMockRequest({ body: {} });
      const { res, status, json } = createMockResponse();
      const { next, nextFn } = createMockNext();

      middleware(req, res, next);

      expect(nextFn).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(400);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "Invalid request",
      });
    });
  });

  describe("missing request parts, nested body payloads, and single-part schemas", () => {
    it("returns 400 when req.body is missing (undefined) and a body schema is required", () => {
      const middleware = validate({
        body: z.object(
          { question: z.string().min(1, "Question is required") },
          { error: "Request body is required" },
        ),
      });

      const req = createMockRequest();
      const { res, status, json } = createMockResponse();
      const { next, nextFn } = createMockNext();

      middleware(req, res, next);

      expect(nextFn).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledTimes(1);
      expect(status).toHaveBeenCalledWith(400);
      expect(json).toHaveBeenCalledTimes(1);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "Request body is required",
      });
    });

    it("returns 400 with the nested field error message when nested req.body fails", () => {
      const middleware = validate({
        body: z.object({
          metadata: z.object({
            clientId: z.string().min(1, "Client ID is required"),
          }),
        }),
      });

      const req = createMockRequest({
        body: { metadata: { clientId: "" } },
      });
      const { res, status, json } = createMockResponse();
      const { next, nextFn } = createMockNext();

      middleware(req, res, next);

      expect(nextFn).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(400);
      expect(json).toHaveBeenCalledWith({
        success: false,
        message: "Client ID is required",
      });
    });

    it("calls next() when validating only query while req.body and req.params are undefined", () => {
      const middleware = validate({
        query: z.object({ page: z.coerce.number().int().positive() }),
      });

      const req = createMockRequest({ query: { page: "1" } });
      const { res, status, json } = createMockResponse();
      const { next, nextFn } = createMockNext();

      middleware(req, res, next);

      expect(nextFn).toHaveBeenCalledTimes(1);
      expect(status).not.toHaveBeenCalled();
      expect(json).not.toHaveBeenCalled();
    });

    it("propagates an error if res.status throws while sending the 400 response", () => {
      const middleware = validate({
        body: z.object({ question: z.string().min(1, "Question is required") }),
      });

      const req = createMockRequest({ body: { question: "" } });
      const json = vi.fn();
      const status = vi.fn(() => {
        throw new Error("Stream already destroyed");
      });
      const res = { status, json } as unknown as Response;
      const { next, nextFn } = createMockNext();

      expect(() => middleware(req, res, next)).toThrow("Stream already destroyed");
      expect(nextFn).not.toHaveBeenCalled();
      expect(json).not.toHaveBeenCalled();
    });
  });
});
