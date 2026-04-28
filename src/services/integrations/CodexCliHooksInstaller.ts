/**
 * CodexCliHooksInstaller - Codex CLI integration for claude-mem
 *
 * Installs hooks into ~/.codex/hooks.json using the unified CLI:
 *   bun worker-service.cjs hook codex-cli <event>
 *
 * This routes through the hook-command.ts framework:
 *   readJsonFromStdin() → raw adapter (for codex-cli) → event handler → POST to worker
 *
 * Codex CLI supports hooks in ~/.codex/hooks.json (v0.110.0+).
 * This installer:
 * 1. Merges hooks into ~/.codex/hooks.json
 * 2. Injects context via ~/.codex/CODEX.md (Codex reads this natively)
 * 3. Cleans up legacy transcript-watcher configuration
 *
 * Hook config format:
 *   {
 *     "hooks": [
 *       { "name": "claude-mem", "type": "command", "event": "SessionStart", "command": "...", "timeout": 10000 }
 *     ]
 *   }
 */

import path from 'path';
import { homedir } from 'os';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { logger } from '../../utils/logger.js';
import { findWorkerServicePath, findBunPath } from './CursorHooksInstaller.js';
import { DEFAULT_CONFIG_PATH } from '../transcripts/config.js';
import type { TranscriptWatchConfig, WatchTarget } from '../transcripts/types.js';

// ============================================================================
// Types
// ============================================================================

/** A single hook entry in ~/.codex/hooks.json */
interface CodexHookEntry {
  name: string;
  type: 'command';
  event: string;
  command: string;
  timeout: number;
}

/** The structure of ~/.codex/hooks.json */
interface CodexHooksConfig {
  hooks: CodexHookEntry[];
}

// ============================================================================
// Constants
// ============================================================================

const CODEX_CONFIG_DIR = path.join(homedir(), '.codex');
const CODEX_HOOKS_PATH = path.join(CODEX_CONFIG_DIR, 'hooks.json');
const CODEX_MD_PATH = path.join(CODEX_CONFIG_DIR, 'CODEX.md');

const HOOK_NAME = 'claude-mem';
const HOOK_TIMEOUT_MS = 10000;

/**
 * Mapping from Codex CLI hook events to internal claude-mem event types.
 */
const CODEX_EVENT_TO_INTERNAL_EVENT: Record<string, string> = {
  'SessionStart': 'context',
  'UserPromptSubmit': 'session-init',
  'PreToolUse': 'file-context',
  'PostToolUse': 'observation',
  'Stop': 'summarize',
};

// ============================================================================
// Hook Command Builder
// ============================================================================

/**
 * Build the hook command string for a given Codex CLI event.
 */
function buildHookCommand(
  bunPath: string,
  workerServicePath: string,
  codexEventName: string,
): string {
  const internalEvent = CODEX_EVENT_TO_INTERNAL_EVENT[codexEventName];
  if (!internalEvent) {
    throw new Error(`Unknown Codex CLI event: ${codexEventName}`);
  }

  // Double-escape backslashes for Windows path safety in JSON
  const escapedBunPath = bunPath.replace(/\\/g, '\\\\');
  const escapedWorkerPath = workerServicePath.replace(/\\/g, '\\\\');

  return `"${escapedBunPath}" "${escapedWorkerPath}" hook codex-cli ${internalEvent}`;
}

// ============================================================================
// Config Management
// ============================================================================

/**
 * Read ~/.codex/hooks.json, returning empty hooks array if missing.
 */
function readCodexHooks(): CodexHooksConfig {
  if (!existsSync(CODEX_HOOKS_PATH)) {
    return { hooks: [] };
  }

  try {
    const content = readFileSync(CODEX_HOOKS_PATH, 'utf-8');
    return JSON.parse(content) as CodexHooksConfig;
  } catch (error) {
    logger.error('WORKER', 'Corrupt JSON in Codex hooks', { path: CODEX_HOOKS_PATH }, error instanceof Error ? error : new Error(String(error)));
    throw new Error(`Corrupt JSON in ${CODEX_HOOKS_PATH}, refusing to overwrite user settings`);
  }
}

/**
 * Write hooks back to ~/.codex/hooks.json.
 */
function writeCodexHooks(config: CodexHooksConfig): void {
  mkdirSync(CODEX_CONFIG_DIR, { recursive: true });
  writeFileSync(CODEX_HOOKS_PATH, JSON.stringify(config, null, 2) + '\n');
}

/**
 * Deep-merge claude-mem hooks into existing Codex hooks.
 */
function mergeHooksIntoConfig(
  existingConfig: CodexHooksConfig,
  newHooks: CodexHookEntry[],
): CodexHooksConfig {
  const config = { ...existingConfig };
  if (!config.hooks) {
    config.hooks = [];
  }

  for (const newHook of newHooks) {
    const existingIndex = config.hooks.findIndex(
      (h) => h.name === HOOK_NAME && h.event === newHook.event
    );

    if (existingIndex >= 0) {
      config.hooks[existingIndex] = newHook;
    } else {
      config.hooks.push(newHook);
    }
  }

  return config;
}

// ============================================================================
// Legacy Cleanup
// ============================================================================

/**
 * Remove legacy 'codex' watch from transcript-watch.json.
 * We now use active hooks, so passive watching would cause duplicate observations.
 */
