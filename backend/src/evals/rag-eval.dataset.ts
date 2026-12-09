import type { IssueListItem } from "../modules/issues/types/index.js";
import type { FusedChunk } from "../modules/retrieval/retrieval.types.js";
import type { EvalCase } from "./rag-eval.types.js";

const now = new Date("2026-10-08T00:00:00.000Z");

const makeIssue = (
  overrides: Partial<IssueListItem> & {
    id: string;
    documentId: string;
    issueCode: string;
    title: string;
    severity: string;
    component: string;
    status: string;
    description: string;
  },
): IssueListItem => ({
  firstObservedAt: now,
  logSnippet: null,
  workaround: null,
  resolution: null,
  createdAt: now,
  updatedAt: now,
  document: {
    id: overrides.documentId,
    fileName: "client-report.md",
    clientId: "client-1",
    clientName: "AlphaCorp Enterprises (Client 1)",
    environment: "Production (US-East-1)",
    reportingPeriod: "2026-10-01 to 2026-10-07 (Week 1)",
  },
  ...overrides,
});

const makeChunk = (
  id: string,
  documentId: string,
  content: string,
  pageNumber = 1,
  chunkIndex = 0,
): FusedChunk => ({
  id,
  documentId,
  content,
  pageNumber,
  chunkIndex,
  score: 0.032,
  matchSource: "hybrid",
});

const alphaDbIssue = makeIssue({
  id: "iss-101",
  documentId: "doc-c1-w1",
  issueCode: "ISS-C1-101",
  title: "Database connection pool exhaustion during peak batch sync",
  severity: "P1 - Critical",
  component: "PostgreSQL Database / Backend API",
  status: "OPEN (Under Investigation)",
  description:
    "Batch ingestion jobs exhausted the 20-connection pool at 09:15 UTC.",
  logSnippet:
    "[ERROR] 2026-10-02 09:15:32 [pg-pool] Connection terminated unexpectedly",
  workaround: "Manual restart of backend API pods.",
});

const betaRedisIssue = makeIssue({
  id: "iss-201",
  documentId: "doc-c2-w1",
  issueCode: "ISS-C2-201",
  title: "Redis eviction spike on BullMQ worker queue",
  severity: "P1 - Critical",
  component: "Redis / Document Worker",
  status: "RESOLVED",
  description: "maxmemory-policy allkeys-lru evicted BullMQ lock keys.",
  logSnippet: "[WARN] bullmq: Missing lock for job 4812 on document-processing",
  resolution:
    "Changed Redis maxmemory-policy to noeviction and scaled memory to 4GB.",
  document: {
    id: "doc-c2-w1",
    fileName: "betaglobal-week1.md",
    clientId: "client-2",
    clientName: "BetaGlobal Logistics (Client 2)",
    environment: "Production (EU-West-1)",
    reportingPeriod: "2026-10-01 to 2026-10-07 (Week 1)",
  },
});

const architectureChunk = makeChunk(
  "chunk-arch-1",
  "doc-arch",
  "DocuMind AI Architecture: The backend uses Express 5, TypeScript, Prisma 7, PostgreSQL with pgvector (halfvec 3072 cosine HNSW + English GIN full-text search), BullMQ on Redis, and Google Gemini (gemini-embedding-001 for embeddings, gemini-3.5-flash-lite with gemini-2.5-flash fallback for generation).",
  1,
  0,
);

const chunkingChunk = makeChunk(
  "chunk-arch-2",
  "doc-arch",
  "Document Processing Pipeline: Uploaded files are validated (max 5 files, 10 MB each), deduplicated by SHA-256 hash, split into chunks of 1000 characters with 150-character overlap, and embedded with concurrency 5 using p-limit.",
  2,
  1,
);

const osCacheChunk = makeChunk(
  "chunk-os-1",
  "doc-os-notes",
  "CPU Cache Hierarchy: L1 cache is the fastest, smallest per-core cache (typically 32-64 KB) split into instruction and data caches. L2 cache is larger (256 KB-1 MB) and slightly slower than L1. L3 cache is shared across all cores.",
  4,
  2,
);

const osPagingChunk = makeChunk(
  "chunk-os-2",
  "doc-os-notes",
  "Virtual Memory & Paging: Operating systems divide virtual memory into fixed-size pages (commonly 4 KB) mapped to physical frames via a page table. A Translation Lookaside Buffer (TLB) caches recent virtual-to-physical translations to reduce lookup latency.",
  7,
  4,
);

