import { configDefaults, coverageConfigDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    passWithNoTests: true,
    exclude: [
      ...configDefaults.exclude,
      "**/dist/**",
      // Legacy manual `tsx` scripts (call `process.exit()` and hit live DB/Gemini)
      "src/modules/chat/chat-stream.test.ts",
      "src/modules/chunking/chunking.test.ts",
      "src/modules/documents/services/report-extraction.service.test.ts",
      "src/modules/embeddings/gemini-embedding.provider.test.ts",
      "src/modules/issues/services/issues.service.test.ts",
      "src/modules/rag/rag.test.ts",
      "src/modules/rag/services/query-rewriter.service.test.ts",
      "src/modules/retrieval/retrieval.test.ts",
      "src/modules/retrieval/rrf.test.ts",
    ],
    coverage: {
      provider: "v8",
      exclude: [...coverageConfigDefaults.exclude, "src/generated/**"],
    },
  },
});
