const fs = require('node:fs');
const { createRequire } = require('node:module');

const requireFromRouter = createRequire(require.resolve('expo-router/package.json'));
const queryStringPath = requireFromRouter.resolve('query-string');
const source = fs.readFileSync(queryStringPath, 'utf8');

// Expo Router uses query-string 7, whose CommonJS import expects a callable export.
// The patched decoder exposes that function as an ES module default export.
const original = "const decodeComponent = require('decode-uri-component');";
const replacement = "const decodeComponent = require('decode-uri-component').default;";

if (source.includes(original)) {
  fs.writeFileSync(queryStringPath, source.replace(original, replacement));
} else if (!source.includes(replacement)) {
  throw new Error('Review the query-string compatibility patch for this Expo Router version.');
}
