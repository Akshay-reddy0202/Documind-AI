import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatHistoryTurn } from "../../llm/llm.provider.js";
import { QueryRewriterService } from "./query-rewriter.service.js";

interface GenerateContentParams {
  model: string;
  config: {
    maxOutputTokens: number;
    temperature: number;
  };
  contents: string;
}

interface GenerateContentResponse {
  text?: string;
}

interface QueryRewriterInternals {
  ai: {
    models: {
      generateContent: (
        params: GenerateContentParams,
      ) => Promise<GenerateContentResponse>;
    };
  };
}

function getInternals(service: QueryRewriterService): QueryRewriterInternals {
  return service as unknown as QueryRewriterInternals;
}

describe("QueryRewriterService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.skipIf(!process.env.GEMINI_API_KEY)("real Gemini API", () => {
    const service = new QueryRewriterService();

    const alphaCorpHistory: ChatHistoryTurn[] = [
      {
        role: "USER",
        content: "Tell me about the AlphaCorp outage [ISS-C1-101].",
      },
      {
        role: "ASSISTANT",
        content:
          "Incident [ISS-C1-101] for AlphaCorp involved a primary database connection pool exhaustion.",
      },
    ];

    it(
      "rewrites a pronoun follow-up into a standalone query referencing prior context",
      async () => {
        const result = await service.rewrite(
          "Was that database issue resolved?",
          alphaCorpHistory,
        );

        expect(result.trim().length).toBeGreaterThan(0);
        expect(result.toLowerCase()).toMatch(/alphacorp|iss-c1-101|database/);
      },
      30_000,
    );

    it(
      "preserves a standalone new-topic question without blending unrelated prior history",
      async () => {
        const standaloneQuestion =
          "What is the SLA response time for BetaTech billing portal outages?";
        const result = await service.rewrite(
          standaloneQuestion,
          alphaCorpHistory,
        );

        expect(result.trim().length).toBeGreaterThan(0);
        expect(result.toLowerCase()).toContain("betatech");
        expect(result.toLowerCase()).not.toContain("alphacorp");
        expect(result.toLowerCase()).not.toContain("iss-c1-101");
      },
      30_000,
    );
  });

  describe("fast bypasses", () => {
    const sampleHistory: ChatHistoryTurn[] = [
      { role: "USER", content: "What happened with AlphaCorp [ISS-C1-101]?" },
      { role: "ASSISTANT", content: "There was a database failover." },
    ];

    it("returns empty string for empty or whitespace-only questions without calling Gemini", async () => {
      const service = new QueryRewriterService();
      const spy = vi.spyOn(getInternals(service).ai.models, "generateContent");

      expect(await service.rewrite("", sampleHistory)).toBe("");
      expect(await service.rewrite("   \n ", sampleHistory)).toBe("");
      expect(spy).not.toHaveBeenCalled();
    });

    it("returns trimmed question when history is undefined or empty without calling Gemini", async () => {
      const service = new QueryRewriterService();
      const spy = vi.spyOn(getInternals(service).ai.models, "generateContent");

      expect(await service.rewrite("  Was it resolved?  ")).toBe(
        "Was it resolved?",
      );
      expect(await service.rewrite("  Was it resolved?  ", [])).toBe(
        "Was it resolved?",
      );
      expect(spy).not.toHaveBeenCalled();
    });

    it.each([
      "hello",
      "Hi!",
      "what's up?",
      "who are you",
      "what can you do",
    ])(
      "returns trimmed greeting %j even when history is non-empty without calling Gemini",
      async (greeting) => {
        const service = new QueryRewriterService();
        const spy = vi.spyOn(
          getInternals(service).ai.models,
          "generateContent",
        );

        expect(await service.rewrite(`  ${greeting}  `, sampleHistory)).toBe(
          greeting,
        );
        expect(spy).not.toHaveBeenCalled();
      },
    );
  });

  describe("mocked generateContent edge cases", () => {
    it("slices history to the last 4 messages and passes expected generation config", async () => {
      const service = new QueryRewriterService();
      const spy = vi
        .spyOn(getInternals(service).ai.models, "generateContent")
        .mockResolvedValue({ text: "AlphaCorp [ISS-C1-101] resolution status" });

      const history: ChatHistoryTurn[] = [
        { role: "USER", content: "OLD_MSG_1" },
        { role: "ASSISTANT", content: "OLD_MSG_2" },
        { role: "USER", content: "RECENT_MSG_3" },
        { role: "ASSISTANT", content: "RECENT_MSG_4" },
        { role: "USER", content: "RECENT_MSG_5" },
        { role: "ASSISTANT", content: "RECENT_MSG_6" },
      ];

      const result = await service.rewrite("Was it fixed?", history);

      expect(result).toBe("AlphaCorp [ISS-C1-101] resolution status");
      expect(spy).toHaveBeenCalledTimes(1);

      const callArg = spy.mock.calls[0]?.[0];
      expect(callArg?.model).toBe("gemini-3.5-flash-lite");
      expect(callArg?.config).toEqual({
        maxOutputTokens: 120,
        temperature: 0.1,
      });
      expect(callArg?.contents).not.toContain("OLD_MSG_1");
      expect(callArg?.contents).not.toContain("OLD_MSG_2");
      expect(callArg?.contents).toContain("User: RECENT_MSG_3");
      expect(callArg?.contents).toContain("Assistant: RECENT_MSG_4");
      expect(callArg?.contents).toContain("User: RECENT_MSG_5");
      expect(callArg?.contents).toContain("Assistant: RECENT_MSG_6");
    });

    it("strips surrounding quotes and Standalone Search Query prefix from response.text", async () => {
      const service = new QueryRewriterService();
      const history: ChatHistoryTurn[] = [
        { role: "USER", content: "Check AlphaCorp [ISS-C1-101]" },
      ];

      const spy = vi
        .spyOn(getInternals(service).ai.models, "generateContent")
        .mockResolvedValueOnce({
          text: '"Standalone Search Query: AlphaCorp [ISS-C1-101] root cause"',
        })
        .mockResolvedValueOnce({
          text: "'AlphaCorp [ISS-C1-101] timeline'",
        });

      expect(await service.rewrite("What caused it?", history)).toBe(
        "AlphaCorp [ISS-C1-101] root cause",
      );
      expect(await service.rewrite("When did it happen?", history)).toBe(
        "AlphaCorp [ISS-C1-101] timeline",
      );
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it("falls back to trimmed question when cleaned response is empty", async () => {
      const service = new QueryRewriterService();
      const history: ChatHistoryTurn[] = [
        { role: "USER", content: "Check AlphaCorp [ISS-C1-101]" },
      ];

      vi.spyOn(getInternals(service).ai.models, "generateContent")
        .mockResolvedValueOnce({ text: '"   "' })
        .mockResolvedValueOnce({ text: "" })
        .mockResolvedValueOnce({ text: "" });

      expect(await service.rewrite("  Was it resolved?  ", history)).toBe(
        "Was it resolved?",
      );
      expect(await service.rewrite("  Any updates?  ", history)).toBe(
        "Any updates?",
      );
    });

    it("falls back from gemini-3.5-flash-lite to gemini-2.5-flash on error or empty response", async () => {
      const service = new QueryRewriterService();
      const history: ChatHistoryTurn[] = [
        { role: "USER", content: "Check AlphaCorp [ISS-C1-101]" },
      ];
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const firstError = new Error("Rate limit exceeded");

      const genSpy = vi
        .spyOn(getInternals(service).ai.models, "generateContent")
        .mockRejectedValueOnce(firstError)
        .mockResolvedValueOnce({ text: "AlphaCorp [ISS-C1-101] from fallback" })
        .mockResolvedValueOnce({ text: "   " })
        .mockResolvedValueOnce({ text: "AlphaCorp [ISS-C1-101] after empty" });

      const afterError = await service.rewrite("Was it resolved?", history);
      expect(afterError).toBe("AlphaCorp [ISS-C1-101] from fallback");
      expect(warnSpy).toHaveBeenCalledWith(
        "Query rewriting failed on model gemini-3.5-flash-lite:",
        firstError,
      );
      expect(genSpy.mock.calls[0]?.[0].model).toBe("gemini-3.5-flash-lite");
      expect(genSpy.mock.calls[1]?.[0].model).toBe("gemini-2.5-flash");

      const afterEmpty = await service.rewrite("Who fixed it?", history);
      expect(afterEmpty).toBe("AlphaCorp [ISS-C1-101] after empty");
      expect(genSpy.mock.calls[2]?.[0].model).toBe("gemini-3.5-flash-lite");
      expect(genSpy.mock.calls[3]?.[0].model).toBe("gemini-2.5-flash");
    });

    it("returns trimmed question when all models fail", async () => {
      const service = new QueryRewriterService();
      const history: ChatHistoryTurn[] = [
        { role: "USER", content: "Check AlphaCorp [ISS-C1-101]" },
      ];
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      const genSpy = vi
        .spyOn(getInternals(service).ai.models, "generateContent")
        .mockRejectedValueOnce(new Error("Primary model down"))
        .mockRejectedValueOnce(new Error("Fallback model down"));

      const result = await service.rewrite("  Was it resolved?  ", history);

      expect(result).toBe("Was it resolved?");
      expect(genSpy).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledTimes(2);
    });
  });
});
