# DocuMind AI — Frontend

React + TypeScript + Vite web application for DocuMind AI, providing a split-pane document workspace, real-time SSE streaming RAG chat, and an interactive incident/issue explorer.

## Tech Stack

- Framework: React 19, TypeScript
- Build & Dev Server: Vite 8
- Styling: Tailwind CSS v4 (`@tailwindcss/vite`)
- Markdown Rendering: `react-markdown`, `remark-gfm`
- Testing: Vitest, `jsdom`, `@testing-library/react`, `@vitest/coverage-v8`
- Linting: ESLint 10 (`typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`)

## Implemented Features

### Document Workspace

- Drag-and-drop and multi-file upload (up to 5 files per batch: `.pdf`, `.md`, `.markdown`, `.txt`, `.log`, `.json`, `.csv`).
- Live document processing status tracking via Server-Sent Events (`EventSource`).
- Processed document sidebar with delete confirmation modal (`ConfirmDialog`).
- Split-pane viewer (side-by-side on desktop, tabbed on mobile) supporting PDFs (`<iframe>` Blob URL), Markdown (`react-markdown` + `remark-gfm`), and plain text/logs/JSON/CSV (`<pre>`).

### Streaming AI Chat & History

- Real-time SSE token streaming (`POST /api/chat/stream`) handling `metadata`, `token`, `done`, and `error` events.
- Persistent conversation sidebar (list, load history, start new chat, delete with confirmation).

### Issue Explorer

- Search and filter controls (client, severity `P1`/`P2`/`P3`, status `OPEN`/`RESOLVED`/`IN_PROGRESS`) with 250ms debounced search.
- Summary stat cards (`Total Extracted`, `Critical (P1)`, `Active / Open`), paginated table/cards, and an issue detail modal with copyable log snippets and an Open Source Document jump back to the Workspace.

## Project Structure

```text
frontend/
├── src/
│   ├── App.tsx                       # Root shell, navbar, view switcher (workspace / issues)
│   ├── main.tsx                      # React entrypoint
│   ├── index.css                     # Tailwind CSS v4 setup
│   ├── components/
│   │   └── ConfirmDialog.tsx         # Accessible portal confirmation modal
│   └── features/
│       ├── chat/
│       │   ├── api/chat.api.ts       # SSE streaming + conversation REST API
│       │   ├── components/           # Chat, ChatInput, ChatMessage, ConversationHistory, NewChatButton
│       │   ├── hooks/                # useChat, useConversations
│       │   └── types/chat.types.ts
│       ├── documents/
│       │   ├── api/documents.api.ts  # Upload, list, file Blob, delete, SSE status subscription
│       │   ├── components/           # DocumentSidebar, DocumentUpload, DocumentViewer, DocumentWorkspace
│       │   ├── hooks/                # useDocuments, useDocumentFile, useDocumentStatus, useDocumentUpload
│       │   └── types/document.types.ts
│       └── issues/
│           ├── api/issues.api.ts     # Paginated/filtered issue API client
│           ├── components/           # IssueExplorer, IssueFilterBar, IssueTable, IssueDetailModal
│           ├── hooks/                # useIssues
│           └── types/issue.types.ts
├── .env.example
├── eslint.config.js
├── tsconfig.json
├── vite.config.ts
└── vitest.config.ts
```

## Local Setup

### 1. Install Dependencies

```bash
cd frontend
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and point `VITE_API_URL` to your running backend `/api` base URL:

```env
VITE_API_URL=http://localhost:3000/api
```

### 3. Start the Dev Server

```bash
npm run dev
```

The app runs at `http://localhost:5173` by default.

## Available Scripts

| Script | Command | Description |
| --- | --- | --- |
| `npm run dev` | `vite` | Start Vite dev server (default port `5173`) |
| `npm run build` | `tsc -b && vite build` | Type-check and build production bundle to `dist/` |
| `npm run preview` | `vite preview` | Preview the production build locally |
| `npm run lint` | `eslint .` | Run ESLint across the frontend |
| `npm test` | `vitest run` | Run Vitest unit tests (`api/` and `hooks/`) |
| `npm run test:watch` | `vitest` | Run Vitest in watch mode |
| `npm run test:coverage` | `vitest run --coverage` | Run Vitest with V8 coverage output (`coverage/`) |
