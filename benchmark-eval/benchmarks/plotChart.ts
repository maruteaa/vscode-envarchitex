import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface StatsSummary {
  mean: number;
  median: number;
  stdDev: number;
}

interface BenchResults {
  metadata: {
    cpuModel: string;
    nodeVersion: string;
    webTreeSitterVersion: string;
  };
  coldParse: Array<{ name: string; lines: number; totalCold: StatsSummary }>;
  warmFullParse: Array<{ name: string; languageId: string; lines: number; stats: StatsSummary }>;
  cachedScanHit: Array<{ name: string; lines: number; individualHits10: StatsSummary }>;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSvg(data: BenchResults): string {
  const width = 1600;
  const height = 740;
  const pAx = 95;
  const pAy = 90;
  const pAw = 630;
  const pAh = 530;

  const pBx = 895;
  const pBy = 90;
  const pBw = 630;
  const pBh = 530;

  const logMin = -3;
  const logMax = 4;
  const mapLogY = (ms: number): number => {
    const lv = Math.log10(Math.max(0.001, ms));
    const norm = (lv - logMin) / (logMax - logMin);
    return pAy + pAh - norm * pAh;
  };
  const cats = ['10', '100', '1k', '10k', '100k', 'Cache 1k', 'Cache 10k'];
  const mapCatX = (idx: number): number => pAx + ((idx + 1) * pAw) / (cats.length + 1);

  const warmTs = data.warmFullParse.filter((w) => w.languageId === 'typescript');
  const maxWarm = Math.max(...warmTs.map((w) => w.stats.mean + w.stats.stdDev));
  const yMaxB = Math.max(100, Math.ceil((maxWarm * 1.15) / 50) * 50);
  const mapLinX = (loc: number): number => pBx + (loc / 105000) * pBw;
  const mapLinY = (ms: number): number => pBy + pBh - (ms / yMaxB) * pBh;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Arial, sans-serif">`
  );
  parts.push(`<rect width="100%" height="100%" fill="#ffffff"/>`);
  parts.push(
    `<text x="${width / 2}" y="30" text-anchor="middle" font-size="19" font-weight="700" fill="#1e293b">Figure 4.10: EnvArchitex Tree-sitter Parsing &amp; Cache Performance (n = 10 iterations)</text>`
  );
  parts.push(
    `<text x="${width / 2}" y="52" text-anchor="middle" font-size="12" fill="#64748b">${escapeXml(data.metadata.cpuModel)} | Node ${escapeXml(data.metadata.nodeVersion)} | web-tree-sitter ${escapeXml(data.metadata.webTreeSitterVersion)}</text>`
  );

  // Panel A
  parts.push(
    `<text x="${pAx + pAw / 2}" y="76" text-anchor="middle" font-size="14" font-weight="700" fill="#1e293b">Panel A: Cold vs. Warm Full Parse vs. Cached Hit (Log Scale)</text>`
  );
  for (let exp = -3; exp <= 4; exp++) {
    const val = 10 ** exp;
    const y = mapLogY(val);
    parts.push(`<line x1="${pAx}" y1="${y}" x2="${pAx + pAw}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>`);
    parts.push(`<text x="${pAx - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#334155">${val}</text>`);
  }
  cats.forEach((lbl, idx) => {
    const x = mapCatX(idx);
    parts.push(`<line x1="${x}" y1="${pAy}" x2="${x}" y2="${pAy + pAh}" stroke="#e2e8f0" stroke-width="1"/>`);
    parts.push(`<text x="${x}" y="${pAy + pAh + 20}" text-anchor="middle" font-size="11" fill="#334155">${lbl}</text>`);
  });
  parts.push(`<line x1="${pAx}" y1="${pAy}" x2="${pAx}" y2="${pAy + pAh}" stroke="#334155" stroke-width="1.5"/>`);
  parts.push(`<line x1="${pAx}" y1="${pAy + pAh}" x2="${pAx + pAw}" y2="${pAy + pAh}" stroke="#334155" stroke-width="1.5"/>`);

  const y200 = mapLogY(200);
  const y50 = mapLogY(50);
  parts.push(`<line x1="${pAx}" y1="${y200}" x2="${pAx + pAw}" y2="${y200}" stroke="#d97706" stroke-width="1.5" stroke-dasharray="6,4"/>`);
  parts.push(`<text x="${pAx + 10}" y="${y200 - 6}" font-size="11" font-weight="600" fill="#d97706">NFR-02 Warm 1k Limit (200 ms)</text>`);
  parts.push(`<line x1="${pAx}" y1="${y50}" x2="${pAx + pAw}" y2="${y50}" stroke="#d97706" stroke-width="1.5" stroke-dasharray="6,4"/>`);
  parts.push(`<text x="${pAx + 10}" y="${y50 - 6}" font-size="11" font-weight="600" fill="#d97706">NFR-02 Cached Limit (50 ms)</text>`);

  const coldPath = data.coldParse.map((c, i) => `${mapCatX(i)},${mapLogY(c.totalCold.mean)}`).join(' ');
  const warmPath = warmTs.map((w, i) => `${mapCatX(i)},${mapLogY(w.stats.mean)}`).join(' ');
  const cachePath = data.cachedScanHit.map((c, i) => `${mapCatX(5 + i)},${mapLogY(c.individualHits10.mean)}`).join(' ');
  parts.push(`<polyline fill="none" stroke="#dc2626" stroke-width="2.5" points="${coldPath}"/>`);
  parts.push(`<polyline fill="none" stroke="#2563eb" stroke-width="2.5" points="${warmPath}"/>`);
  parts.push(`<polyline fill="none" stroke="#059669" stroke-width="2.5" points="${cachePath}"/>`);

