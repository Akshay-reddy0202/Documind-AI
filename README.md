# DocuMind AI

DocuMind AI is a full-stack GenAI document intelligence and incident investigation platform powered by Hybrid Retrieval-Augmented Generation (RAG), PostgreSQL (`pgvector` + Full-Text Search), Redis/BullMQ, and Google Gemini.

## Implemented Features

- Multi-Format Document Ingestion: Upload `.pdf`, `.md`, `.markdown`, `.txt`, `.log`, `.json`, and `.csv` files with SHA-256 deduplication, background BullMQ processing, and live SSE status updates.
- Hybrid Dual-Stream RAG: Combines `halfvec(3072)` vector similarity (`gemini-embedding-001`) and PostgreSQL English Full-Text Search via Reciprocal Rank Fusion (RRF), enriched with structured incident/issue matching.
- Real-Time Streaming Chat: SSE token streaming (`gemini-3.5-flash-lite` with `gemini-2.5-flash` fallback), query rewriting with sliding-window conversation memory, greeting fast-path, and persistent conversation history.
- Document Workspace & Viewer: Split-pane UI with PDF (`<iframe>`), Markdown, and plain-text/log viewers alongside live chat.
- Issue Explorer: Automatic Markdown incident report parsing (`ISS-*` codes, client metadata, severity, component, status, log snippets, workarounds, resolutions) with search, filtering, stats, pagination, and source-document navigation.

## Technology Stack

- Frontend: React 19, TypeScript, Vite 8, Tailwind CSS v4 (`react-markdown`, `remark-gfm`)
- Backend: Node.js, Express 5, TypeScript (`NodeNext` ESM), Prisma 7 (`@prisma/adapter-pg`), Multer, `pdf-parse`, Zod
- Database & Search: PostgreSQL, `pgvector >= 0.7.0` (`vector(3072)` / `halfvec(3072)` HNSW), PostgreSQL GIN Full-Text Search
- Queues & Streaming: Redis (`ioredis`), BullMQ, Server-Sent Events (SSE)
- AI: Google Gemini (`@google/genai`)
- Testing: Vitest, `@vitest/coverage-v8`, `jsdom`, `@testing-library/react`

## Project Structure

```text
Documind-AI/
├── backend/                  # Express 5 + Prisma 7 + BullMQ + Gemini RAG API
│   └── README.md             # Backend architecture, API endpoints, and setup
├── frontend/                 # React 19 + Vite 8 + Tailwind v4 UI
│   └── README.md             # Frontend features, structure, and setup
├── docs/                     # Engineering workflow documentation
├── .agents/                  # Agent definitions and development/testing standards
├── AGENTS.md                 # Repository agent guidelines
└── README.md                 # Project overview and quick start
```

See the dedicated guides for full details:

- Backend documentation: [backend/README.md](backend/README.md)
- Frontend documentation: [frontend/README.md](frontend/README.md)

## Quick Start (Local Development)

### Prerequisites

- Node.js & npm
- PostgreSQL with `pgvector >= 0.7.0` enabled (`CREATE EXTENSION IF NOT EXISTS vector;`)
- Redis running on `127.0.0.1:6379`
- Google Gemini API key

### 1. Start the Backend (`http://localhost:3000`)

```bash
cd backend
npm install
# Create backend/.env from backend/.env.example with DATABASE_URL, CLIENT_URL, GEMINI_API_KEY, REDIS_*
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
npm run dev
```

Verify healthcheck: `GET http://localhost:3000/api/health`

### 2. Start the Frontend (`http://localhost:5173`)

```bash
cd frontend
npm install
# Create frontend/.env from frontend/.env.example with VITE_API_URL=http://localhost:3000/api
npm run dev
```

Open `http://localhost:5173` in your browser.

## Testing & Verification

### Backend (`backend/`)

```bash
npm test              # Run Vitest unit & live-Gemini provider tests
npm run test:coverage # Run Vitest with V8 coverage
npm run typecheck     # TypeScript check (tsc --noEmit)
```

### Frontend (`frontend/`)

```bash
npm test              # Run Vitest API & custom hook tests
npm run test:coverage # Run Vitest with V8 coverage
npm run build         # Type-check and build (tsc -b && vite build)
npm run lint          # Run ESLint
```
