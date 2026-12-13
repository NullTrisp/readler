const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

test('Expo Router can decode and encode query parameters with the patched decoder', () => {
  const script = [
    "const { createRequire } = require('node:module');",
    "const requireFromRouter = createRequire(require.resolve('expo-router/package.json'));",
    "const queryString = requireFromRouter('query-string');",
    "console.log(JSON.stringify(queryString.parse('title=Caf%C3%A9+comics&tag=cbz&tag=epub')));",
    "console.log(queryString.stringify({ title: 'Café comics', tag: ['cbz', 'epub'] }));",
  ].join('\n');
  const output = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trimEnd();

  assert.deepEqual(output.split(/\r?\n/), [
    '{"tag":["cbz","epub"],"title":"Café comics"}',
    'tag=cbz&tag=epub&title=Caf%C3%A9%20comics',
  ]);
});
