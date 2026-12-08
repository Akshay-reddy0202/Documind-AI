import { afterEach, describe, expect, it, vi } from "vitest";
import { documentIdSchema, updateDocumentSchema } from "./documents.schema.js";

describe("documents.schema", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("updateDocumentSchema", () => {
    it("accepts a valid title only (>= 3 characters)", () => {
      const result = updateDocumentSchema.safeParse({ title: "Doc" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({ title: "Doc" });
      }
    });

    it("accepts a valid description only (<= 500 characters)", () => {
      const description = "A".repeat(500);
      const result = updateDocumentSchema.safeParse({ description });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({ description });
      }
    });

    it("accepts both title and description", () => {
      const result = updateDocumentSchema.safeParse({
        title: "Architecture Guide",
        description: "System design overview",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({
          title: "Architecture Guide",
          description: "System design overview",
        });
      }
    });

    it("accepts an empty description string", () => {
      const result = updateDocumentSchema.safeParse({ description: "" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({ description: "" });
      }
    });

    it("rejects a title shorter than 3 characters", () => {
      const result = updateDocumentSchema.safeParse({ title: "ab" });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe(
          "Title must be at least 3 characters",
        );
      }
    });

    it("rejects a description longer than 500 characters", () => {
      const result = updateDocumentSchema.safeParse({
        description: "A".repeat(501),
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe(
          "Description cannot exceed 500 characters",
        );
      }
    });

    it("rejects an empty object with refine error message", () => {
      const result = updateDocumentSchema.safeParse({});
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe(
          "At least one field is required to update",
        );
      }
    });
  });

  describe("documentIdSchema", () => {
    it("accepts a non-empty id", () => {
      const result = documentIdSchema.safeParse({ id: "doc-123" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({ id: "doc-123" });
      }
    });

    it("rejects an empty string id", () => {
      const result = documentIdSchema.safeParse({ id: "" });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("Document ID is required");
      }
    });

    it("rejects a missing id", () => {
      const result = documentIdSchema.safeParse({});
      expect(result.success).toBe(false);
    });
  });
});
