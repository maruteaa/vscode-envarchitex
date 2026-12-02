import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = __dirname;
const repoRoot = path.resolve(rootDir, '..');

const cjsTreeSitterPlugin = {
  name: 'cjs-web-tree-sitter',
  setup(build) {
    build.onResolve({ filter: /^web-tree-sitter$/ }, () => ({
      path: path.join(repoRoot, 'node_modules', 'web-tree-sitter', 'web-tree-sitter.cjs')
    }));
  }
};

const vscodeShimPlugin = {
  name: 'vscode-shim',
  setup(build) {
    build.onResolve({ filter: /^vscode$/ }, () => ({
      path: path.join(rootDir, 'accuracy', 'shims', 'vscodeShim.ts')
    }));
  }
};

async function buildStandalone() {
  const candidates = [
    { in: 'accuracy/runAccuracy.ts', out: 'dist-eval/runAccuracy.cjs' },
    { in: 'benchmarks/generateFixtures.ts', out: 'dist-eval/generateFixtures.cjs' },
    { in: 'benchmarks/coldWorker.ts', out: 'dist-eval/coldWorker.cjs' },
    { in: 'benchmarks/runBench.ts', out: 'dist-eval/runBench.cjs' },
    { in: 'benchmarks/plotChart.ts', out: 'dist-eval/plotChart.cjs' }
  ].filter((c) => fs.existsSync(path.join(rootDir, c.in)));

  if (candidates.length === 0) {
    return;
  }

  fs.mkdirSync(path.join(rootDir, 'dist-eval'), { recursive: true });

  for (const item of candidates) {
    await esbuild.build({
      entryPoints: [path.join(rootDir, item.in)],
      bundle: true,
      format: 'cjs',
      platform: 'node',
      target: 'node20',
      sourcemap: true,
      outfile: path.join(rootDir, item.out),
      plugins: [vscodeShimPlugin, cjsTreeSitterPlugin],
      logLevel: 'warning'
    });
  }
  console.log(`[build-eval] built ${candidates.length} standalone bundle(s) in dist-eval/`);
}

async function buildBlackboxTests() {
  const candidates = [
    { in: 'blackbox/runBlackbox.ts', out: 'out/blackbox/runBlackbox.js' },
    { in: 'blackbox/index.ts', out: 'out/blackbox/index.js' },
    { in: 'blackbox/blackbox.test.ts', out: 'out/blackbox/blackbox.test.js' }
  ].filter((c) => fs.existsSync(path.join(rootDir, c.in)));

  if (candidates.length === 0) {
    return;
  }

  fs.mkdirSync(path.join(rootDir, 'out', 'blackbox'), { recursive: true });

  for (const item of candidates) {
    await esbuild.build({
      entryPoints: [path.join(rootDir, item.in)],
      bundle: true,
      format: 'cjs',
      platform: 'node',
      target: 'node20',
      sourcemap: true,
      external: ['vscode', 'mocha', '@vscode/test-electron'],
      outfile: path.join(rootDir, item.out),
      plugins: [cjsTreeSitterPlugin],
      logLevel: 'warning'
    });
  }
  console.log(`[build-eval] built ${candidates.length} test bundle(s) in out/blackbox/`);
}

async function main() {
  await buildStandalone();
  await buildBlackboxTests();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
