import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { join } from 'path';

const configSource = readFileSync(
  join(__dirname, '..', 'src', 'services', 'transcripts', 'config.ts'),
  'utf-8',
);
const installerSource = readFileSync(
  join(__dirname, '..', 'src', 'services', 'integrations', 'CodexCliHooksInstaller.ts'),
  'utf-8',
);

describe('Codex active hooks integration', () => {
  it('no longer includes codex in the sample transcript watch config', () => {
    expect(configSource).not.toContain("name: 'codex'");
    expect(configSource).not.toContain("path: '~/.codex/sessions/**/*.jsonl'");
  });

  it('registers active hooks for Codex CLI', () => {
    expect(installerSource).toContain("'SessionStart': 'context'");
    expect(installerSource).toContain("'UserPromptSubmit': 'session-init'");
    expect(installerSource).toContain("'PreToolUse': 'file-context'");
    expect(installerSource).toContain("'PostToolUse': 'observation'");
    expect(installerSource).toContain("'Stop': 'summarize'");
  });

  it('documents context injection via CODEX.md', () => {
    expect(installerSource).toContain('setupCodexMdContextSection()');
    expect(installerSource).toContain('CODEX.md');
  });

  it('cleans up legacy transcript watcher configuration during install', () => {
    expect(installerSource).toContain('removeLegacyTranscriptWatcher()');
    expect(installerSource).toContain("filter((w) => w.name !== 'codex')");
  });

  it('correctly builds hook command string', () => {
    expect(installerSource).toContain('hook codex-cli ${internalEvent}');
  });
});
