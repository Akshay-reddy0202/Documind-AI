import { afterEach, describe, expect, it, vi } from "vitest";
import { issueFilterSchema, issueIdParamSchema } from "./issues.validation.js";

describe("issueFilterSchema", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("applies default page and limit when given an empty object", () => {
    const result = issueFilterSchema.parse({});

    expect(result).toEqual({
      clientId: undefined,
      severity: undefined,
      status: undefined,
      search: undefined,
      page: 1,
      limit: 20,
    });
  });

  it("transforms empty and whitespace-only filter strings to undefined", () => {
    const result = issueFilterSchema.parse({
      clientId: "",
      severity: "   ",
      status: "",
      search: "  \t ",
    });

    expect(result.clientId).toBeUndefined();
    expect(result.severity).toBeUndefined();
    expect(result.status).toBeUndefined();
    expect(result.search).toBeUndefined();
  });

  it("trims non-empty string filters", () => {
    const result = issueFilterSchema.parse({
      clientId: "  client-123  ",
      severity: "  HIGH ",
      status: " OPEN  ",
      search: "  missing signature  ",
    });

    expect(result.clientId).toBe("client-123");
    expect(result.severity).toBe("HIGH");
    expect(result.status).toBe("OPEN");
    expect(result.search).toBe("missing signature");
  });

  it("coerces numeric string values for page and limit", () => {
    const result = issueFilterSchema.parse({
      page: "2",
      limit: "50",
    });

    expect(result.page).toBe(2);
    expect(result.limit).toBe(50);
  });

  it.each([1, 100])("accepts limit boundary value %i", (limit) => {
    const result = issueFilterSchema.parse({ limit });
    expect(result.limit).toBe(limit);
  });

  it.each([0, -1, 1.5])("rejects invalid page value %s", (page) => {
    const result = issueFilterSchema.safeParse({ page });
    expect(result.success).toBe(false);
  });

  it.each([0, 101])("rejects out-of-range limit value %i", (limit) => {
    const result = issueFilterSchema.safeParse({ limit });
    expect(result.success).toBe(false);
  });
});

describe("issueIdParamSchema", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("trims a valid id", () => {
    const result = issueIdParamSchema.parse({ id: "  issue-42  " });
    expect(result).toEqual({ id: "issue-42" });
  });

  it.each(["", "   "])("rejects empty or whitespace-only id %j", (id) => {
    const result = issueIdParamSchema.safeParse({ id });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe("Issue ID is required");
    }
  });

  it("rejects missing id", () => {
    const result = issueIdParamSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});
