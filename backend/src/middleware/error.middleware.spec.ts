import type { NextFunction, Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { Prisma } from "../generated/prisma/client.js";
import errorMiddleware from "./error.middleware.js";

interface MockResponse {
  res: Response;
  statusMock: ReturnType<typeof vi.fn<(code: number) => Response>>;
  jsonMock: ReturnType<typeof vi.fn<(body: unknown) => Response>>;
}

const createMockResponse = (headersSent = false): MockResponse => {
  const jsonMock = vi.fn<(body: unknown) => Response>();
  const statusMock = vi.fn<(code: number) => Response>();

  const res = {
    headersSent,
    status: statusMock,
    json: jsonMock,
  } as unknown as Response;

  jsonMock.mockReturnValue(res);
  statusMock.mockReturnValue(res);

  return { res, statusMock, jsonMock };
};

const createMockRequest = (): Request => ({}) as Request;

const createMockNext = (): NextFunction =>
  vi.fn() as unknown as NextFunction;

describe("errorMiddleware", () => {
  let originalNodeEnv: string | undefined;

  beforeEach(() => {
    originalNodeEnv = process.env.NODE_ENV;
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    vi.restoreAllMocks();
  });

  it("returns immediately without calling res.status or res.json when res.headersSent is true", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const { res, statusMock, jsonMock } = createMockResponse(true);
    const req = createMockRequest();
    const next = createMockNext();

    errorMiddleware(new Error("Already sent"), req, res, next);

    expect(statusMock).not.toHaveBeenCalled();
    expect(jsonMock).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  describe("ZodError handling", () => {
    it("responds with 400 and formatted nested field path for a single issue", () => {
      const { res, statusMock, jsonMock } = createMockResponse();
      const zodError = new ZodError([
        {
          code: "custom",
          path: ["a", "b"],
          message: "Field a.b is invalid",
        },
      ]);

      errorMiddleware(zodError, createMockRequest(), res, createMockNext());

      expect(statusMock).toHaveBeenCalledTimes(1);
      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledTimes(1);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Validation failed",
        errors: [
          {
            field: "a.b",
            message: "Field a.b is invalid",
          },
        ],
      });
    });

    it("responds with 400 and joins paths across multiple issues", () => {
      const { res, statusMock, jsonMock } = createMockResponse();
      const zodError = new ZodError([
        {
          code: "custom",
          path: ["email"],
          message: "Invalid email",
        },
        {
          code: "custom",
          path: ["user", "profile", "age"],
          message: "Must be at least 18",
        },
        {
          code: "custom",
          path: ["items", 0, "name"],
          message: "Name is required",
        },
      ]);

      errorMiddleware(zodError, createMockRequest(), res, createMockNext());

      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Validation failed",
        errors: [
          { field: "email", message: "Invalid email" },
          { field: "user.profile.age", message: "Must be at least 18" },
          { field: "items.0.name", message: "Name is required" },
        ],
      });
    });
  });

  describe("Prisma.PrismaClientKnownRequestError handling", () => {
    it("responds with 404 when error code is P2025", () => {
      const { res, statusMock, jsonMock } = createMockResponse();
      const prismaError = new Prisma.PrismaClientKnownRequestError(
        "Record to update not found",
        {
          code: "P2025",
          clientVersion: "7.10.0",
        },
      );

      errorMiddleware(prismaError, createMockRequest(), res, createMockNext());

      expect(statusMock).toHaveBeenCalledTimes(1);
      expect(statusMock).toHaveBeenCalledWith(404);
      expect(jsonMock).toHaveBeenCalledTimes(1);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Requested resource not found",
      });
    });

    it("responds with 400 when error code is P2003", () => {
      const { res, statusMock, jsonMock } = createMockResponse();
      const prismaError = new Prisma.PrismaClientKnownRequestError(
        "Foreign key constraint failed",
        {
          code: "P2003",
          clientVersion: "7.10.0",
        },
      );

      errorMiddleware(prismaError, createMockRequest(), res, createMockNext());

      expect(statusMock).toHaveBeenCalledTimes(1);
      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledTimes(1);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Related resource does not exist",
      });
    });

    it("falls through to 500 when PrismaClientKnownRequestError has an unhandled code", () => {
      process.env.NODE_ENV = "production";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { res, statusMock, jsonMock } = createMockResponse();
      const prismaError = new Prisma.PrismaClientKnownRequestError(
        "Unique constraint failed",
        {
          code: "P2002",
          clientVersion: "7.10.0",
        },
      );

      errorMiddleware(prismaError, createMockRequest(), res, createMockNext());

      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Internal server error:",
        prismaError,
      );
      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Internal server error",
      });
    });
  });

  describe("generic Error handling", () => {
    it("logs with console.error and responds with 500 and err.message in development", () => {
      process.env.NODE_ENV = "development";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { res, statusMock, jsonMock } = createMockResponse();
      const err = new Error("Database connection timeout");

      errorMiddleware(err, createMockRequest(), res, createMockNext());

      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith("Internal server error:", err);
      expect(statusMock).toHaveBeenCalledTimes(1);
      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledTimes(1);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Database connection timeout",
      });
    });

    it('falls back to "Internal server error" in development when err.message is empty', () => {
      process.env.NODE_ENV = "development";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { res, statusMock, jsonMock } = createMockResponse();
      const err = new Error("");

      errorMiddleware(err, createMockRequest(), res, createMockNext());

      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith("Internal server error:", err);
      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Internal server error",
      });
    });

    it('logs with console.error and responds with "Internal server error" in production without leaking err.message', () => {
      process.env.NODE_ENV = "production";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { res, statusMock, jsonMock } = createMockResponse();
      const err = new Error("Sensitive internal stack detail");

      errorMiddleware(err, createMockRequest(), res, createMockNext());

      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith("Internal server error:", err);
      expect(statusMock).toHaveBeenCalledTimes(1);
      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledTimes(1);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Internal server error",
      });
    });

    it('logs with console.error and responds with "Internal server error" in test environment without leaking err.message', () => {
      process.env.NODE_ENV = "test";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { res, statusMock, jsonMock } = createMockResponse();
      const err = new Error("Sensitive test error detail");

      errorMiddleware(err, createMockRequest(), res, createMockNext());

      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith("Internal server error:", err);
      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Internal server error",
      });
    });
  });

  describe("database unavailable, timeout, and Prisma runtime errors", () => {
    it("handles PrismaClientInitializationError (DB server down) with 500 and hides details in production", () => {
      process.env.NODE_ENV = "production";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { res, statusMock, jsonMock } = createMockResponse();
      const dbInitError = new Prisma.PrismaClientInitializationError(
        "Can't reach database server at `localhost`:`5432`",
        "7.10.0",
        "P1001",
      );

      errorMiddleware(dbInitError, createMockRequest(), res, createMockNext());

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Internal server error:",
        dbInitError,
      );
      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Internal server error",
      });
    });

    it("handles PrismaClientInitializationError (DB server down) with 500 and message in development", () => {
      process.env.NODE_ENV = "development";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { res, statusMock, jsonMock } = createMockResponse();
      const dbInitError = new Prisma.PrismaClientInitializationError(
        "Can't reach database server at `localhost`:`5432`",
        "7.10.0",
        "P1001",
      );

      errorMiddleware(dbInitError, createMockRequest(), res, createMockNext());

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Internal server error:",
        dbInitError,
      );
      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Can't reach database server at `localhost`:`5432`",
      });
    });

    it("handles PrismaClientKnownRequestError connection/pool timeouts (P1002, P2024) as 500", () => {
      process.env.NODE_ENV = "production";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      for (const code of ["P1002", "P2024"]) {
        const { res, statusMock, jsonMock } = createMockResponse();
        const timeoutError = new Prisma.PrismaClientKnownRequestError(
          `Database operation timed out (${code})`,
          {
            code,
            clientVersion: "7.10.0",
          },
        );

        errorMiddleware(timeoutError, createMockRequest(), res, createMockNext());

        expect(statusMock).toHaveBeenCalledWith(500);
        expect(jsonMock).toHaveBeenCalledWith({
          success: false,
          message: "Internal server error",
        });
      }

      expect(consoleErrorSpy).toHaveBeenCalledTimes(2);
    });

    it("handles PrismaClientUnknownRequestError and PrismaClientValidationError with 500", () => {
      process.env.NODE_ENV = "production";
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const unknownError = new Prisma.PrismaClientUnknownRequestError(
        "ECONNREFUSED 127.0.0.1:5432",
        { clientVersion: "7.10.0" },
      );
      const validationError = new Prisma.PrismaClientValidationError(
        "Invalid query argument",
        { clientVersion: "7.10.0" },
      );

      for (const prismaErr of [unknownError, validationError]) {
        const { res, statusMock, jsonMock } = createMockResponse();
        errorMiddleware(prismaErr, createMockRequest(), res, createMockNext());

        expect(statusMock).toHaveBeenCalledWith(500);
        expect(jsonMock).toHaveBeenCalledWith({
          success: false,
          message: "Internal server error",
        });
      }

      expect(consoleErrorSpy).toHaveBeenCalledTimes(2);
    });
  });
});
