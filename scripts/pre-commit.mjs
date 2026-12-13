import { execFileSync } from 'node:child_process';
import process from 'node:process';

const stagedFiles = execFileSync('git', [
  'diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z', '--',
  '*.js', '*.jsx', '*.ts', '*.tsx', '*.mjs', '*.cjs',
], { encoding: 'utf8' }).split('\0').filter(Boolean);

if (stagedFiles.length > 0) {
  const { ESLint } = await import('eslint');
  const eslint = new ESLint();
  const results = [];

  for (const filePath of stagedFiles) {
    if (await eslint.isPathIgnored(filePath)) continue;

    // Read the staged version, which may differ from the working tree.
    const source = execFileSync('git', ['show', `:0:${filePath}`], {
      encoding: 'utf8',
      maxBuffer: Infinity,
    });
    results.push(...await eslint.lintText(source, { filePath }));
  }

  const formatter = await eslint.loadFormatter('stylish');
  process.stdout.write(formatter.format(results));
  if (results.some(({ errorCount }) => errorCount > 0)) process.exitCode = 1;
}
