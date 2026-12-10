import "dotenv/config";
import { GeminiLlmProvider } from "../modules/llm/gemini-llm.provider.js";
import { RagService } from "../modules/rag/rag.service.js";
import { QueryRewriterService } from "../modules/rag/services/query-rewriter.service.js";
import type { IssueRetrievalService } from "../modules/rag/services/issue-retrieval.service.js";
import type { RetrievalService } from "../modules/retrieval/retrieval.service.js";
import { GOLDEN_EVAL_DATASET } from "./rag-eval.dataset.js";
import type { EvalCase, EvalCaseResult, FailureStage } from "./rag-eval.types.js";

const isLiveMode = process.argv.includes("--live");
const isVerbose =
  process.argv.includes("--verbose") || process.argv.includes("--trace");

function getRequestedCaseFilter(argv: string[]): string | undefined {
  const args = argv.slice(2);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--id=")) {
      return arg.slice("--id=".length).trim() || undefined;
    }
    if (arg === "--id" && args[i + 1]) {
      return args[i + 1].trim() || undefined;
    }
    if (!arg.startsWith("-")) {
      return arg.trim() || undefined;
    }
  }

  return undefined;
}

function evaluateCaseOutput(
  evalCase: EvalCase,
  output: {
    answer: string;
    searchQuery?: string;
    retrievedDocumentIds: string[];
    retrievedIssueCodes: string[];
  },
): { passed: boolean; stage: FailureStage; reasons: string[] } {
  const reasons: string[] = [];
  let stage: FailureStage = "passed";

  const markStage = (nextStage: FailureStage) => {
    if (stage === "passed") {
      stage = nextStage;
    }
  };

  // Stage 1: Query Rewriter checks
  if (evalCase.rewrittenQueryMustMatch && output.searchQuery !== undefined) {
    for (const pattern of evalCase.rewrittenQueryMustMatch) {
      if (!pattern.test(output.searchQuery)) {
        markStage("query_rewriter");
        reasons.push(
          `searchQuery "${output.searchQuery}" did not match ${pattern}`,
        );
      }
    }
  }

  if (evalCase.rewrittenQueryMustNotMatch && output.searchQuery !== undefined) {
    for (const pattern of evalCase.rewrittenQueryMustNotMatch) {
      if (pattern.test(output.searchQuery)) {
        markStage("query_rewriter");
        reasons.push(
          `searchQuery "${output.searchQuery}" unexpectedly matched ${pattern}`,
        );
      }
    }
  }

  // Stage 2: Retrieval checks (primarily meaningful in --live mode)
  if (evalCase.expectedDocumentIds) {
    for (const docId of evalCase.expectedDocumentIds) {
      if (!output.retrievedDocumentIds.includes(docId)) {
        markStage("retrieval");
        reasons.push(`Expected documentId "${docId}" was not retrieved`);
      }
    }
  }

  if (evalCase.expectedIssueCodes) {
    for (const code of evalCase.expectedIssueCodes) {
      if (!output.retrievedIssueCodes.includes(code)) {
        markStage("retrieval");
        reasons.push(`Expected issueCode "${code}" was not retrieved`);
      }
    }
  }

  // Stage 3: LLM answer checks
  if (
    evalCase.minAnswerLength !== undefined &&
    output.answer.trim().length < evalCase.minAnswerLength
  ) {
    markStage("llm");
    reasons.push(
      `Answer length ${output.answer.trim().length} < minimum ${evalCase.minAnswerLength}`,
    );
  }

  if (evalCase.requiredPatterns) {
    for (const pattern of evalCase.requiredPatterns) {
      if (!pattern.test(output.answer)) {
        markStage("llm");
        reasons.push(`Answer did not match required pattern ${pattern}`);
      }
    }
  }

  if (evalCase.forbiddenPatterns) {
    for (const pattern of evalCase.forbiddenPatterns) {
      if (pattern.test(output.answer)) {
        markStage("llm");
        reasons.push(`Answer matched forbidden pattern ${pattern}`);
      }
    }
  }

  return {
    passed: reasons.length === 0,
    stage,
    reasons,
  };
}

