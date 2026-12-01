#!/usr/bin/env node
/**
 * Copies the pricing math and Gamma parsing the client uses into the server, so the API and the UI
 * can never disagree. The TypeScript files in client/src/lib are the source of truth;
 * this transpiles them to CommonJS in server/src/utils/shared/.
 *
 *   npm run sync-math        (from server/; needs client dependencies installed)
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
let ts;
try {
  ts = require(path.join(root, 'client', 'node_modules', 'typescript'));
} catch {
  console.error('TypeScript not found: run `npm install` in client/ first.');
  process.exit(1);
}

const FILES = ['barrier.ts', 'portfolio.ts', 'gamma.ts'];
const outDir = path.join(root, 'server', 'src', 'utils', 'shared');
fs.mkdirSync(outDir, { recursive: true });

for (const file of FILES) {
  const src = path.join(root, 'client', 'src', 'lib', file);
  const { outputText } = ts.transpileModule(fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n'), {
    // LF on every OS, so CI can check the committed output is current
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, newLine: ts.NewLineKind.LineFeed },
    fileName: file,
  });
  const header =
    `// GENERATED from client/src/lib/${file} by server/scripts/sync-math.js. Do not edit;\n` +
    `// change the client file and run \`npm run sync-math\` in server/.\n`;
  const out = path.join(outDir, file.replace(/\.ts$/, '.js'));
  fs.writeFileSync(out, header + outputText);
  console.log(`wrote ${path.relative(root, out)}`);
}
