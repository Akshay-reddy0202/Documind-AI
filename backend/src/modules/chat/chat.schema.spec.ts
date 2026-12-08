import { afterEach, describe, expect, it, vi } from "vitest";
import { chatRequestSchema } from "./chat.schema.js";

describe("chatRequestSchema", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts a valid payload with question only", () => {
    const result = chatRequestSchema.safeParse({
      question: "What is the main topic of the document?",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        question: "What is the main topic of the document?",
      });
      expect(result.data.conversationId).toBeUndefined();
    }
  });

  it("accepts a valid payload with question and conversationId", () => {
    const result = chatRequestSchema.safeParse({
      question: "Summarize section 2",
      conversationId: "conv-123",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        question: "Summarize section 2",
        conversationId: "conv-123",
      });
    }
  });

  it("trims leading and trailing whitespace on question", () => {
    const result = chatRequestSchema.safeParse({
      question: "   \n\t Hello DocuMind \t\n  ",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.question).toBe("Hello DocuMind");
    }
  });

  it("rejects an empty string with 'Question cannot be empty'", () => {
    const result = chatRequestSchema.safeParse({ question: "" });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe("Question cannot be empty");
    }
  });

  it("rejects a whitespace-only string with 'Question cannot be empty'", () => {
    const result = chatRequestSchema.safeParse({ question: "   \n\t " });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe("Question cannot be empty");
    }
  });

  it("accepts exact lower boundary of 1 character", () => {
    const result = chatRequestSchema.safeParse({ question: "a" });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.question).toBe("a");
    }
  });

  it("accepts exact upper boundary of 2000 characters", () => {
    const maxQuestion = "a".repeat(2000);
    const result = chatRequestSchema.safeParse({ question: maxQuestion });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.question).toHaveLength(2000);
    }
  });

  it("accepts 2000 characters after trimming surrounding whitespace", () => {
    const paddedQuestion = `  \n\t${"b".repeat(2000)}\t\n  `;
    const result = chatRequestSchema.safeParse({ question: paddedQuestion });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.question).toHaveLength(2000);
    }
  });

  it("rejects 2001 characters with 'Question cannot exceed 2000 characters'", () => {
    const tooLongQuestion = "a".repeat(2001);
    const result = chatRequestSchema.safeParse({ question: tooLongQuestion });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(
        "Question cannot exceed 2000 characters",
      );
    }
  });

  it.each<{ label: string; payload: unknown }>([
    { label: "missing question (empty object)", payload: {} },
    { label: "undefined question", payload: { question: undefined } },
    { label: "null question", payload: { question: null } },
    { label: "numeric question", payload: { question: 123 } },
  ])("rejects invalid question ($label)", ({ payload }) => {
    const result = chatRequestSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it.each<{ label: string; conversationId: unknown }>([
    { label: "numeric conversationId", conversationId: 123 },
    { label: "null conversationId", conversationId: null },
  ])("rejects invalid conversationId ($label)", ({ conversationId }) => {
    const result = chatRequestSchema.safeParse({
      question: "Valid question",
      conversationId,
    });
    expect(result.success).toBe(false);
  });
});
