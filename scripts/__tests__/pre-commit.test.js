const { execFileSync, spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execPath } = require('node:process');
const { expect, test } = require('@jest/globals');

test('pre-commit lints the index and leaves partially staged files intact', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'readler-pre-commit-'));
  const script = require.resolve('../pre-commit.mjs');
  const file = 'partially staged.js';
  const filePath = join(cwd, file);
  const valid = 'export const value = 1;\n';
  const invalid = 'export const value = missing;\n';
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });
  const runLint = () => spawnSync(execPath, [script], { cwd, encoding: 'utf8' });

  try {
    git('init', '--quiet');
    writeFileSync(join(cwd, 'eslint.config.mjs'), 'export default [{ rules: { "no-undef": "error" } }];\n');

    writeFileSync(filePath, invalid);
    git('add', '--', file);
    writeFileSync(filePath, valid);

    const failed = runLint();
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain('no-undef');
    expect(git('show', `:0:${file}`)).toBe(invalid);

    git('add', '--', file);
    writeFileSync(filePath, invalid);

    const passed = runLint();
    expect(passed.status).toBe(0);
    expect(git('show', `:0:${file}`)).toBe(valid);
    expect(git('diff', '--', file)).toContain('+export const value = missing;');
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
