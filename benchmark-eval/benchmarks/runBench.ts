import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import * as vscode from 'vscode';
import { createNoopOutputChannel } from '../accuracy/shims/vscodeShim.js';
import { ParserManager } from '../../src/parsing/ParserManager.js';
import { EnvReferenceScanner } from '../../src/detection/EnvReferenceScanner.js';
import { TypeInferenceEngine } from '../../src/detection/TypeInferenceEngine.js';

interface FixtureMeta {
  name: string;
  filePath: string;
  languageId: string;
  targetLines: number;
  actualLines: number;
  bytes: number;
  exceedsDefaultMaxFileBytes: boolean;
}

interface StatsSummary {
  iterations: number;
  mean: number;
  median: number;
  p95: number;
  stdDev: number;
  min: number;
  max: number;
  rawMs: number[];
}

function summarize(values: number[]): StatsSummary {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const median =
    n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const p95Idx = Math.min(n - 1, Math.ceil(0.95 * n) - 1);
  const p95 = sorted[p95Idx];
  const variance =
    n > 1 ? sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
  const stdDev = Math.sqrt(variance);
  return {
    iterations: n,
    mean,
    median,
    p95,
    stdDev,
    min: sorted[0],
    max: sorted[n - 1],
    rawMs: values
  };
}

function fmt(v: number, decimals = 3): string {
  return v.toFixed(decimals);
}

function hrMs(startNs: bigint, endNs: bigint): number {
  return Number(endNs - startNs) / 1e6;
}