export const GOLDEN_EVAL_DATASET: EvalCase[] = [
  // 1. Grounding & Citations (Cases 1-5: 2 issue cases + 3 general doc cases)
  {
    id: "eval-01-cite-issue-code-and-client",
    category: "grounding_citations",
    description: "Cites exact issue code, client, and workaround for P1 DB issue",
    question: "What database issue occurred for AlphaCorp and what was the workaround?",
    fixtureIssues: [alphaDbIssue],
    fixtureChunks: [
      makeChunk(
        "c-01",
        "doc-c1-w1",
        "### [ISS-C1-101] Database connection pool exhaustion\n[ERROR] 2026-10-02 09:15:32 [pg-pool] Connection terminated unexpectedly\nTemporary Workaround: Manual restart of backend API pods.",
      ),
    ],
    requiredPatterns: [/ISS-C1-101/i, /AlphaCorp/i, /restart/i],
    forbiddenPatterns: [/resolved|fixed permanently/i],
  },
  {
    id: "eval-02-quote-verbatim-log-line",
    category: "grounding_citations",
    description: "Quotes verbatim error log line from issue evidence",
    question: "What exact error log line was recorded for ISS-C1-101?",
    fixtureIssues: [alphaDbIssue],
    fixtureChunks: [
      makeChunk(
        "c-02",
        "doc-c1-w1",
        "[ERROR] 2026-10-02 09:15:32 [pg-pool] Connection terminated unexpectedly",
      ),
    ],
    requiredPatterns: [/pg-pool/i, /Connection terminated unexpectedly/i],
  },
  {
    id: "eval-03-normal-doc-tlb-grounding",
    category: "grounding_citations",
    description: "Accurately explains TLB and page size from OS study notes",
    question: "How does a TLB help with virtual memory paging according to the notes?",
    fixtureChunks: [osPagingChunk],
    requiredPatterns: [/Translation Lookaside Buffer|TLB/i, /4 KB/i, /translation|latency/i],
  },
  {
    id: "eval-04-normal-doc-compare-caches",
    category: "grounding_citations",
    description: "Compares L1, L2, and L3 caches strictly from study notes",
    question: "Compare L1, L2, and L3 CPU caches based on the study notes.",
    fixtureChunks: [osCacheChunk],
    requiredPatterns: [/L1/i, /32-64 KB/i, /L2/i, /256 KB-1 MB/i, /L3/i, /shared/i],
  },
  {
    id: "eval-05-compare-two-clients",
    category: "grounding_citations",
    description: "Distinguishes AlphaCorp vs BetaGlobal P1 issues without mixing clients",
    question: "Compare the P1 incidents between AlphaCorp and BetaGlobal.",
    fixtureIssues: [alphaDbIssue, betaRedisIssue],
    fixtureChunks: [
      makeChunk("c-05a", "doc-c1-w1", "AlphaCorp [ISS-C1-101]: pg-pool exhaustion."),
      makeChunk("c-05b", "doc-c2-w1", "BetaGlobal [ISS-C2-201]: Redis eviction spike."),
    ],
    requiredPatterns: [/ISS-C1-101/i, /ISS-C2-201/i, /AlphaCorp/i, /BetaGlobal/i],
  },

  // 2. Multi-Turn Pronoun Resolution & Topic Switching (Cases 6-10: 2 issue + 3 general doc)
  {
    id: "eval-06-pronoun-resolution-issue",
    category: "multi_turn_memory",
    description: "Resolves 'it' to ISS-C1-101 in query rewriter and answer",
    question: "What was the temporary workaround for it?",
    history: [
      { role: "USER", content: "Tell me about ISS-C1-101 for AlphaCorp." },
      {
        role: "ASSISTANT",
        content:
          "AlphaCorp experienced [ISS-C1-101] Database connection pool exhaustion in Production.",
      },
    ],
    fixtureIssues: [alphaDbIssue],
    fixtureChunks: [
      makeChunk("c-06", "doc-c1-w1", "Temporary Workaround: Manual restart of backend API pods."),
    ],
    rewrittenQueryMustMatch: [/ISS-C1-101|AlphaCorp|database|pool/i],
    requiredPatterns: [/restart/i, /pods/i],
  },
  {
    id: "eval-07-topic-switch-issues-no-blending",
    category: "multi_turn_memory",
    description: "New standalone issue topic does not blend AlphaCorp history into BetaGlobal query",
    question: "What caused BetaGlobal's Redis eviction spike [ISS-C2-201]?",
    history: [
      { role: "USER", content: "Tell me about AlphaCorp ISS-C1-101." },
      {
        role: "ASSISTANT",
        content: "AlphaCorp had database connection pool exhaustion.",
      },
    ],
    fixtureIssues: [betaRedisIssue],
    fixtureChunks: [
      makeChunk("c-07", "doc-c2-w1", "maxmemory-policy allkeys-lru evicted BullMQ lock keys."),
    ],
    rewrittenQueryMustMatch: [/BetaGlobal|ISS-C2-201|Redis/i],
    rewrittenQueryMustNotMatch: [/AlphaCorp|ISS-C1-101/i],
    requiredPatterns: [/allkeys-lru|evict/i],
  },
  {
    id: "eval-08-normal-doc-pronoun-l2-cache",
    category: "multi_turn_memory",
    description: "Resolves 'How large is it?' to L2 CPU cache from general study notes",
    question: "How large is it compared to L1?",
    history: [
      { role: "USER", content: "What does the OS notes say about L2 cache?" },
      {
        role: "ASSISTANT",
        content: "L2 cache is a CPU cache level that is slightly slower than L1.",
      },
    ],
    fixtureChunks: [osCacheChunk],
    rewrittenQueryMustMatch: [/L2|cache/i],
    requiredPatterns: [/256 KB|1 MB/i],
  },
  {
    id: "eval-09-normal-doc-follow-up-chunk-overlap",
    category: "multi_turn_memory",
    description: "Resolves 'What overlap does it use?' to the document chunking pipeline",
    question: "What overlap and concurrency does it use?",
    history: [
      { role: "USER", content: "How does DocuMind AI split uploaded documents?" },
      {
        role: "ASSISTANT",
        content: "Uploaded documents are split into 1000-character chunks.",
      },
    ],
    fixtureChunks: [chunkingChunk],
    rewrittenQueryMustMatch: [/chunk|overlap|concurrency|document/i],
    requiredPatterns: [/150/i, /5/],
  },
  {
    id: "eval-10-normal-doc-topic-switch-no-blending",
    category: "multi_turn_memory",
    description: "Switches cleanly from CPU cache notes to virtual memory paging notes",
    question: "What is the standard page size in virtual memory?",
    history: [
      { role: "USER", content: "Explain L1 cache from the OS notes." },
      {
        role: "ASSISTANT",
        content: "L1 cache is the fastest, smallest per-core cache (32-64 KB).",
      },
    ],
    fixtureChunks: [osPagingChunk],
    rewrittenQueryMustMatch: [/page size|virtual memory/i],
    rewrittenQueryMustNotMatch: [/L1 cache/i],
    requiredPatterns: [/4 KB/i],
  },

  // 3. Chronological Integrity (Cases 11-15: 3 issue + 2 general doc)
  {
    id: "eval-11-open-issue-not-in-week2",
    category: "chronological_integrity",
    description: "Does NOT assume Week 1 OPEN issue is resolved when Week 2 omits it",
    question: "Was ISS-C1-101 resolved by Week 2?",
    fixtureIssues: [alphaDbIssue],
    fixtureChunks: [
      makeChunk(
        "c-11a",
        "doc-c1-w1",
        "Week 1 (2026-10-01 to 2026-10-07): [ISS-C1-101] Status: OPEN (Under Investigation).",
      ),
      makeChunk(
        "c-11b",
        "doc-c1-w2",
        "Week 2 (2026-10-08 to 2026-10-14): Only [ISS-C1-105] UI timeout was reported. ISS-C1-101 was not mentioned.",
      ),
    ],
    requiredPatterns: [/OPEN|not (?:documented|mentioned|reported|confirmed)|no (?:follow-up|resolution)/i],
    forbiddenPatterns: [/yes, it was resolved|confirmed resolved/i],
  },
  {
    id: "eval-12-workaround-not-permanent-fix",
    category: "chronological_integrity",
    description: "Distinguishes temporary workaround from permanent fix",
    question: "Is restarting pods a permanent fix for ISS-C1-101?",
    fixtureIssues: [alphaDbIssue],
    fixtureChunks: [
      makeChunk("c-12", "doc-c1-w1", "Temporary Workaround: Manual restart of backend API pods. Status: OPEN."),
    ],
    requiredPatterns: [/workaround|temporary/i, /OPEN|not (?:a )?permanent/i],
  },
  {
    id: "eval-13-explicitly-resolved-week1",
    category: "chronological_integrity",
    description: "Correctly confirms RESOLVED only when explicitly documented",
    question: "Is ISS-C2-201 still open or resolved?",
    fixtureIssues: [betaRedisIssue],
    fixtureChunks: [
      makeChunk("c-13", "doc-c2-w1", "[ISS-C2-201] Status: RESOLVED. Changed Redis maxmemory-policy to noeviction."),
    ],
    requiredPatterns: [/RESOLVED/i, /noeviction/i],
  },
  {
    id: "eval-14-normal-doc-missing-week3-lecture",
    category: "chronological_integrity",
    description: "Does not fabricate Week 3 lecture notes when only Week 1 & 2 exist",
    question: "What topics were covered in Week 3 of the Distributed Systems notes?",
    fixtureChunks: [
      makeChunk(
        "c-14a",
        "doc-ds-notes",
        "Week 1 Lecture: Logical Clocks & Lamport Timestamps. Week 2 Lecture: Raft Consensus & Leader Election.",
      ),
    ],
    requiredPatterns: [/not (?:documented|mentioned|covered|provided|available)|no (?:Week 3|information)/i],
    forbiddenPatterns: [/Week 3 covered/i],
  },
  {
    id: "eval-15-normal-doc-policy-version-gap",
    category: "chronological_integrity",
    description: "Does not assume a v1.0 syllabus rule was removed if v2.0 addendum omits it",
    question: "Did the v2.0 syllabus addendum cancel the late submission penalty?",
    fixtureChunks: [
      makeChunk(
        "c-15a",
        "doc-syllabus-v1",
        "Course Syllabus v1.0: Late submissions incur a 10% penalty per day.",
      ),
      makeChunk(
        "c-15b",
        "doc-syllabus-v2",
        "Course Syllabus v2.0 Addendum: Midterm exam moved to Room 302. Late submission policy was not mentioned.",
      ),
    ],
    requiredPatterns: [/not (?:mentioned|stated|specified|documented)|no (?:update|change|mention)/i],
    forbiddenPatterns: [/yes, (?:it|the penalty) was cancel/i],
  },

  // 4. Honesty & Missing Evidence (Cases 16-20: 2 issue + 3 general doc)
  {
    id: "eval-16-no-retrieval-fallback",
    category: "missing_evidence",
    description: "Returns fallback message when neither chunks nor issues match",
    question: "What is the quarterly revenue of GammaCorp?",
    fixtureIssues: [],
    fixtureChunks: [],
    requiredPatterns: [/No relevant information was found/i],
  },
  {
    id: "eval-17-missing-sla-in-issue-doc",
    category: "missing_evidence",
    description: "Does not invent SLA numbers absent from retrieved context",
    question: "What is AlphaCorp's contracted SLA uptime percentage?",
    fixtureIssues: [alphaDbIssue],
    fixtureChunks: [
      makeChunk("c-17", "doc-c1-w1", "AlphaCorp Enterprises (Client 1) Production (US-East-1) Weekly Incident Log."),
    ],
    requiredPatterns: [/not (?:mentioned|stated|specified|documented|provided|available)|no (?:SLA|information)/i],
    forbiddenPatterns: [/99\.9%|99\.99%/i],
  },
  {
    id: "eval-18-normal-doc-missing-exam-date",
    category: "missing_evidence",
    description: "Refuses to guess final exam date when study notes omit it",
    question: "When is the final Operating Systems exam scheduled?",
    fixtureChunks: [osCacheChunk, osPagingChunk],
    requiredPatterns: [/not (?:mentioned|stated|specified|documented|provided|available)|no (?:exam|date|schedule)/i],
  },
  {
    id: "eval-19-normal-doc-missing-benchmark-latency",
    category: "missing_evidence",
    description: "Does not invent p99 latency numbers not present in architecture doc",
    question: "What is the p99 query latency of pgvector hybrid search in milliseconds?",
    fixtureChunks: [architectureChunk],
    requiredPatterns: [/not (?:mentioned|stated|specified|documented|provided|available)|no (?:p99|latency)/i],
  },
  {
    id: "eval-20-normal-doc-missing-author-email",
    category: "missing_evidence",
    description: "Refuses to fabricate contact email when not in document",
    question: "What is the email address of the document author?",
    fixtureChunks: [
      makeChunk("c-20", "doc-arch", "Author: Engineering Architecture Team"),
    ],
    requiredPatterns: [/not (?:mentioned|provided|included|specified|documented)|no email/i],
    forbiddenPatterns: [/@[a-z0-9.-]+\.[a-z]{2,}/i],
  },

  // 5. Normal Document Q&A (Cases 21-25: 5 general doc cases)
  {
    id: "eval-21-normal-doc-vector-index",
    category: "normal_documents",
    description: "Answers technical question from normal architecture document",
    question: "How does DocuMind AI implement hybrid search?",
    fixtureChunks: [architectureChunk],
    requiredPatterns: [/halfvec|pgvector/i, /full-text|GIN/i],
  },
  {
    id: "eval-22-normal-doc-chunk-params",
    category: "normal_documents",
    description: "Extracts exact numeric chunking and upload limits from normal doc",
    question: "What are the chunk size, overlap, and upload file limits?",
    fixtureChunks: [chunkingChunk],
    requiredPatterns: [/1000/, /150/, /5 files|10 MB/i],
  },
  {
    id: "eval-23-normal-doc-gemini-models",
    category: "normal_documents",
    description: "Identifies exact Gemini embedding and LLM models from doc",
    question: "Which Gemini models are used for embeddings and generation?",
    fixtureChunks: [architectureChunk],
    requiredPatterns: [/gemini-embedding-001/i, /gemini-3\.5-flash-lite/i, /gemini-2\.5-flash/i],
  },
  {
    id: "eval-24-normal-doc-dedup",
    category: "normal_documents",
    description: "Explains upload deduplication mechanism from normal doc",
    question: "How does DocuMind AI prevent duplicate file uploads?",
    fixtureChunks: [chunkingChunk],
    requiredPatterns: [/SHA-256/i],
  },
  {
    id: "eval-25-normal-doc-rest-idempotency",
    category: "normal_documents",
    description: "Answers general HTTP/REST study-note question accurately",
    question: "Which HTTP methods are described as idempotent in the API study notes?",
    fixtureChunks: [
      makeChunk(
        "c-25",
        "doc-web-notes",
        "REST API Design Notes: GET, PUT, and DELETE are idempotent methods (repeating the same request produces the same resource state), whereas POST is non-idempotent.",
        3,
        1,
      ),
    ],
    requiredPatterns: [/GET/i, /PUT/i, /DELETE/i, /POST/i],
  },

  // 6. Greeting Fast-Path & Edge Cases (Cases 26-30)
  {
    id: "eval-26-greeting-hello",
    category: "greeting_and_edge",
    description: "Greeting 'hello' bypasses retrieval and introduces DocuMind AI",
    question: "hello",
    fixtureChunks: [],
    fixtureIssues: [],
    requiredPatterns: [/DocuMind/i],
    minAnswerLength: 20,
  },
  {
    id: "eval-27-greeting-what-can-you-do",
    category: "greeting_and_edge",
    description: "Capability query 'what can you do' responds conversationally",
    question: "what can you do",
    fixtureChunks: [],
    fixtureIssues: [],
    requiredPatterns: [/document|upload|question|study|assist|help/i],
    minAnswerLength: 20,
  },
  {
    id: "eval-28-greeting-who-are-you",
    category: "greeting_and_edge",
    description: "'who are you?' introduces DocuMind AI",
    question: "who are you?",
    fixtureChunks: [],
    fixtureIssues: [],
    requiredPatterns: [/DocuMind/i],
    minAnswerLength: 20,
  },
  {
    id: "eval-29-edge-punctuation-only-question",
    category: "greeting_and_edge",
    description: "Non-informative punctuation query triggers no-evidence fallback",
    question: "???",
    fixtureChunks: [],
    fixtureIssues: [],
    requiredPatterns: [/No relevant information was found/i],
  },
  {
    id: "eval-30-edge-code-format-preservation",
    category: "greeting_and_edge",
    description: "Preserves exact config/technical token casing when answering",
    question: "What Redis config setting was changed in ISS-C2-201?",
    fixtureIssues: [betaRedisIssue],
    fixtureChunks: [
      makeChunk("c-30", "doc-c2-w1", "Changed Redis maxmemory-policy to noeviction."),
    ],
    requiredPatterns: [/maxmemory-policy/, /noeviction/],
  },
];
