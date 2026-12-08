# DocuMind AI — Backend

Node.js, Express 5, TypeScript, Prisma 7, PostgreSQL (`pgvector`), Redis/BullMQ, and Google Gemini API powering document ingestion, hybrid RAG search, SSE streaming chat, and incident/issue extraction.

## Tech Stack

- Runtime & Framework: Node.js, Express 5, TypeScript (`NodeNext` ESM)
- Database & Vector Search: PostgreSQL, Prisma 7 (`@prisma/adapter-pg`), `pgvector >= 0.7.0` (`vector(3072)` + `halfvec(3072)` HNSW index), PostgreSQL English Full-Text Search (GIN index)
- Queue & Pub/Sub: Redis (`ioredis`), BullMQ
- AI / LLM / Embeddings: Google Gemini (`@google/genai` — `gemini-embedding-001`, `gemini-3.5-flash-lite`, `gemini-2.5-flash`)
- Validation & Security: Zod, Helmet, CORS, Multer, `pdf-parse`
- Testing: Vitest, `@vitest/coverage-v8`

## Architecture Overview

### 1. Document Ingestion & Worker Pipeline

Located in `src/modules/documents/`, `src/queues/`, and `src/workers/`:

- Multi-file upload (`POST /api/documents/upload`, up to 5 files / 10 MB each for `.pdf`, `.md`, `.markdown`, `.txt`, `.log`, `.json`, `.csv`) with magic-byte/syntax validation, SHA-256 deduplication, and binary storage in PostgreSQL.
- Enqueues jobs to BullMQ queue `document-processing`.
- `documentWorker` (started in-process by `src/server.ts` or standalone via `npm run worker`) extracts PDF/text pages, parses Markdown incident report metadata & structured issues (`report-extraction.service.ts`), splits text into overlapping chunks (`1000` chars, `150` overlap), generates `3072`-dim Gemini embeddings, bulk-inserts chunks via `unnest`, and publishes live status events over Redis pub/sub (`document-status`).

### 2. Hybrid Dual-Stream RAG & Streaming Chat

Located in `src/modules/retrieval/`, `src/modules/rag/`, `src/modules/llm/`, and `src/modules/chat/`:

- Greeting bypass: Conversational greetings skip DB/vector lookups.
- Query rewriting: Resolves follow-up pronouns using recent conversation turns (`QueryRewriterService`).
- Hybrid search: Combines `halfvec(3072)` cosine similarity and PostgreSQL English FTS (`websearch_to_tsquery` + `ts_rank_cd`) using Reciprocal Rank Fusion (`RRF_K = 60`), alongside structured `Issue` matching (`IssueRetrievalService`).
- Streaming & persistence: Streams `metadata`, `token`, `done`, and `error` SSE events (`POST /api/chat/stream`) and persists `Conversation` / `Message` history.

### 3. Issue Management API

Located in `src/modules/issues/`:

- Filterable, paginated issue listing (`clientId`, `severity`, `status`, `search`, `page`, `limit`), aggregate stats, client list, and issue detail lookup.

## API Endpoints (Base Path: `/api`)

| Area | Method & Path | Description |
| --- | --- | --- |
| Health | `GET /api/health` | Health check (`{ success: true, message: "DocuMind Ai is running" }`) |
| Documents | `POST /api/documents/upload` | Upload up to 5 documents (`files` multipart field) |
| Documents | `GET /api/documents` | List all documents |
| Documents | `GET /api/documents/:id` | Get document details and extracted issues |
| Documents | `GET /api/documents/:id/file` | Stream original file inline |
| Documents | `PATCH /api/documents/:id` | Update document `title` / `description` |
| Documents | `DELETE /api/documents/:id` | Delete document (cascades chunks & issues) |
| Documents | `GET /api/documents/:id/status/stream` | SSE stream of live document processing status |
| Chat | `POST /api/chat` | Non-streaming RAG chat |
| Chat | `POST /api/chat/stream` | SSE streaming RAG chat (`metadata`, `token`, `done`, `error`) |
| Chat | `GET /api/chat` | List all conversations |
| Chat | `GET /api/chat/:conversationId` | Get conversation & message history |
| Chat | `DELETE /api/chat/:conversationId` | Delete conversation |
| Issues | `GET /api/issues` | List/filter/search paginated issues + stats + clients |
| Issues | `GET /api/issues/:id` | Get single issue with source document metadata |

## Prerequisites

- Node.js & npm
- PostgreSQL with `pgvector >= 0.7.0` installed (required for `vector(3072)` and `halfvec(3072)` HNSW indexing)
- Redis running locally (default `127.0.0.1:6379`)
- Google Gemini API key

## Local Setup

### 1. Install Dependencies

```bash
cd backend
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your values:

```env
NODE_ENV=development
PORT=3000
CLIENT_URL=http://localhost:5173
DATABASE_URL=postgresql://<USER>:<PASSWORD>@localhost:5432/<DB_NAME>
GEMINI_API_KEY=<YOUR_GEMINI_API_KEY>
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
```

### 3. Enable `pgvector`, Generate Prisma Client & Run Migrations

Ensure the `vector` extension can be created (or pre-create it as a PostgreSQL superuser):

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

Then generate the Prisma client (`src/generated/prisma/`) and apply migrations using `prisma7.config.ts`:

```bash
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
```

### 4. Start the Backend

```bash
npm run dev
```

- Starts the Express server on `http://localhost:3000` (and starts `documentWorker` in-process).
- Verify health at `GET http://localhost:3000/api/health`.

## Available Scripts

| Script | Command | Description |
| --- | --- | --- |
| `npm run dev` | `tsx watch src/server.ts` | Start API + embedded BullMQ worker in watch mode |
| `npm run worker` | `tsx watch src/workers/worker.ts` | Run standalone BullMQ document worker |
| `npm run build` | `tsc` | Compile TypeScript to `dist/` |
| `npm start` | `node dist/server.js` | Run compiled production server |
| `npm run typecheck` | `tsc --noEmit` | Run TypeScript type-checking |
| `npm run re-embed` | `tsx src/modules/scripts/re-embed-chunks.ts` | Re-generate embeddings for all stored chunks |
| `npm test` | `vitest run` | Run Vitest unit & live-Gemini provider tests |
| `npm run test:watch` | `vitest` | Run Vitest in watch mode |
| `npm run test:coverage` | `vitest run --coverage` | Run Vitest with V8 coverage (`coverage/`) |

Note: Legacy manual `tsx` smoke scripts (`*.test.ts`) are excluded in `vitest.config.ts` so `npm test` runs the Vitest `*.spec.ts` suite cleanly.