async function main(): Promise<void> {
  const rootDir = path.resolve(__dirname, '..');
  const envarchitexDir = path.resolve(rootDir, '..');
  const benchmarksDir = path.join(rootDir, 'benchmarks');
  const resultsDir = path.join(rootDir, 'results');
  fs.mkdirSync(resultsDir, { recursive: true });
  const fixturesManifest = JSON.parse(
    fs.readFileSync(path.join(benchmarksDir, 'fixtures', 'manifest.json'), 'utf8')
  ) as { defaultMaxFileBytes: number; fixtures: FixtureMeta[] };

  const pkgJson = JSON.parse(
    fs.readFileSync(path.join(envarchitexDir, 'package.json'), 'utf8')
  ) as { dependencies: Record<string, string> };

  const cpus = os.cpus();
  const metadata = {
    timestampUtc: new Date().toISOString(),
    cpuModel: cpus[0]?.model ?? 'unknown',
    cpuCores: cpus.length,
    totalRamGb: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
    platform: os.platform(),
    osRelease: os.release(),
    arch: os.arch(),
    nodeVersion: process.version,
    webTreeSitterVersion: pkgJson.dependencies['web-tree-sitter'] ?? 'unknown',
    gcExposed: typeof global.gc === 'function',
    defaultMaxFileBytes: fixturesManifest.defaultMaxFileBytes
  };

  const coldWorkerPath = path.join(rootDir, 'dist-eval', 'coldWorker.cjs');
  const tsFixtures = fixturesManifest.fixtures.filter((f) => f.languageId === 'typescript');

  console.log('[bench] Mode 1: Cold Parse (10 fresh Node processes per TS size)...');
  const coldResults: Array<{
    name: string;
    lines: number;
    bytes: number;
    exceedsDefaultMaxFileBytes: boolean;
    refCount: number;
    totalCold: StatsSummary;
    initAndLoad: StatsSummary;
    parseAndQuery: StatsSummary;
  }> = [];

  for (const fx of tsFixtures) {
    const totalSamples: number[] = [];
    const initSamples: number[] = [];
    const parseSamples: number[] = [];
    let refCount = 0;

    for (let i = 0; i < 10; i++) {
      const stdout = execFileSync(process.execPath, [coldWorkerPath, fx.filePath, fx.languageId], {
        encoding: 'utf8'
      });
      const parsed = JSON.parse(stdout.trim()) as {
        initAndLoadMs: number;
        parseAndQueryMs: number;
        totalColdMs: number;
        refCount: number;
      };
      totalSamples.push(parsed.totalColdMs);
      initSamples.push(parsed.initAndLoadMs);
      parseSamples.push(parsed.parseAndQueryMs);
      refCount = parsed.refCount;
    }

    const totalStats = summarize(totalSamples);
    coldResults.push({
      name: fx.name,
      lines: fx.targetLines,
      bytes: fx.bytes,
      exceedsDefaultMaxFileBytes: fx.exceedsDefaultMaxFileBytes,
      refCount,
      totalCold: totalStats,
      initAndLoad: summarize(initSamples),
      parseAndQuery: summarize(parseSamples)
    });
    console.log(
      `  [cold] ${fx.name}: mean=${fmt(totalStats.mean, 2)} ms, median=${fmt(totalStats.median, 2)} ms`
    );
  }

  console.log('[bench] Mode 2: Warm Full Parse (5 warmup + 10 measured per fixture)...');
  const output = createNoopOutputChannel('EnvArchitex-WarmBench');
  const context = {
    extensionUri: vscode.Uri.file(envarchitexDir)
  } as unknown as vscode.ExtensionContext;
  const parserManager = new ParserManager(context, output as unknown as vscode.OutputChannel);
  const inference = new TypeInferenceEngine();
  const scanner = new EnvReferenceScanner(parserManager, inference);

  const warmResults: Array<{
    name: string;
    languageId: string;
    lines: number;
    bytes: number;
    exceedsDefaultMaxFileBytes: boolean;
    refCount: number;
    stats: StatsSummary;
    heapBeforeBytes: number;
    heapAfterBytes: number;
    rssBeforeBytes: number;
    rssAfterBytes: number;
  }> = [];

  for (const fx of fixturesManifest.fixtures) {
    const text = fs.readFileSync(fx.filePath, 'utf8');
    const uri = vscode.Uri.file(fx.filePath);
    await parserManager.getBundle(fx.languageId);

    for (let w = 0; w < 5; w++) {
      await scanner.scanText(text, fx.languageId, uri, true);
    }

    if (typeof global.gc === 'function') {
      global.gc();
    }
    const memBefore = process.memoryUsage();
    const samples: number[] = [];
    let refCount = 0;

    for (let i = 0; i < 10; i++) {
      if (typeof global.gc === 'function') {
        global.gc();
      }
      const t0 = performance.now();
      const res = await scanner.scanText(text, fx.languageId, uri, true);
      const t1 = performance.now();
      samples.push(t1 - t0);
      refCount = res.references.length;
    }

    if (typeof global.gc === 'function') {
      global.gc();
    }
    const memAfter = process.memoryUsage();
    const stats = summarize(samples);
    warmResults.push({
      name: fx.name,
      languageId: fx.languageId,
      lines: fx.targetLines,
      bytes: fx.bytes,
      exceedsDefaultMaxFileBytes: fx.exceedsDefaultMaxFileBytes,
      refCount,
      stats,
      heapBeforeBytes: memBefore.heapUsed,
      heapAfterBytes: memAfter.heapUsed,
      rssBeforeBytes: memBefore.rss,
      rssAfterBytes: memAfter.rss
    });
    console.log(
      `  [warm] ${fx.name}: mean=${fmt(stats.mean, 3)} ms, median=${fmt(stats.median, 3)} ms, std=${fmt(stats.stdDev, 3)} ms`
    );
  }

  console.log('[bench] Mode 3: Cached Scan Hit (scanDocument LRU cache)...');
  const cachedTargets = tsFixtures.filter((f) => f.targetLines === 1000 || f.targetLines === 10000);
  const cachedResults: Array<{
    name: string;
    lines: number;
    bytes: number;
    individualHits10: StatsSummary;
    loop100MeanMs: number;
  }> = [];

  for (const fx of cachedTargets) {
    const text = fs.readFileSync(fx.filePath, 'utf8');
    const doc = {
      uri: vscode.Uri.file(fx.filePath),
      version: 1,
      languageId: fx.languageId,
      isClosed: false,
      getText: () => text
    } as unknown as vscode.TextDocument;

    // Populate cache
    await scanner.scanDocument(doc, true);
    // Warmup hits
    for (let w = 0; w < 5; w++) {
      await scanner.scanDocument(doc, true);
    }

    const hitSamples: number[] = [];
    for (let i = 0; i < 10; i++) {
      const s0 = process.hrtime.bigint();
      await scanner.scanDocument(doc, true);
      const s1 = process.hrtime.bigint();
      hitSamples.push(hrMs(s0, s1));
    }

    const loop0 = process.hrtime.bigint();
    for (let i = 0; i < 100; i++) {
      await scanner.scanDocument(doc, true);
    }
    const loop1 = process.hrtime.bigint();
    const loop100MeanMs = hrMs(loop0, loop1) / 100;

    const hitStats = summarize(hitSamples);
    cachedResults.push({
      name: fx.name,
      lines: fx.targetLines,
      bytes: fx.bytes,
      individualHits10: hitStats,
      loop100MeanMs
    });
    console.log(
      `  [cached] ${fx.name}: mean=${fmt(hitStats.mean, 4)} ms, 100-hit avg=${fmt(loop100MeanMs, 4)} ms`
    );
  }

  parserManager.dispose();

  const warm1k = warmResults.find((w) => w.name === 'ts-1000.ts')!;
  const cached10k = cachedResults.find((c) => c.name === 'ts-10000.ts')!;
  const nfr02 = {
    warm1kThresholdMs: 200,
    warm1kMeanMs: warm1k.stats.mean,
    warm1kMaxMs: warm1k.stats.max,
    warm1kPassed: warm1k.stats.max < 200,
    cachedHitThresholdMs: 50,
    cached10kMeanMs: cached10k.individualHits10.mean,
    cached10kMaxMs: cached10k.individualHits10.max,
    cached10kPassed: cached10k.individualHits10.max < 50
  };

  const resultsPayload = {
    metadata,
    nfr02,
    coldParse: coldResults,
    warmFullParse: warmResults,
    cachedScanHit: cachedResults
  };

  fs.writeFileSync(
    path.join(resultsDir, 'benchmark-results.json'),
    JSON.stringify(resultsPayload, null, 2) + '\n',
    'utf8'
  );

  // Build Markdown Report (Tabel 4.9)
  const md: string[] = [];
  md.push('# EnvArchitex Parsing & Cache Performance Benchmark Report');
  md.push('');
  md.push('## System Environment');
  md.push('');
  md.push(`- **CPU**: ${metadata.cpuModel} (${metadata.cpuCores} logical cores)`);
  md.push(`- **RAM**: ${metadata.totalRamGb} GB`);
  md.push(`- **OS**: ${metadata.platform} ${metadata.osRelease} (${metadata.arch})`);
  md.push(`- **Node.js**: ${metadata.nodeVersion} (` + '`--expose-gc`' + `=${metadata.gcExposed})`);
  md.push(`- **web-tree-sitter**: ${metadata.webTreeSitterVersion}`);
  md.push(`- **Timestamp (UTC)**: ${metadata.timestampUtc}`);
  md.push('');
  md.push('> [!NOTE]');
  md.push(`> The 100,000-line fixture (\`ts-100000.ts\`, ${warmResults.find((w) => w.name === 'ts-100000.ts')?.bytes.toLocaleString()} bytes) exceeds default \`envarchitex.maxFileBytes\` (${metadata.defaultMaxFileBytes.toLocaleString()} bytes = 1 MiB) and therefore invokes \`EnvReferenceScanner.scanText()\` directly to stress-test Tree-sitter $O(n)$ scaling.`);
  md.push('');
  md.push('## NFR-02 Threshold Verification');
  md.push('');
  md.push(`- **1,000-line Warm Full Parse (< 200 ms)**: Mean = **${fmt(nfr02.warm1kMeanMs, 2)} ms**, Max = **${fmt(nfr02.warm1kMaxMs, 2)} ms** -> **${nfr02.warm1kPassed ? 'PASS' : 'FAIL'}**`);
  md.push(`- **10,000-line Cached Scan Hit (< 50 ms)**: Mean = **${fmt(nfr02.cached10kMeanMs, 4)} ms**, Max = **${fmt(nfr02.cached10kMaxMs, 4)} ms** -> **${nfr02.cached10kPassed ? 'PASS' : 'FAIL'}**`);
  md.push('');
  md.push('## Tabel 4.9: Parsing Latency Summary (Cold, Warm Full Parse, Cached Scan Hit)');
  md.push('');
  md.push('| Mode & Ukuran Berkas | Bytes | Mean (ms) | Median (ms) | p95 (ms) | Std Dev (ms) | Min (ms) | Max (ms) |');
  md.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const c of coldResults) {
    md.push(
      `| Cold Parse (Init + Grammar + Parse) — ${c.lines.toLocaleString()} baris | ${c.bytes.toLocaleString()} | ${fmt(c.totalCold.mean, 2)} | ${fmt(c.totalCold.median, 2)} | ${fmt(c.totalCold.p95, 2)} | ${fmt(c.totalCold.stdDev, 2)} | ${fmt(c.totalCold.min, 2)} | ${fmt(c.totalCold.max, 2)} |`
    );
  }
  for (const w of warmResults.filter((x) => x.languageId === 'typescript')) {
    md.push(
      `| Warm Full Parse (Stateless) — ${w.lines.toLocaleString()} baris | ${w.bytes.toLocaleString()} | ${fmt(w.stats.mean, 3)} | ${fmt(w.stats.median, 3)} | ${fmt(w.stats.p95, 3)} | ${fmt(w.stats.stdDev, 3)} | ${fmt(w.stats.min, 3)} | ${fmt(w.stats.max, 3)} |`
    );
  }
  for (const ch of cachedResults) {
    md.push(
      `| Cached Scan Hit (LRU Cache) — ${ch.lines.toLocaleString()} baris | ${ch.bytes.toLocaleString()} | ${fmt(ch.individualHits10.mean, 4)} | ${fmt(ch.individualHits10.median, 4)} | ${fmt(ch.individualHits10.p95, 4)} | ${fmt(ch.individualHits10.stdDev, 4)} | ${fmt(ch.individualHits10.min, 4)} | ${fmt(ch.individualHits10.max, 4)} |`
    );
  }
  md.push('');
  md.push('## Cross-Grammar Warm Full Parse Consistency (1,000 Lines)');
  md.push('');
  md.push('| Language | Fixture | Refs Detected | Mean (ms) | Median (ms) | Std Dev (ms) |');
  md.push('| :--- | :--- | ---: | ---: | ---: | ---: |');
  for (const w of warmResults.filter((x) => x.lines === 1000)) {
    md.push(
      `| ${w.languageId} | ${w.name} | ${w.refCount} | ${fmt(w.stats.mean, 3)} | ${fmt(w.stats.median, 3)} | ${fmt(w.stats.stdDev, 3)} |`
    );
  }
  md.push('');
  md.push('## Memory Footprint Check (`tree.delete()` Leak Guard)');
  md.push('');
  md.push('| Fixture | Heap Before (MB) | Heap After (MB) | Heap Delta (MB) | RSS After (MB) |');
  md.push('| :--- | ---: | ---: | ---: | ---: |');
  for (const w of warmResults) {
    const hb = w.heapBeforeBytes / (1024 * 1024);
    const ha = w.heapAfterBytes / (1024 * 1024);
    const ra = w.rssAfterBytes / (1024 * 1024);
    md.push(`| ${w.name} | ${fmt(hb, 2)} | ${fmt(ha, 2)} | ${fmt(ha - hb, 2)} | ${fmt(ra, 2)} |`);
  }

  fs.writeFileSync(path.join(resultsDir, 'benchmark-report.md'), md.join('\n') + '\n', 'utf8');
  console.log('[bench] Wrote results/benchmark-results.json and results/benchmark-report.md');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
