# Gemini Project Context: Claude-Mem

Claude-Mem is a persistent memory compression system designed for AI agents like Claude Code and Gemini CLI. It captures tool usage observations, generates semantic summaries, and injects relevant historical context into future sessions to maintain continuity across interactions.

## Project Overview

- **Core Purpose**: Provide AI agents with long-term memory that survives session restarts.
- **Main Technologies**:
  - **Runtime**: [Bun](https://bun.sh/) (preferred for performance and process management) and Node.js.
  - **Language**: TypeScript (Strict mode).
  - **Database**: SQLite3 (persistent storage) and Chroma (vector search for semantic retrieval).
  - **API**: Express (Worker Service).
  - **UI**: React (Viewer interface for inspecting memory).
- **Architecture**:
  - **Lifecycle Hooks**: Orchestrated through 5 main hooks (SessionStart, UserPromptSubmit, PostToolUse, Summary, SessionEnd).
  - **Worker Service**: A background service (port 37777) that handles asynchronous AI processing and search.
  - **MCP Server**: Implements the Model Context Protocol to expose memory search tools to the agent.
  - **Vector Sync**: Real-time synchronization of observations to Chroma for hybrid (keyword + semantic) search.

## Building and Running

The project uses `npm` for task orchestration, often delegating to `bun` or `node` scripts.

- **Initialization**: `node scripts/smart-install.js` (Ensures Bun, uv, and dependencies are ready).
- **Build**: `npm run build` (Compiles hooks, worker, UI, and MCP server).
- **Development**: `npm run dev` (Builds and syncs to the local plugin marketplace).
- **Testing**:
  - `npm test` (Runs all tests using Bun's test runner).
  - `npm run typecheck` (Validates TypeScript types).
- **Worker Management**:
  - `npm run worker:start` / `npm run worker:stop` / `npm run worker:status`.
- **Plugin Installation**:
  - `npx claude-mem install` (Standard installation).
  - `npx claude-mem install --ide gemini-cli` (Gemini-specific setup).
  - `npx claude-mem install --ide codex-cli` (Codex-specific setup).

## Development Conventions

- **Language Standards**: Use modern TypeScript (ES2022/ESNext). Adhere to strict type safety; avoid `any`.
- **Hook Contract**: Hooks must follow the Claude Code hook response format (see `src/hooks/hook-response.ts`).
- **Testing**: Use `bun:test` for unit and integration tests. New features or bug fixes should include a corresponding test in the `tests/` directory.
- **Privacy**: Respect `<private>content</private>` tags; these must be stripped before storage in the hook layer.
- **Platform Compatibility**: Maintain compatibility between Claude Code (JSONL transcripts), Gemini CLI (JSON transcripts), and Codex CLI (JSONL transcripts + native hooks). See `src/shared/transcript-parser.ts` for logic.
- **Dependency Management**: Prefer `bun install`. The `smart-install.js` script handles cross-platform tool availability (e.g., auto-installing Bun or uv).

## Key Directories

- `src/`: Core source code.
  - `hooks/`: Lifecycle hook implementations.
  - `services/`: Background services (Worker, Database, Search).
  - `shared/`: Utilities shared across hooks and services.
  - `ui/`: React-based viewer interface.
- `plugin/`: The built plugin artifacts ready for distribution/installation.
- `scripts/`: Build and maintenance scripts.
- `tests/`: Test suites categorized by functionality (worker, infrastructure, context, etc.).
- `openclaw/`: Integration for OpenClaw gateways.
- `ragtime/`: Experimental RAG-related logic (separately licensed).