async function runEvalCase(
  evalCase: EvalCase,
): Promise<EvalCaseResult & { llmContext?: string }> {
  const startedAt = Date.now();
  let capturedContext: string | undefined;

  try {
    let serviceToRun: RagService;

    if (isLiveMode) {
      const { ragService } = await import("../modules/rag/rag.factory.js");
      serviceToRun = ragService;
    } else {
      const fixtureRetrievalService = {
        retrieve: async () => evalCase.fixtureChunks ?? [],
      } as unknown as RetrievalService;

      const fixtureIssueRetrievalService = {
        retrieveRelevantIssues: async () => evalCase.fixtureIssues ?? [],
      } as unknown as IssueRetrievalService;

      const baseLlm = new GeminiLlmProvider();
      const tracedLlm: GeminiLlmProvider = {
        ...baseLlm,
        generateAnswer: async (q, ctx, hist) => {
          capturedContext = ctx;
          return baseLlm.generateAnswer(q, ctx, hist);
        },
        generateAnswerStream: async (q, ctx, hist, onToken) => {
          capturedContext = ctx;
          return baseLlm.generateAnswerStream(q, ctx, hist, onToken);
        },
      } as GeminiLlmProvider;

      serviceToRun = new RagService(
        fixtureRetrievalService,
        tracedLlm,
        fixtureIssueRetrievalService,
        new QueryRewriterService(),
      );
    }

    const result = await serviceToRun.answerQuestion(
      evalCase.question,
      evalCase.history,
    );

    const retrievedDocumentIds = Array.from(
      new Set(result.sources.map((s) => s.documentId)),
    );
    const retrievedIssueCodes = result.relatedIssues.map((i) => i.issueCode);

    const evaluation = evaluateCaseOutput(evalCase, {
      answer: result.answer,
      searchQuery: result.searchQuery,
      retrievedDocumentIds,
      retrievedIssueCodes,
    });

    return {
      id: evalCase.id,
      category: evalCase.category,
      passed: evaluation.passed,
      stage: evaluation.stage,
      reasons: evaluation.reasons,
      durationMs: Date.now() - startedAt,
      searchQuery: result.searchQuery,
      retrievedDocumentIds,
      retrievedIssueCodes,
      llmContext: capturedContext,
      answer: result.answer,
    };
  } catch (error) {
    return {
      id: evalCase.id,
      category: evalCase.category,
      passed: false,
      stage: "error",
      reasons: [error instanceof Error ? error.message : String(error)],
      durationMs: Date.now() - startedAt,
      retrievedDocumentIds: [],
      retrievedIssueCodes: [],
      answer: "",
    };
  }
}

async function main(): Promise<void> {
  const caseFilter = getRequestedCaseFilter(process.argv);
  const casesToRun = caseFilter
    ? GOLDEN_EVAL_DATASET.filter(
        (c) => c.id === caseFilter || c.id.startsWith(caseFilter),
      )
    : GOLDEN_EVAL_DATASET;

  if (casesToRun.length === 0) {
    console.error(`No eval case matched "${caseFilter}".`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `Running DocuMind AI Level-1 Golden Evals (${casesToRun.length} case${casesToRun.length === 1 ? "" : "s"}, mode=${isLiveMode ? "live-db-rag" : "fixture-real-gemini"})...\n`,
  );

  const results: EvalCaseResult[] = [];

  for (const evalCase of casesToRun) {
    const result = await runEvalCase(evalCase);
    results.push(result);

    const badge = result.passed ? "PASS" : `FAIL [${result.stage}]`;
    console.log(
      `[${badge}] ${result.id} (${result.category}) - ${result.durationMs}ms`,
    );

    if (isVerbose) {
      console.log(`  Question: ${evalCase.question}`);
      if (evalCase.history && evalCase.history.length > 0) {
        console.log(`  History: ${JSON.stringify(evalCase.history)}`);
      }
      console.log(`  Rewriter Output (searchQuery): ${result.searchQuery ?? "(none)"}`);
      console.log(
        `  Retrieved Doc IDs: ${result.retrievedDocumentIds.join(", ") || "(none)"}`,
      );
      console.log(
        `  Retrieved Issue Codes: ${result.retrievedIssueCodes.join(", ") || "(none)"}`,
      );
      if (result.llmContext !== undefined) {
        console.log(`  --- Context Sent to LLM ---\n${result.llmContext}\n  ---------------------------`);
      }
      console.log(`  --- Full LLM Answer ---\n${result.answer}\n  -----------------------`);
      for (const reason of result.reasons) {
        console.log(`  Reason: ${reason}`);
      }
    } else if (!result.passed) {
      console.log(`  Question: ${evalCase.question}`);
      if (result.searchQuery) {
        console.log(`  SearchQuery: ${result.searchQuery}`);
      }
      for (const reason of result.reasons) {
        console.log(`  Reason: ${reason}`);
      }
      console.log(
        `  Answer preview: ${result.answer.replace(/\s+/g, " ").slice(0, 180)}`,
      );
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  const totalCount = results.length;
  const passRate = ((passedCount / totalCount) * 100).toFixed(1);

  console.log("\n=== Eval Summary ===");
  console.log(`Passed: ${passedCount}/${totalCount} (${passRate}%)`);

  const stageCounts = results.reduce<Record<string, number>>((acc, item) => {
    if (!item.passed) {
      acc[item.stage] = (acc[item.stage] ?? 0) + 1;
    }
    return acc;
  }, {});

  if (Object.keys(stageCounts).length > 0) {
    console.log("Failures by stage:", stageCounts);
    process.exitCode = 1;
  }
}

void main();
