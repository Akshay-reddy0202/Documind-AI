import type { ChatHistoryTurn } from "../modules/llm/llm.provider.js";
import type { IssueListItem } from "../modules/issues/types/index.js";
import type { FusedChunk } from "../modules/retrieval/retrieval.types.js";

export type EvalCategory =
  | "grounding_citations"
  | "multi_turn_memory"
  | "chronological_integrity"
  | "missing_evidence"
  | "normal_documents"
  | "greeting_and_edge";

export type FailureStage =
  | "passed"
  | "query_rewriter"
  | "retrieval"
  | "llm"
  | "error";

export interface EvalCase {
  id: string;
  category: EvalCategory;
  description: string;
  question: string;
  history?: ChatHistoryTurn[];
  fixtureChunks?: FusedChunk[];
  fixtureIssues?: IssueListItem[];
  rewrittenQueryMustMatch?: RegExp[];
  rewrittenQueryMustNotMatch?: RegExp[];
  expectedDocumentIds?: string[];
  expectedIssueCodes?: string[];
  requiredPatterns?: RegExp[];
  forbiddenPatterns?: RegExp[];
  minAnswerLength?: number;
}

export interface EvalCaseResult {
  id: string;
  category: EvalCategory;
  passed: boolean;
  stage: FailureStage;
  reasons: string[];
  durationMs: number;
  searchQuery?: string;
  retrievedDocumentIds: string[];
  retrievedIssueCodes: string[];
  answer: string;
}
