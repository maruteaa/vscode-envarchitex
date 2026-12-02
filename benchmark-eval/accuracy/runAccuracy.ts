import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { createNoopOutputChannel } from './shims/vscodeShim.js';
import { scanWithRegex } from './regexBaseline.js';
import { ParserManager } from '../../src/parsing/ParserManager.js';
import { EnvReferenceScanner } from '../../src/detection/EnvReferenceScanner.js';
import { TypeInferenceEngine, type EnvType } from '../../src/detection/TypeInferenceEngine.js';

interface GroundTruthRef {
  key: string;
  line: number;
  column: number;
  type: EnvType;
  context: string;
}

interface NegativeTrap {
  key: string;
  line: number;
  trapType: string;
  snippet: string;
}

interface FileAnnotation {
  file: string;
  languageId: string;
  corpusGroup: 'core-oss' | 'polyglot';
  origin: string;
  domain: string;
  references: GroundTruthRef[];
  uniqueVariableTypes: Record<string, EnvType>;
  negativeTraps: NegativeTrap[];
}

interface ManifestFile {
  source: string;
  annotation: string;
  languageId: string;
  corpusGroup: 'core-oss' | 'polyglot';
  origin: string;
  license: string;
  domain: string;
  referenceCount: number;
  uniqueVariableCount: number;
  negativeTrapCount: number;
}

interface Manifest {
  version: string;
  summary: Record<string, unknown>;
  files: ManifestFile[];
}

interface DetectedOccurrence {
  key: string;
  line: number;
  column: number;
  inferredType?: EnvType;
}

interface DetectionCounts {
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
}

interface ErrorItem {
  engine: 'AST' | 'Regex';
  kind: 'FP' | 'FN' | 'TypeMismatch';
  corpusGroup: 'core-oss' | 'polyglot';
  languageId: string;
  file: string;
  line: number;
  key: string;
  expected: string | null;
  predicted: string | null;
  trapType?: string;
  snippet: string;
}

interface ConfusionMatrixResult {
  total: number;
  correct: number;
  accuracy: number;
  matrix: Record<EnvType, Record<EnvType, number>>;
  perClass: Record<EnvType, { precision: number; recall: number; f1: number; support: number }>;
}

const ENV_TYPES: readonly EnvType[] = ['string', 'number', 'boolean'];

function computeMetrics(tp: number, fp: number, fn: number): DetectionCounts {
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { tp, fp, fn, precision, recall, f1 };
}

function macroAverage(items: DetectionCounts[]): { precision: number; recall: number; f1: number } {
  if (items.length === 0) {
    return { precision: 0, recall: 0, f1: 0 };
  }
  const n = items.length;
  return {
    precision: items.reduce((s, x) => s + x.precision, 0) / n,
    recall: items.reduce((s, x) => s + x.recall, 0) / n,
    f1: items.reduce((s, x) => s + x.f1, 0) / n
  };
}

function emptyMatrix(): Record<EnvType, Record<EnvType, number>> {
  return {
    string: { string: 0, number: 0, boolean: 0 },
    number: { string: 0, number: 0, boolean: 0 },
    boolean: { string: 0, number: 0, boolean: 0 }
  };
}

function finalizeConfusionMatrix(matrix: Record<EnvType, Record<EnvType, number>>): ConfusionMatrixResult {
  let total = 0;
  let correct = 0;
  for (const actual of ENV_TYPES) {
    for (const pred of ENV_TYPES) {
      total += matrix[actual][pred];
      if (actual === pred) {
        correct += matrix[actual][pred];
      }
    }
  }

  const perClass = {} as Record<EnvType, { precision: number; recall: number; f1: number; support: number }>;
  for (const cls of ENV_TYPES) {
    const tp = matrix[cls][cls];
    const support = ENV_TYPES.reduce((s, p) => s + matrix[cls][p], 0);
    const predTotal = ENV_TYPES.reduce((s, a) => s + matrix[a][cls], 0);
    const precision = predTotal === 0 ? 1 : tp / predTotal;
    const recall = support === 0 ? 1 : tp / support;
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    perClass[cls] = { precision, recall, f1, support };
  }

  return {
    total,
    correct,
    accuracy: total === 0 ? 0 : correct / total,
    matrix,
    perClass
  };
}

