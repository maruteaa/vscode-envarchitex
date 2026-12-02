import * as fs from 'node:fs';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import * as vscode from 'vscode';
import { createNoopOutputChannel } from '../accuracy/shims/vscodeShim.js';
import { ParserManager } from '../../src/parsing/ParserManager.js';
import { EnvReferenceScanner } from '../../src/detection/EnvReferenceScanner.js';
import { TypeInferenceEngine } from '../../src/detection/TypeInferenceEngine.js';

async function main(): Promise<void> {
  const fixturePath = process.argv[2];
  const languageId = process.argv[3] || 'typescript';
  if (!fixturePath) {
    throw new Error('Usage: coldWorker.cjs <fixturePath> <languageId>');
  }

  const text = fs.readFileSync(fixturePath, 'utf8');
  const rootDir = path.resolve(__dirname, '..');
  const envarchitexDir = path.resolve(rootDir, '..');
  const output = createNoopOutputChannel('EnvArchitex-ColdBench');
  const context = {
    extensionUri: vscode.Uri.file(envarchitexDir)
  } as unknown as vscode.ExtensionContext;

  const parserManager = new ParserManager(context, output as unknown as vscode.OutputChannel);
  const inference = new TypeInferenceEngine();
  const scanner = new EnvReferenceScanner(parserManager, inference);
  const uri = vscode.Uri.file(fixturePath);

  const t0 = performance.now();
  const bundle = await parserManager.getBundle(languageId);
  const t1 = performance.now();
  if (!bundle) {
    throw new Error(`Failed to load grammar bundle for ${languageId}`);
  }
  const result = await scanner.scanText(text, languageId, uri, true);
  const t2 = performance.now();

  parserManager.dispose();

  console.log(
    JSON.stringify({
      initAndLoadMs: t1 - t0,
      parseAndQueryMs: t2 - t1,
      totalColdMs: t2 - t0,
      refCount: result.references.length
    })
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