  data.coldParse.forEach((c, i) => {
    const x = mapCatX(i);
    const y = mapLogY(c.totalCold.mean);
    parts.push(`<circle cx="${x}" cy="${y}" r="4.5" fill="#dc2626"/>`);
    parts.push(`<text x="${x}" y="${y - 10}" text-anchor="middle" font-size="10" font-weight="700" fill="#dc2626">${c.totalCold.mean.toFixed(1)} ms</text>`);
  });
  warmTs.forEach((w, i) => {
    const x = mapCatX(i);
    const y = mapLogY(w.stats.mean);
    parts.push(`<circle cx="${x}" cy="${y}" r="4.5" fill="#2563eb"/>`);
    parts.push(`<text x="${x}" y="${y + 18}" text-anchor="middle" font-size="10" font-weight="700" fill="#2563eb">${w.stats.mean.toFixed(2)} ms</text>`);
  });
  data.cachedScanHit.forEach((c, i) => {
    const x = mapCatX(5 + i);
    const y = mapLogY(c.individualHits10.mean);
    parts.push(`<rect x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" fill="#059669"/>`);
    parts.push(`<text x="${x}" y="${y - 11}" text-anchor="middle" font-size="10" font-weight="700" fill="#059669">${c.individualHits10.mean.toFixed(3)} ms</text>`);
  });

  // Panel B
  parts.push(
    `<text x="${pBx + pBw / 2}" y="76" text-anchor="middle" font-size="14" font-weight="700" fill="#1e293b">Panel B: Warm Full Parse O(n) Linear Scaling (10 - 100k LOC)</text>`
  );
  for (let i = 0; i <= 5; i++) {
    const val = (yMaxB / 5) * i;
    const y = mapLinY(val);
    parts.push(`<line x1="${pBx}" y1="${y}" x2="${pBx + pBw}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>`);
    parts.push(`<text x="${pBx - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#334155">${val.toFixed(0)}</text>`);
  }
  for (const loc of [0, 20000, 40000, 60000, 80000, 100000]) {
    const x = mapLinX(loc);
    parts.push(`<line x1="${x}" y1="${pBy}" x2="${x}" y2="${pBy + pBh}" stroke="#e2e8f0" stroke-width="1"/>`);
    parts.push(`<text x="${x}" y="${pBy + pBh + 20}" text-anchor="middle" font-size="11" fill="#334155">${loc === 0 ? '0' : `${loc / 1000}k`}</text>`);
  }
  parts.push(`<line x1="${pBx}" y1="${pBy}" x2="${pBx}" y2="${pBy + pBh}" stroke="#334155" stroke-width="1.5"/>`);
  parts.push(`<line x1="${pBx}" y1="${pBy + pBh}" x2="${pBx + pBw}" y2="${pBy + pBh}" stroke="#334155" stroke-width="1.5"/>`);

  const linPoints = warmTs.map((w) => `${mapLinX(w.lines)},${mapLinY(w.stats.mean)}`).join(' ');
  parts.push(`<polyline fill="none" stroke="#2563eb" stroke-width="2.5" points="${linPoints}"/>`);
  warmTs.forEach((w) => {
    const x = mapLinX(w.lines);
    const y = mapLinY(w.stats.mean);
    parts.push(`<circle cx="${x}" cy="${y}" r="4.5" fill="#2563eb"/>`);
    if (w.lines >= 1000) {
      parts.push(`<text x="${x}" y="${y - 10}" text-anchor="middle" font-size="10" font-weight="700" fill="#2563eb">${w.lines / 1000}k: ${w.stats.mean.toFixed(1)} ms</text>`);
    }
  });

  parts.push(
    `<text x="${pAx + pAw / 2}" y="${pAy + pAh + 50}" text-anchor="middle" font-size="12" font-weight="700" fill="#1e293b">File Size / Mode</text>`
  );
  parts.push(
    `<text x="${pBx + pBw / 2}" y="${pBy + pBh + 50}" text-anchor="middle" font-size="12" font-weight="700" fill="#1e293b">Source File Size (Lines of Code)</text>`
  );
  parts.push(`</svg>`);
  return parts.join('\n');
}

function main(): void {
  const rootDir = path.resolve(__dirname, '..');
  const benchmarksDir = path.join(rootDir, 'benchmarks');
  const resultsDir = path.join(rootDir, 'results');
  fs.mkdirSync(resultsDir, { recursive: true });

  const resultsJsonPath = path.join(resultsDir, 'benchmark-results.json');
  const svgOutPath = path.join(resultsDir, 'figure-4-10-parsing-performance.svg');
  const pngOutPath = path.join(resultsDir, 'figure-4-10-parsing-performance.png');
  const psScriptPath = path.join(benchmarksDir, 'renderPng.ps1');

  const data = JSON.parse(fs.readFileSync(resultsJsonPath, 'utf8')) as BenchResults;
  fs.writeFileSync(svgOutPath, buildSvg(data) + '\n', 'utf8');
  console.log(`[plotChart] Wrote ${svgOutPath}`);

  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        psScriptPath,
        '-ResultsJsonPath',
        resultsJsonPath,
        '-OutputPngPath',
        pngOutPath
      ],
      { stdio: 'inherit' }
    );
  } else {
    console.log('[plotChart] Non-Windows platform detected; skipped PowerShell PNG rasterization (SVG generated).');
  }
}

main();