function matchOccurrences(
  truth: GroundTruthRef[],
  predicted: DetectedOccurrence[]
): {
  matched: Array<{ expected: GroundTruthRef; actual: DetectedOccurrence }>;
  fpList: DetectedOccurrence[];
  fnList: GroundTruthRef[];
} {
  const buckets = new Map<string, GroundTruthRef[]>();
  for (const gt of truth) {
    const k = `${gt.key}::${gt.line}`;
    const arr = buckets.get(k) ?? [];
    arr.push(gt);
    buckets.set(k, arr);
  }

  const matched: Array<{ expected: GroundTruthRef; actual: DetectedOccurrence }> = [];
  const fpList: DetectedOccurrence[] = [];

  for (const pred of predicted) {
    const k = `${pred.key}::${pred.line}`;
    const arr = buckets.get(k);
    if (arr && arr.length > 0) {
      const gt = arr.shift()!;
      matched.push({ expected: gt, actual: pred });
    } else {
      fpList.push(pred);
    }
  }

  const fnList: GroundTruthRef[] = [];
  for (const arr of buckets.values()) {
    fnList.push(...arr);
  }

  return { matched, fpList, fnList };
}

function pct(v: number): string {
  return `${(v * 100).toFixed(2)}%`;
}

function coreGroupLabel(languageId: string): string {
  if (languageId === 'javascript') return 'JavaScript';
  if (languageId === 'typescript') return 'TypeScript';
  if (languageId === 'javascriptreact' || languageId === 'typescriptreact') return 'JSX/TSX';
  if (languageId === 'python') return 'Python';
  return languageId;
}

function langDisplayName(languageId: string): string {
  const names: Record<string, string> = {
    javascript: 'JavaScript',
    typescript: 'TypeScript',
    javascriptreact: 'JSX (React)',
    typescriptreact: 'TSX (Next.js)',
    python: 'Python',
    rust: 'Rust',
    php: 'PHP',
    go: 'Go',
    ruby: 'Ruby',
    java: 'Java',
    csharp: 'C#',
    c: 'C',
    cpp: 'C++'
  };
  return names[languageId] ?? languageId;
}

