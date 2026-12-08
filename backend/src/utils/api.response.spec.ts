import { describe, it, expect, vi } from "vitest";
import type { Response } from "express";
import { successResponse, errorResponse } from "./api.response.js";

const createMockResponse = () => {
  const jsonResult = { isJsonResult: true } as unknown as Response;
  const json = vi.fn<(body: unknown) => Response>().mockReturnValue(jsonResult);
  const status = vi.fn<(code: number) => Response>();
  const res = {
    status,
    json,
  } as unknown as Response;

  status.mockReturnValue(res);

  return { res, status, json, jsonResult };
};

describe("api.response", () => {
  describe("successResponse", () => {
    it("uses default HTTP status 200 when statusCode is omitted, sends success payload, and returns json result", () => {
      const { res, status, json, jsonResult } = createMockResponse();
      const payload = { id: "doc-1", title: "Study Guide" };

      const result = successResponse(res, "Document fetched", payload);

      expect(status).toHaveBeenCalledTimes(1);
      expect(status).toHaveBeenCalledWith(200);
      expect(json).toHaveBeenCalledTimes(1);
      expect(json).toHaveBeenCalledWith({
        success: true,
        message: "Document fetched",
        data: payload,
      });
      expect(result).toBe(jsonResult);
    });

    it("uses a custom HTTP status code when provided", () => {
      const { res, status, json, jsonResult } = createMockResponse();
      const payload = { id: "doc-2" };

      const result = successResponse(res, "Document created", payload, 201);

      expect(status).toHaveBeenCalledTimes(1);
      expect(status).toHaveBeenCalledWith(201);
      expect(json).toHaveBeenCalledTimes(1);
      expect(json).toHaveBeenCalledWith({
        success: true,
        message: "Document created",
        data: payload,
      });
      expect(result).toBe(jsonResult);
    });

    it.each<{ label: string; data: unknown }>([
      { label: "nested object", data: { user: { id: 1, roles: ["student"] } } },
      { label: "array", data: [{ id: 1 }, { id: 2 }] },
      { label: "null", data: null },
      { label: "string primitive", data: "ok" },
      { label: "number primitive", data: 42 },
      { label: "boolean primitive", data: false },
    ])("preserves $label data payload accurately", ({ data }) => {
      const { res, json } = createMockResponse();

      successResponse(res, "OK", data);

      expect(json).toHaveBeenCalledWith({
        success: true,
        message: "OK",
        data,
      });
    });

    it("propagates errors thrown by res.status", () => {
      const { res, status, json } = createMockResponse();
      const statusError = new Error("status failed");
      status.mockImplementation(() => {
        throw statusError;
      });

      expect(() => successResponse(res, "OK", { ok: true })).toThrow(statusError);
      expect(json).not.toHaveBeenCalled();
    });

    it("propagates errors thrown by res.json", () => {
      const { res, status, json } = createMockResponse();
      const jsonError = new Error("json failed");
      json.mockImplementation(() => {
        throw jsonError;
      });

      expect(() => successResponse(res, "OK", { ok: true })).toThrow(jsonError);
      expect(status).toHaveBeenCalledWith(200);
    });
  });

  describe("errorResponse", () => {
    it.each<{ statusCode: number; message: string }>([
      { statusCode: 400, message: "Validation failed" },
      { statusCode: 404, message: "Resource not found" },
      { statusCode: 500, message: "Internal server error" },
    ])(
      "sends error payload with status $statusCode and returns json result",
      ({ statusCode, message }) => {
        const { res, status, json, jsonResult } = createMockResponse();

        const result = errorResponse(res, statusCode, message);

        expect(status).toHaveBeenCalledTimes(1);
        expect(status).toHaveBeenCalledWith(statusCode);
        expect(json).toHaveBeenCalledTimes(1);
        expect(json).toHaveBeenCalledWith({
          success: false,
          message,
        });
        expect(result).toBe(jsonResult);
      },
    );

    it("propagates errors thrown by res.status", () => {
      const { res, status, json } = createMockResponse();
      const statusError = new Error("status failed");
      status.mockImplementation(() => {
        throw statusError;
      });

      expect(() => errorResponse(res, 500, "Server error")).toThrow(statusError);
      expect(json).not.toHaveBeenCalled();
    });

    it("propagates errors thrown by res.json", () => {
      const { res, status, json } = createMockResponse();
      const jsonError = new Error("json failed");
      json.mockImplementation(() => {
        throw jsonError;
      });

      expect(() => errorResponse(res, 400, "Bad request")).toThrow(jsonError);
      expect(status).toHaveBeenCalledWith(400);
    });
  });
});
