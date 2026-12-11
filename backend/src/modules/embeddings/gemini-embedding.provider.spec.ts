import "dotenv/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EmbeddingProvider } from "./embedding.provider.js";
import { GeminiEmbeddingProvider } from "./gemini-embedding.provider.js";

interface EmbedContentParams {
  model: string;
  contents: string;
}

interface EmbedContentResponse {
  embeddings?: Array<{
    values?: number[];
  }>;
}

interface ProviderWithInternalAi {
  ai: {
    models: {
      embedContent: (params: EmbedContentParams) => Promise<EmbedContentResponse>;
    };
  };
}

function getInternalAiModels(
  provider: GeminiEmbeddingProvider
): ProviderWithInternalAi["ai"]["models"] {
  return (provider as unknown as ProviderWithInternalAi).ai.models;
}

describe("GeminiEmbeddingProvider", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.skipIf(!process.env.GEMINI_API_KEY)(
    "EmbeddingProvider contract & live Gemini API",
    () => {
    it(
      "implements EmbeddingProvider and generates a finite numeric embedding from gemini-embedding-001",
      async () => {
        const provider: EmbeddingProvider = new GeminiEmbeddingProvider();
        expect(provider).toBeInstanceOf(GeminiEmbeddingProvider);
        expect(typeof provider.generateEmbedding).toBe("function");

        const embedding = await provider.generateEmbedding(
          "DocuMind AI helps users study uploaded documents."
        );

        expect(Array.isArray(embedding)).toBe(true);
        expect(embedding.length).toBeGreaterThan(0);
        expect(embedding).toHaveLength(3072);
        expect(
          embedding.every(
            (value) => typeof value === "number" && Number.isFinite(value)
          )
        ).toBe(true);
      },
      15_000
    );

    it(
      "produces non-identical embeddings for semantically distinct inputs",
      async () => {
        const provider = new GeminiEmbeddingProvider();

        const [firstEmbedding, secondEmbedding] = await Promise.all([
          provider.generateEmbedding(
            "Photosynthesis converts sunlight into chemical energy in plants."
          ),
          provider.generateEmbedding(
            "TCP/IP packet routing across distributed network switches."
          ),
        ]);

        expect(firstEmbedding.length).toBe(secondEmbedding.length);
        expect(firstEmbedding).not.toEqual(secondEmbedding);
      },
      15_000
    );
  });

  describe("input validation", () => {
    it("rejects an empty string without calling embedContent", async () => {
      const provider = new GeminiEmbeddingProvider();
      const embedSpy = vi.spyOn(getInternalAiModels(provider), "embedContent");

      await expect(provider.generateEmbedding("")).rejects.toThrowError(
        new Error("Text cannot be empty")
      );
      expect(embedSpy).not.toHaveBeenCalled();
    });

    it("rejects whitespace-only input without calling embedContent", async () => {
      const provider = new GeminiEmbeddingProvider();
      const embedSpy = vi.spyOn(getInternalAiModels(provider), "embedContent");

      await expect(provider.generateEmbedding("   \n\t ")).rejects.toThrowError(
        new Error("Text cannot be empty")
      );
      expect(embedSpy).not.toHaveBeenCalled();
    });
  });

  describe("response handling & error wrapping (mocked embedContent)", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("forwards model and contents to embedContent and returns response.embeddings[0].values", async () => {
      const provider = new GeminiEmbeddingProvider();
      const expectedValues = [0.125, -0.5, 0.875];
      const embedSpy = vi
        .spyOn(getInternalAiModels(provider), "embedContent")
        .mockResolvedValue({
          embeddings: [{ values: expectedValues }],
        });

      const result = await provider.generateEmbedding("sample study note");

      expect(embedSpy).toHaveBeenCalledTimes(1);
      expect(embedSpy).toHaveBeenCalledWith({
        model: "gemini-embedding-001",
        contents: "sample study note",
      });
      expect(result).toEqual(expectedValues);
    });

    it("throws a wrapped error with cause when response.embeddings is undefined", async () => {
      const provider = new GeminiEmbeddingProvider();
      vi.spyOn(getInternalAiModels(provider), "embedContent").mockResolvedValue(
        {}
      );

      let caught: unknown;
      try {
        await provider.generateEmbedding("missing embeddings field");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      const err = caught as Error;
      expect(err.message).toBe(
        "Failed to generate embedding: Gemini did not return an embedding"
      );
      expect(err.cause).toBeInstanceOf(Error);
      expect((err.cause as Error).message).toBe(
        "Gemini did not return an embedding"
      );
    });

    it("throws a wrapped error with cause when response.embeddings is empty", async () => {
      const provider = new GeminiEmbeddingProvider();
      vi.spyOn(getInternalAiModels(provider), "embedContent").mockResolvedValue(
        {
          embeddings: [],
        }
      );

      let caught: unknown;
      try {
        await provider.generateEmbedding("empty embeddings array");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      const err = caught as Error;
      expect(err.message).toBe(
        "Failed to generate embedding: Gemini did not return an embedding"
      );
      expect(err.cause).toBeInstanceOf(Error);
      expect((err.cause as Error).message).toBe(
        "Gemini did not return an embedding"
      );
    });

    it("throws a wrapped error with cause when response.embeddings[0].values is empty", async () => {
      const provider = new GeminiEmbeddingProvider();
      vi.spyOn(getInternalAiModels(provider), "embedContent").mockResolvedValue(
        {
          embeddings: [{ values: [] }],
        }
      );

      let caught: unknown;
      try {
        await provider.generateEmbedding("empty values array");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      const err = caught as Error;
      expect(err.message).toBe(
        "Failed to generate embedding: Gemini did not return an embedding"
      );
      expect(err.cause).toBeInstanceOf(Error);
      expect((err.cause as Error).message).toBe(
        "Gemini did not return an embedding"
      );
    });

    it("throws a wrapped error with cause when response.embeddings[0].values is undefined", async () => {
      const provider = new GeminiEmbeddingProvider();
      vi.spyOn(getInternalAiModels(provider), "embedContent").mockResolvedValue(
        {
          embeddings: [{}],
        }
      );

      let caught: unknown;
      try {
        await provider.generateEmbedding("missing values array");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      const err = caught as Error;
      expect(err.message).toBe(
        "Failed to generate embedding: Gemini did not return an embedding"
      );
      expect(err.cause).toBeInstanceOf(Error);
      expect((err.cause as Error).message).toBe(
        "Gemini did not return an embedding"
      );
    });

    it("wraps an Error rejection with message and original error as cause", async () => {
      const provider = new GeminiEmbeddingProvider();
      const originalError = new Error("quota exceeded");
      vi.spyOn(getInternalAiModels(provider), "embedContent").mockRejectedValue(
        originalError
      );

      let caught: unknown;
      try {
        await provider.generateEmbedding("trigger api error");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      const err = caught as Error;
      expect(err.message).toBe("Failed to generate embedding: quota exceeded");
      expect(err.cause).toBe(originalError);
    });

    it("wraps a non-Error string rejection with generic message and original value as cause", async () => {
      const provider = new GeminiEmbeddingProvider();
      const nonError = "network timeout";
      vi.spyOn(getInternalAiModels(provider), "embedContent").mockRejectedValue(
        nonError
      );

      let caught: unknown;
      try {
        await provider.generateEmbedding("trigger string rejection");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      const err = caught as Error;
      expect(err.message).toBe("Failed to generate embedding");
      expect(err.cause).toBe(nonError);
    });

    it("wraps a non-Error plain object rejection with generic message and original value as cause", async () => {
      const provider = new GeminiEmbeddingProvider();
      const nonError = { status: 503, detail: "Service Unavailable" };
      vi.spyOn(getInternalAiModels(provider), "embedContent").mockRejectedValue(
        nonError
      );

      let caught: unknown;
      try {
        await provider.generateEmbedding("trigger object rejection");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      const err = caught as Error;
      expect(err.message).toBe("Failed to generate embedding");
      expect(err.cause).toBe(nonError);
    });
  });
});