async function main(): Promise<void> {
  const rootDir = path.resolve(__dirname, '..');
  const envarchitexDir = path.resolve(rootDir, '..');
  const datasetDir = path.join(rootDir, 'dataset');
  const resultsDir = path.join(rootDir, 'results');
  fs.mkdirSync(resultsDir, { recursive: true });

  const manifest: Manifest = JSON.parse(
    fs.readFileSync(path.join(datasetDir, 'manifest.json'), 'utf8')
  );

  const output = createNoopOutputChannel('EnvArchitex-Eval');
  const context = {
    extensionUri: vscode.Uri.file(envarchitexDir)
  } as unknown as vscode.ExtensionContext;

  const parserManager = new ParserManager(context, output as unknown as vscode.OutputChannel);
  const inference = new TypeInferenceEngine();
  const scanner = new EnvReferenceScanner(parserManager, inference);

  const errors: ErrorItem[] = [];
  const perFileResults: Array<Record<string, unknown>> = [];

  const astByLang = new Map<string, { tp: number; fp: number; fn: number }>();
  const regexByLang = new Map<string, { tp: number; fp: number; fn: number }>();
  const astByCoreGroup = new Map<string, { tp: number; fp: number; fn: number }>();
  const regexByCoreGroup = new Map<string, { tp: number; fp: number; fn: number }>();

  let totalTraps = 0;
  let astTrapHits = 0;
  let regexTrapHits = 0;
  const trapsByType = new Map<string, { total: number; astHits: number; regexHits: number }>();

  // For unique variable confusion matrix (aggregated across matched variables)
  const coreUniqueExpected = new Map<string, EnvType>();
  const coreUniquePredicted = new Map<string, EnvType>();
  const allUniqueExpected = new Map<string, EnvType>();
  const allUniquePredicted = new Map<string, EnvType>();

  const coreOccurrenceMatrix = emptyMatrix();
  const allOccurrenceMatrix = emptyMatrix();

  const bump = (map: Map<string, { tp: number; fp: number; fn: number }>, key: string, tp: number, fp: number, fn: number) => {
    const cur = map.get(key) ?? { tp: 0, fp: 0, fn: 0 };
    cur.tp += tp;
    cur.fp += fp;
    cur.fn += fn;
    map.set(key, cur);
  };

  for (const mf of manifest.files) {
    const ann: FileAnnotation = JSON.parse(
      fs.readFileSync(path.join(datasetDir, mf.annotation), 'utf8')
    );
    const sourcePath = path.join(datasetDir, mf.source);
    const sourceText = fs.readFileSync(sourcePath, 'utf8');
    const sourceLines = sourceText.split(/\r?\n/);

    const scanResult = await scanner.scanText(
      sourceText,
      ann.languageId,
      vscode.Uri.file(sourcePath),
      true
    );

    const astDetections: DetectedOccurrence[] = scanResult.references.map((r) => ({
      key: r.key,
      line: r.range.start.line + 1,
      column: r.range.start.character,
      inferredType: r.inferredType
    }));

    const regexDetections: DetectedOccurrence[] = scanWithRegex(sourceText, ann.languageId);

    const astMatch = matchOccurrences(ann.references, astDetections);
    const regexMatch = matchOccurrences(ann.references, regexDetections);

    const trapLookup = new Map<string, NegativeTrap>();
    for (const trap of ann.negativeTraps) {
      trapLookup.set(`${trap.key}::${trap.line}`, trap);
      totalTraps++;
      const tt = trapsByType.get(trap.trapType) ?? { total: 0, astHits: 0, regexHits: 0 };
      tt.total++;
      trapsByType.set(trap.trapType, tt);
    }

    for (const fp of astMatch.fpList) {
      const trap = trapLookup.get(`${fp.key}::${fp.line}`);
      if (trap) {
        astTrapHits++;
        const tt = trapsByType.get(trap.trapType)!;
        tt.astHits++;
      }
      errors.push({
        engine: 'AST',
        kind: 'FP',
        corpusGroup: ann.corpusGroup,
        languageId: ann.languageId,
        file: ann.file,
        line: fp.line,
        key: fp.key,
        expected: null,
        predicted: fp.inferredType ?? 'detected',
        trapType: trap?.trapType,
        snippet: (sourceLines[fp.line - 1] ?? '').trim()
      });
    }

    for (const fn of astMatch.fnList) {
      errors.push({
        engine: 'AST',
        kind: 'FN',
        corpusGroup: ann.corpusGroup,
        languageId: ann.languageId,
        file: ann.file,
        line: fn.line,
        key: fn.key,
        expected: fn.type,
        predicted: null,
        snippet: (sourceLines[fn.line - 1] ?? '').trim()
      });
    }

    for (const fp of regexMatch.fpList) {
      const trap = trapLookup.get(`${fp.key}::${fp.line}`);
      if (trap) {
        regexTrapHits++;
        const tt = trapsByType.get(trap.trapType)!;
        tt.regexHits++;
      }
      errors.push({
        engine: 'Regex',
        kind: 'FP',
        corpusGroup: ann.corpusGroup,
        languageId: ann.languageId,
        file: ann.file,
        line: fp.line,
        key: fp.key,
        expected: null,
        predicted: 'detected',
        trapType: trap?.trapType,
        snippet: (sourceLines[fp.line - 1] ?? '').trim()
      });
    }

    for (const fn of regexMatch.fnList) {
      errors.push({
        engine: 'Regex',
        kind: 'FN',
        corpusGroup: ann.corpusGroup,
        languageId: ann.languageId,
        file: ann.file,
        line: fn.line,
        key: fn.key,
        expected: fn.type,
        predicted: null,
        snippet: (sourceLines[fn.line - 1] ?? '').trim()
      });
    }

    // Type confusion & error analysis on matched AST detections
    for (const m of astMatch.matched) {
      const predType: EnvType = m.actual.inferredType ?? 'string';
      allOccurrenceMatrix[m.expected.type][predType]++;
      allUniqueExpected.set(
        m.expected.key,
        inference.aggregate(allUniqueExpected.get(m.expected.key), m.expected.type)
      );
      allUniquePredicted.set(
        m.expected.key,
        inference.aggregate(allUniquePredicted.get(m.expected.key), predType)
      );

      if (ann.corpusGroup === 'core-oss') {
        coreOccurrenceMatrix[m.expected.type][predType]++;
        coreUniqueExpected.set(
          m.expected.key,
          inference.aggregate(coreUniqueExpected.get(m.expected.key), m.expected.type)
        );
        coreUniquePredicted.set(
          m.expected.key,
          inference.aggregate(coreUniquePredicted.get(m.expected.key), predType)
        );
      }

      if (predType !== m.expected.type) {
        errors.push({
          engine: 'AST',
          kind: 'TypeMismatch',
          corpusGroup: ann.corpusGroup,
          languageId: ann.languageId,
          file: ann.file,
          line: m.expected.line,
          key: m.expected.key,
          expected: m.expected.type,
          predicted: predType,
          snippet: (sourceLines[m.expected.line - 1] ?? '').trim()
        });
      }
    }

    const astTP = astMatch.matched.length;
    const astFP = astMatch.fpList.length;
    const astFN = astMatch.fnList.length;
    const regTP = regexMatch.matched.length;
    const regFP = regexMatch.fpList.length;
    const regFN = regexMatch.fnList.length;

    bump(astByLang, ann.languageId, astTP, astFP, astFN);
    bump(regexByLang, ann.languageId, regTP, regFP, regFN);
    if (ann.corpusGroup === 'core-oss') {
      const grp = coreGroupLabel(ann.languageId);
      bump(astByCoreGroup, grp, astTP, astFP, astFN);
      bump(regexByCoreGroup, grp, regTP, regFP, regFN);
    }

    perFileResults.push({
      file: ann.file,
      languageId: ann.languageId,
      corpusGroup: ann.corpusGroup,
      groundTruthCount: ann.references.length,
      trapCount: ann.negativeTraps.length,
      ast: computeMetrics(astTP, astFP, astFN),
      regex: computeMetrics(regTP, regFP, regFN)
    });
  }

  parserManager.dispose();

  const buildSummaryRows = (
    keys: string[],
    astMap: Map<string, { tp: number; fp: number; fn: number }>,
    regMap: Map<string, { tp: number; fp: number; fn: number }>
  ) => {
    const rows = keys.map((k) => {
      const a = astMap.get(k) ?? { tp: 0, fp: 0, fn: 0 };
      const r = regMap.get(k) ?? { tp: 0, fp: 0, fn: 0 };
      return {
        label: k,
        ast: computeMetrics(a.tp, a.fp, a.fn),
        regex: computeMetrics(r.tp, r.fp, r.fn)
      };
    });
    const astTotal = rows.reduce(
      (s, x) => ({ tp: s.tp + x.ast.tp, fp: s.fp + x.ast.fp, fn: s.fn + x.ast.fn }),
      { tp: 0, fp: 0, fn: 0 }
    );
    const regTotal = rows.reduce(
      (s, x) => ({ tp: s.tp + x.regex.tp, fp: s.fp + x.regex.fp, fn: s.fn + x.regex.fn }),
      { tp: 0, fp: 0, fn: 0 }
    );
    return {
      rows,
      microAvg: {
        ast: computeMetrics(astTotal.tp, astTotal.fp, astTotal.fn),
        regex: computeMetrics(regTotal.tp, regTotal.fp, regTotal.fn)
      },
      macroAvg: {
        ast: macroAverage(rows.map((r) => r.ast)),
        regex: macroAverage(rows.map((r) => r.regex))
      }
    };
  };

  const coreOrder = ['JavaScript', 'TypeScript', 'JSX/TSX', 'Python'];
  const coreSummary = buildSummaryRows(coreOrder, astByCoreGroup, regexByCoreGroup);

  const allLangOrder = [...astByLang.keys()];
  const allSummary = buildSummaryRows(allLangOrder, astByLang, regexByLang);

  const buildUniqueMatrix = (
    expectedMap: Map<string, EnvType>,
    predictedMap: Map<string, EnvType>
  ): ConfusionMatrixResult => {
    const m = emptyMatrix();
    for (const [k, exp] of expectedMap.entries()) {
      const pred = predictedMap.get(k) ?? 'string';
      m[exp][pred]++;
    }
    return finalizeConfusionMatrix(m);
  };

  const coreUniqueMatrix = buildUniqueMatrix(coreUniqueExpected, coreUniquePredicted);
  const allUniqueMatrix = buildUniqueMatrix(allUniqueExpected, allUniquePredicted);
  const coreOccMatrixFinal = finalizeConfusionMatrix(coreOccurrenceMatrix);
  const allOccMatrixFinal = finalizeConfusionMatrix(allOccurrenceMatrix);

  const trapSummary = {
    totalTraps,
    astFalsePositivesOnTraps: astTrapHits,
    astTrapRejectionRate: totalTraps === 0 ? 1 : (totalTraps - astTrapHits) / totalTraps,
    regexFalsePositivesOnTraps: regexTrapHits,
    regexTrapRejectionRate: totalTraps === 0 ? 1 : (totalTraps - regexTrapHits) / totalTraps,
    byTrapType: Object.fromEntries(trapsByType.entries())
  };

  const resultsPayload = {
    generatedAtUtc: new Date().toISOString(),
    datasetSummary: manifest.summary,
    coreDetectionSummary: coreSummary,
    allLanguagesDetectionSummary: allSummary,
    trapSummary,
    typeInference: {
      coreUniqueVariables: coreUniqueMatrix,
      allUniqueVariables: allUniqueMatrix,
      coreOccurrences: coreOccMatrixFinal,
      allOccurrences: allOccMatrixFinal
    },
    perFileResults
  };

  fs.writeFileSync(
    path.join(resultsDir, 'accuracy-results.json'),
    JSON.stringify(resultsPayload, null, 2) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(resultsDir, 'error-analysis.json'),
    JSON.stringify({ totalErrors: errors.length, errors }, null, 2) + '\n',
    'utf8'
  );

  // Generate accuracy-report.md
  const md: string[] = [];
  md.push('# EnvArchitex Accuracy Evaluation Report');
  md.push('');
  md.push(`Generated: ${resultsPayload.generatedAtUtc}`);
  md.push('');
  md.push('## Dataset Composition');
  md.push('');
  md.push(`- **Total Files**: ${manifest.summary.totalFiles} (${manifest.summary.coreFiles} core OSS-modeled JS/TS + Python, ${manifest.summary.polyglotFiles} polyglot)`);
  md.push(`- **Core Corpus**: ${manifest.summary.coreOccurrences} occurrences across ${manifest.summary.coreUniqueVariables} unique variables`);
  md.push(`- **Full Corpus (28 files)**: ${manifest.summary.allOccurrences} occurrences across ${manifest.summary.allUniqueVariables} unique variables`);
  md.push(`- **Negative Traps**: ${manifest.summary.totalNegativeTraps} (comments, docstrings, string literals, regex literals, non-env calls)`);
  md.push('');
  md.push('## Tabel 4.7 (Core Languages): AST Detection vs. Regex Baseline');
  md.push('');
  md.push('| Bahasa | AST TP | AST FP | AST FN | AST Precision | AST Recall | AST F1 | Regex TP | Regex FP | Regex FN | Regex Precision | Regex Recall | Regex F1 |');
  md.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const row of coreSummary.rows) {
    md.push(
      `| ${row.label} | ${row.ast.tp} | ${row.ast.fp} | ${row.ast.fn} | ${pct(row.ast.precision)} | ${pct(row.ast.recall)} | ${pct(row.ast.f1)} | ${row.regex.tp} | ${row.regex.fp} | ${row.regex.fn} | ${pct(row.regex.precision)} | ${pct(row.regex.recall)} | ${pct(row.regex.f1)} |`
    );
  }
  md.push(
    `| **Core Micro Avg** | ${coreSummary.microAvg.ast.tp} | ${coreSummary.microAvg.ast.fp} | ${coreSummary.microAvg.ast.fn} | ${pct(coreSummary.microAvg.ast.precision)} | ${pct(coreSummary.microAvg.ast.recall)} | ${pct(coreSummary.microAvg.ast.f1)} | ${coreSummary.microAvg.regex.tp} | ${coreSummary.microAvg.regex.fp} | ${coreSummary.microAvg.regex.fn} | ${pct(coreSummary.microAvg.regex.precision)} | ${pct(coreSummary.microAvg.regex.recall)} | ${pct(coreSummary.microAvg.regex.f1)} |`
  );
  md.push(
    `| **Core Macro Avg** | - | - | - | ${pct(coreSummary.macroAvg.ast.precision)} | ${pct(coreSummary.macroAvg.ast.recall)} | ${pct(coreSummary.macroAvg.ast.f1)} | - | - | - | ${pct(coreSummary.macroAvg.regex.precision)} | ${pct(coreSummary.macroAvg.regex.recall)} | ${pct(coreSummary.macroAvg.regex.f1)} |`
  );
  md.push('');
  md.push('## All 13 Language IDs Breakdown (Core + Polyglot)');
  md.push('');
  md.push('| Language ID | AST TP | AST FP | AST FN | AST Precision | AST Recall | AST F1 | Regex TP | Regex FP | Regex FN | Regex Precision | Regex Recall | Regex F1 |');
  md.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const row of allSummary.rows) {
    md.push(
      `| ${langDisplayName(row.label)} | ${row.ast.tp} | ${row.ast.fp} | ${row.ast.fn} | ${pct(row.ast.precision)} | ${pct(row.ast.recall)} | ${pct(row.ast.f1)} | ${row.regex.tp} | ${row.regex.fp} | ${row.regex.fn} | ${pct(row.regex.precision)} | ${pct(row.regex.recall)} | ${pct(row.regex.f1)} |`
    );
  }
  md.push(
    `| **All Micro Avg** | ${allSummary.microAvg.ast.tp} | ${allSummary.microAvg.ast.fp} | ${allSummary.microAvg.ast.fn} | ${pct(allSummary.microAvg.ast.precision)} | ${pct(allSummary.microAvg.ast.recall)} | ${pct(allSummary.microAvg.ast.f1)} | ${allSummary.microAvg.regex.tp} | ${allSummary.microAvg.regex.fp} | ${allSummary.microAvg.regex.fn} | ${pct(allSummary.microAvg.regex.precision)} | ${pct(allSummary.microAvg.regex.recall)} | ${pct(allSummary.microAvg.regex.f1)} |`
  );
  md.push(
    `| **All Macro Avg** | - | - | - | ${pct(allSummary.macroAvg.ast.precision)} | ${pct(allSummary.macroAvg.ast.recall)} | ${pct(allSummary.macroAvg.ast.f1)} | - | - | - | ${pct(allSummary.macroAvg.regex.precision)} | ${pct(allSummary.macroAvg.regex.recall)} | ${pct(allSummary.macroAvg.regex.f1)} |`
  );
  md.push('');
  md.push('## Negative Trap Rejection Rate');
  md.push('');
  md.push(`- **AST Trap Rejection**: ${totalTraps - astTrapHits}/${totalTraps} rejected (${pct(trapSummary.astTrapRejectionRate)})`);
  md.push(`- **Regex Trap Rejection**: ${totalTraps - regexTrapHits}/${totalTraps} rejected (${pct(trapSummary.regexTrapRejectionRate)}; ${regexTrapHits} false positives triggered on traps)`);
  md.push('');
  md.push('| Trap Type | Total Traps | AST FP Hits | Regex FP Hits |');
  md.push('| :--- | ---: | ---: | ---: |');
  for (const [tt, stats] of trapsByType.entries()) {
    md.push(`| ${tt} | ${stats.total} | ${stats.astHits} | ${stats.regexHits} |`);
  }
  md.push('');
  md.push('## Tabel 4.8: 3x3 Type Inference Confusion Matrix (Core Unique Variables)');
  md.push('');
  const renderMatrixTable = (cm: ConfusionMatrixResult): string[] => {
    const out: string[] = [];
    out.push('| Actual \\ Predicted | string | number | boolean | Total (Actual) | Recall |');
    out.push('| :--- | ---: | ---: | ---: | ---: | ---: |');
    for (const actual of ENV_TYPES) {
      const rowTotal = ENV_TYPES.reduce((s, p) => s + cm.matrix[actual][p], 0);
      out.push(
        `| **${actual}** | ${cm.matrix[actual].string} | ${cm.matrix[actual].number} | ${cm.matrix[actual].boolean} | ${rowTotal} | ${pct(cm.perClass[actual].recall)} |`
      );
    }
    const predTotals = ENV_TYPES.map((p) => ENV_TYPES.reduce((s, a) => s + cm.matrix[a][p], 0));
    out.push(
      `| **Total Predicted** | ${predTotals[0]} | ${predTotals[1]} | ${predTotals[2]} | **${cm.total}** | **Acc: ${pct(cm.accuracy)}** |`
    );
    out.push('');
    out.push('| Class | Precision | Recall | F1-Score | Support |');
    out.push('| :--- | ---: | ---: | ---: | ---: |');
    for (const cls of ENV_TYPES) {
      const p = cm.perClass[cls];
      out.push(`| ${cls} | ${pct(p.precision)} | ${pct(p.recall)} | ${pct(p.f1)} | ${p.support} |`);
    }
    return out;
  };
  md.push(...renderMatrixTable(coreUniqueMatrix));
  md.push('');
  md.push('### All 28 Files Unique Variables Confusion Matrix');
  md.push('');
  md.push(...renderMatrixTable(allUniqueMatrix));

  fs.writeFileSync(path.join(resultsDir, 'accuracy-report.md'), md.join('\n') + '\n', 'utf8');

  console.log('[eval:accuracy] Done.');
  console.log(
    `Core AST Micro F1=${pct(coreSummary.microAvg.ast.f1)} (P=${pct(coreSummary.microAvg.ast.precision)}, R=${pct(coreSummary.microAvg.ast.recall)})`
  );
  console.log(
    `Core Regex Micro F1=${pct(coreSummary.microAvg.regex.f1)} (P=${pct(coreSummary.microAvg.regex.precision)}, R=${pct(coreSummary.microAvg.regex.recall)})`
  );
  console.log(
    `Trap Rejection: AST=${pct(trapSummary.astTrapRejectionRate)}, Regex=${pct(trapSummary.regexTrapRejectionRate)}`
  );
  console.log(
    `Type Inference (Core Unique ${coreUniqueMatrix.total}): ${coreUniqueMatrix.correct}/${coreUniqueMatrix.total} (${pct(coreUniqueMatrix.accuracy)})`
  );
  console.log(
    `Type Inference (All Unique ${allUniqueMatrix.total}): ${allUniqueMatrix.correct}/${allUniqueMatrix.total} (${pct(allUniqueMatrix.accuracy)})`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
