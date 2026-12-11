import "dotenv/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiLlmProvider } from "./gemini-llm.provider.js";
import type { ChatHistoryTurn, LlmProvider } from "./llm.provider.js";

interface GenerateContentStreamParams {
  model: string;
  config: {
    maxOutputTokens: number;
  };
  contents: string;
}

interface StreamChunk {
  text?: string;
}

type GenerateContentStreamFn = (
  params: GenerateContentStreamParams,
) => Promise<AsyncIterable<StreamChunk>>;

interface GeminiProviderInternal {
  ai: {
    models: {
      generateContentStream: GenerateContentStreamFn;
    };
  };
}

function spyOnGenerateContentStream(provider: GeminiLlmProvider) {
  const internal = provider as unknown as GeminiProviderInternal;
  return vi.spyOn(internal.ai.models, "generateContentStream");
}

async function* createMockStream(
  chunks: readonly StreamChunk[],
): AsyncIterable<StreamChunk> {
  for (const chunk of chunks) {
    yield chunk;
  }
}

describe("GeminiLlmProvider", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.skipIf(!process.env.GEMINI_API_KEY)("Real Gemini API", () => {
    it(
      "implements LlmProvider and generateAnswer returns a non-empty grounded answer",
      async () => {
        const provider: LlmProvider = new GeminiLlmProvider();
        const context =
          "Incident [ISS-C1-101] at Client Acme Corp (Production): Redis connection pool exhausted at 03:14 UTC with error ECONNREFUSED 10.0.4.12:6379.";
        const question = "What happened in [ISS-C1-101]?";

        const answer = await provider.generateAnswer(question, context);

        expect(typeof answer).toBe("string");
        expect(answer.trim().length).toBeGreaterThan(0);
        expect(answer).toContain("ISS-C1-101");
      },
      45_000,
    );

    it(
      "generateAnswerStream streams tokens to onToken and resolves a non-empty answer using history",
      async () => {
        const provider = new GeminiLlmProvider();
        const history: ChatHistoryTurn[] = [
          {
            role: "USER",
            content: "Which client experienced [ISS-C1-101]?",
          },
          {
            role: "ASSISTANT",
            content: "Client Acme Corp experienced [ISS-C1-101] in Production.",
          },
        ];
        const context =
          "Incident [ISS-C1-101] at Client Acme Corp (Production): Redis connection pool exhausted at 03:14 UTC with error ECONNREFUSED 10.0.4.12:6379.";
        const question =
          "What was the exact error code and port for that incident?";

        const tokens: string[] = [];
        const fullAnswer = await provider.generateAnswerStream(
          question,
          context,
          history,
          (token) => {
            tokens.push(token);
          },
        );

        expect(tokens.length).toBeGreaterThan(0);
        expect(tokens.join("")).toBe(fullAnswer);
        expect(fullAnswer.trim().length).toBeGreaterThan(0);
      },
      45_000,
    );
  });

  describe("Unit & edge-case tests", () => {
    it("includes Previous Conversation Context with User and Assistant turns when history is non-empty", async () => {
      const provider = new GeminiLlmProvider();
      const streamSpy = spyOnGenerateContentStream(provider).mockResolvedValue(
        createMockStream([{ text: "Grounded answer" }]),
      );

      const history: ChatHistoryTurn[] = [
        { role: "USER", content: "First user question" },
        { role: "ASSISTANT", content: "First assistant reply" },
      ];

      await provider.generateAnswerStream(
        "Follow-up question",
        "Sample context",
        history,
      );

      expect(streamSpy).toHaveBeenCalledTimes(1);
      const callArgs = streamSpy.mock.calls[0]?.[0];
      expect(callArgs).toBeDefined();
      expect(callArgs?.contents).toContain("Context:\nSample context");
      expect(callArgs?.contents).toContain("Question:\nFollow-up question");
      expect(callArgs?.contents).toContain("Previous Conversation Context");
      expect(callArgs?.contents).toContain("User: First user question");
      expect(callArgs?.contents).toContain("Assistant: First assistant reply");
    });

    it("omits Previous Conversation Context when history is undefined or empty", async () => {
      const provider = new GeminiLlmProvider();
      const streamSpy = spyOnGenerateContentStream(provider)
        .mockResolvedValueOnce(createMockStream([{ text: "Answer 1" }]))
        .mockResolvedValueOnce(createMockStream([{ text: "Answer 2" }]));

      await provider.generateAnswerStream("Q1", "C1", undefined);
      await provider.generateAnswerStream("Q2", "C2", []);

      expect(streamSpy).toHaveBeenCalledTimes(2);
      const firstPrompt = streamSpy.mock.calls[0]?.[0]?.contents;
      const secondPrompt = streamSpy.mock.calls[1]?.[0]?.contents;

      expect(firstPrompt).toContain("Context:\nC1");
      expect(firstPrompt).toContain("Question:\nQ1");
      expect(firstPrompt).not.toContain("Previous Conversation Context");

      expect(secondPrompt).toContain("Context:\nC2");
      expect(secondPrompt).toContain("Question:\nQ2");
      expect(secondPrompt).not.toContain("Previous Conversation Context");
    });

    it("calls generateContentStream with gemini-3.5-flash-lite and maxOutputTokens 2048 while skipping empty/undefined chunks", async () => {
      const provider = new GeminiLlmProvider();
      const streamSpy = spyOnGenerateContentStream(provider).mockResolvedValue(
        createMockStream([
          { text: undefined },
          { text: "" },
          { text: "Hello " },
          { text: "" },
          { text: "world" },
          { text: undefined },
        ]),
      );

      const tokens: string[] = [];
      const result = await provider.generateAnswerStream(
        "Say hello",
        "Context",
        undefined,
        (token) => {
          tokens.push(token);
        },
      );

      expect(streamSpy).toHaveBeenCalledTimes(1);
      expect(streamSpy).toHaveBeenCalledWith({
        model: "gemini-3.5-flash-lite",
        config: { maxOutputTokens: 2048 },
        contents: expect.stringContaining("Question:\nSay hello"),
      });
      expect(tokens).toEqual(["Hello ", "world"]);
      expect(result).toBe("Hello world");
    });

    it("falls back to gemini-2.5-flash and logs console.warn when gemini-3.5-flash-lite throws", async () => {
      const provider = new GeminiLlmProvider();
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const streamSpy = spyOnGenerateContentStream(provider)
        .mockRejectedValueOnce(new Error("Primary model overloaded"))
        .mockResolvedValueOnce(createMockStream([{ text: "Fallback answer" }]));

      const tokens: string[] = [];
      const result = await provider.generateAnswerStream(
        "Question",
        "Context",
        undefined,
        (token) => {
          tokens.push(token);
        },
      );

      expect(streamSpy).toHaveBeenCalledTimes(2);
      expect(streamSpy.mock.calls[0]?.[0]?.model).toBe("gemini-3.5-flash-lite");
      expect(streamSpy.mock.calls[1]?.[0]?.model).toBe("gemini-2.5-flash");
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "Gemini model gemini-3.5-flash-lite streaming failed, attempting fallback:",
        "Primary model overloaded",
      );
      expect(tokens).toEqual(["Fallback answer"]);
      expect(result).toBe("Fallback answer");
    });

    it("falls back to gemini-2.5-flash when gemini-3.5-flash-lite yields only empty or whitespace chunks", async () => {
      const provider = new GeminiLlmProvider();
      const streamSpy = spyOnGenerateContentStream(provider)
        .mockResolvedValueOnce(
          createMockStream([{ text: "" }, { text: "   \n\t " }, { text: undefined }]),
        )
        .mockResolvedValueOnce(
          createMockStream([{ text: "Valid fallback response" }]),
        );

      const tokens: string[] = [];
      const result = await provider.generateAnswerStream(
        "Question",
        "Context",
        undefined,
        (token) => {
          tokens.push(token);
        },
      );

      expect(streamSpy).toHaveBeenCalledTimes(2);
      expect(streamSpy.mock.calls[0]?.[0]?.model).toBe("gemini-3.5-flash-lite");
      expect(streamSpy.mock.calls[1]?.[0]?.model).toBe("gemini-2.5-flash");
      expect(tokens).toEqual(["   \n\t ", "Valid fallback response"]);
      expect(result).toBe("Valid fallback response");
    });

    it("rethrows lastError when both models fail with Error", async () => {
      const provider = new GeminiLlmProvider();
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const firstError = new Error("First model error");
      const secondError = new Error("Second model error");

      spyOnGenerateContentStream(provider)
        .mockRejectedValueOnce(firstError)
        .mockRejectedValueOnce(secondError);

      await expect(
        provider.generateAnswerStream("Question", "Context"),
      ).rejects.toThrow(secondError);

      expect(warnSpy).toHaveBeenCalledTimes(2);
    });

    it("throws default error when both models yield empty or whitespace streams", async () => {
      const provider = new GeminiLlmProvider();
      spyOnGenerateContentStream(provider)
        .mockResolvedValueOnce(createMockStream([{ text: "   " }]))
        .mockResolvedValueOnce(createMockStream([{ text: "" }, { text: "\n" }]));

      await expect(
        provider.generateAnswerStream("Question", "Context"),
      ).rejects.toThrow("Gemini streaming did not return an answer");
    });

    it("throws default error when both models reject with non-Error values", async () => {
      const provider = new GeminiLlmProvider();
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      spyOnGenerateContentStream(provider)
        .mockRejectedValueOnce("string failure 1")
        .mockRejectedValueOnce({ code: 503 });

      await expect(
        provider.generateAnswerStream("Question", "Context"),
      ).rejects.toThrow("Gemini streaming did not return an answer");

      expect(warnSpy).toHaveBeenCalledTimes(2);
    });
  });
});