function removeLegacyTranscriptWatcher(): void {
  if (!existsSync(DEFAULT_CONFIG_PATH)) return;

  try {
    const content = readFileSync(DEFAULT_CONFIG_PATH, 'utf-8');
    const config = JSON.parse(content) as TranscriptWatchConfig;

    if (!config.watches) return;

    const originalCount = config.watches.length;
    config.watches = config.watches.filter((w) => w.name !== 'codex');

    if (config.schemas) {
      delete config.schemas['codex'];
    }

    if (config.watches.length !== originalCount) {
      writeFileSync(DEFAULT_CONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
      console.log(`  Removed legacy codex watcher from ${DEFAULT_CONFIG_PATH}`);
    }
  } catch (error) {
    // Graceful: don't fail install if transcript-watch.json is corrupt
    logger.warn('WORKER', 'Failed to clean legacy transcript-watch.json', { error });
  }
}

// ============================================================================
// CODEX.md Context Injection
// ============================================================================

/**
 * Setup CODEX.md with claude-mem context section.
 */
function setupCodexMdContextSection(): void {
  const contextTag = '<claude-mem-context>';
  const contextEndTag = '</claude-mem-context>';
  const placeholder = `${contextTag}
# Memory Context from Past Sessions

*No context yet. Complete your first session and context will appear here.*
${contextEndTag}`;

  let content = '';
  if (existsSync(CODEX_MD_PATH)) {
    content = readFileSync(CODEX_MD_PATH, 'utf-8');
  }

  if (content.includes(contextTag)) return;

  const separator = content.length > 0 && !content.endsWith('\n') ? '\n\n' : content.length > 0 ? '\n' : '';
  const newContent = content + separator + placeholder + '\n';

  mkdirSync(CODEX_CONFIG_DIR, { recursive: true });
  writeFileSync(CODEX_MD_PATH, newContent);
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Install claude-mem hooks into ~/.codex/hooks.json.
 */
export async function installCodexCli(): Promise<number> {
  console.log('\nInstalling Claude-Mem for OpenAI Codex CLI (hooks)...\n');

  const workerServicePath = findWorkerServicePath();
  if (!workerServicePath) {
    console.error('Could not find worker-service.cjs');
    return 1;
  }

  const bunPath = findBunPath();
  console.log(`  Using Bun runtime: ${bunPath}`);
  console.log(`  Worker service: ${workerServicePath}`);

  try {
    // 1. Build hooks
    const newHooks: CodexHookEntry[] = Object.keys(CODEX_EVENT_TO_INTERNAL_EVENT).map(event => ({
      name: HOOK_NAME,
      type: 'command',
      event,
      command: buildHookCommand(bunPath, workerServicePath, event),
      timeout: HOOK_TIMEOUT_MS,
    }));

    // 2. Merge and write
    const existingConfig = readCodexHooks();
    const mergedConfig = mergeHooksIntoConfig(existingConfig, newHooks);
    writeCodexHooks(mergedConfig);
    console.log(`  Merged hooks into ${CODEX_HOOKS_PATH}`);

    // 3. Inject context section
    setupCodexMdContextSection();
    console.log(`  Setup context injection in ${CODEX_MD_PATH}`);

    // 4. Cleanup legacy watcher
    removeLegacyTranscriptWatcher();

    console.log(`
Installation complete!

Hooks installed to: ${CODEX_HOOKS_PATH}
Using unified CLI: bun worker-service.cjs hook codex-cli <event>

How it works:
  - Codex fires hooks which synchronously call claude-mem
  - Context is injected via ~/.codex/CODEX.md (Codex reads this natively)
  - No more passive transcript watching needed!

Next steps:
  1. Start claude-mem worker: npx claude-mem start
  2. Restart Codex CLI to apply changes
`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nInstallation failed: ${message}`);
    return 1;
  }
}

/**
 * Uninstall claude-mem hooks from ~/.codex/hooks.json.
 */
export function uninstallCodexCli(): number {
  console.log('\nUninstalling Claude-Mem Codex CLI hooks...\n');

  if (!existsSync(CODEX_HOOKS_PATH)) {
    console.log('  No Codex CLI hooks found — nothing to uninstall.');
    return 0;
  }

  try {
    const config = readCodexHooks();
    const originalCount = config.hooks.length;
    config.hooks = config.hooks.filter(h => h.name !== HOOK_NAME);

    if (config.hooks.length !== originalCount) {
      writeCodexHooks(config);
      console.log(`  Removed ${originalCount - config.hooks.length} hooks from ${CODEX_HOOKS_PATH}`);
    }

    if (existsSync(CODEX_MD_PATH)) {
      let mdContent = readFileSync(CODEX_MD_PATH, 'utf-8');
      const contextRegex = /\n?<claude-mem-context>[\s\S]*?<\/claude-mem-context>\n?/;
      if (contextRegex.test(mdContent)) {
        mdContent = mdContent.replace(contextRegex, '');
        writeFileSync(CODEX_MD_PATH, mdContent);
        console.log(`  Removed context section from ${CODEX_MD_PATH}`);
      }
    }

    console.log('\nUninstallation complete!\n');
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nUninstallation failed: ${message}`);
    return 1;
  }
}
