import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  applyAndSaveEdit,
  getWorkspaceFolder,
  openAndShowFile,
  resetWorkspaceFiles,
  revertAndCloseAllEditors,
  sleep,
  waitForDiagnostics,
  waitForFileContent,
  workspaceFileUri
} from './blackboxHelpers.js';
import { compileGlobs } from '../../src/config/globMatcher.js';
import { Settings } from '../../src/config/Settings.js';
import { FileFilter } from '../../src/config/FileFilter.js';
import { ParserManager } from '../../src/parsing/ParserManager.js';
import { TypeInferenceEngine } from '../../src/detection/TypeInferenceEngine.js';
import { EnvReferenceScanner } from '../../src/detection/EnvReferenceScanner.js';
import { EnvFileParser } from '../../src/env/EnvFileParser.js';
import { EnvWorkspace } from '../../src/env/EnvWorkspace.js';
import { EnvExampleWriter } from '../../src/env/EnvExampleWriter.js';
import { AutoSyncCoordinator } from '../../src/sync/AutoSyncCoordinator.js';

interface BlackboxRecord {
  id: string;
  description: string;
  expected: string;
  actual: string;
  status: 'Pass' | 'Fail';
  durationMs: number;
}

const records: BlackboxRecord[] = [];

function recordCase(
  id: string,
  description: string,
  expected: string,
  fn: () => Promise<string>
): void {
  test(`${id}: ${description}`, async () => {
    const start = Date.now();
    try {
      const actual = await fn();
      records.push({
        id,
        description,
        expected,
        actual,
        status: 'Pass',
        durationMs: Date.now() - start
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      records.push({
        id,
        description,
        expected,
        actual: `ERROR: ${msg}`,
        status: 'Fail',
        durationMs: Date.now() - start
      });
      throw err;
    }
  });
}

suite('EnvArchitex End-to-End Black-Box Suite (TC-01 to TC-18)', function () {
  this.timeout(30000);

  suiteSetup(async () => {
    const ext = vscode.extensions.getExtension('envarchitex.envarchitex');
    assert.ok(ext, 'Expected envarchitex.envarchitex extension to be loaded in Extension Host');
    if (!ext.isActive) {
      await ext.activate();
    }
  });

  setup(async () => {
    await resetWorkspaceFiles();
  });

  teardown(async () => {
    await revertAndCloseAllEditors();
  });

  suiteTeardown(() => {
    const benchmarkRoot = path.resolve(__dirname, '..', '..');
    const resultsDir = path.join(benchmarkRoot, 'results');
    fs.mkdirSync(resultsDir, { recursive: true });

    const passed = records.filter((r) => r.status === 'Pass').length;
    const failed = records.filter((r) => r.status === 'Fail').length;
    const jsonPayload = {
      generatedAtUtc: new Date().toISOString(),
      total: records.length,
      passed,
      failed,
      cases: records
    };
    fs.writeFileSync(
      path.join(resultsDir, 'blackbox-results.json'),
      JSON.stringify(jsonPayload, null, 2) + '\n',
      'utf8'
    );

    const md: string[] = [];
    md.push('# EnvArchitex Black-Box Evaluation Report (Tabel 4.6)');
    md.push('');
    md.push(`Generated: ${jsonPayload.generatedAtUtc}`);
    md.push(`Summary: **${passed}/${records.length} Passed** (${failed} Failed)`);
    md.push('');
    md.push('| ID | Deskripsi | Expected Result | Actual Result | Status |');
    md.push('| :--- | :--- | :--- | :--- | :---: |');
    for (const r of records) {
      const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      md.push(
        `| ${r.id} | ${esc(r.description)} | ${esc(r.expected)} | ${esc(r.actual)} | ${r.status} |`
      );
    }

    fs.writeFileSync(path.join(resultsDir, 'blackbox-report.md'), md.join('\n') + '\n', 'utf8');
  });

  recordCase(
    'TC-01',
    'Deteksi process.env.PORT dalam parseInt() di JavaScript & inferensi tipe number',
    "Warning diagnostic 'Environment variable 'PORT' is missing from .env.example.' dan hasil sync 'PORT= # type: number'",
    async () => {
      const doc = await openAndShowFile('app.js', 'const p = parseInt(process.env.PORT, 10);\n');
      const diags = await waitForDiagnostics(doc.uri, (ds) =>
        ds.some((d) => d.code === 'missing-from-example')
      );
      const warn = diags.find((d) => d.code === 'missing-from-example')!;
      assert.strictEqual(warn.severity, vscode.DiagnosticSeverity.Warning);
      assert.strictEqual(warn.message, "Environment variable 'PORT' is missing from .env.example.");

      await vscode.commands.executeCommand('envarchitex.syncEnvExample');
      const exampleUri = workspaceFileUri('.env.example');
      const written = await waitForFileContent(exampleUri, (t) => t.includes('PORT= # type: number'));
      return `Diagnostic Warning="${warn.message}"; .env.example="${written.trim().replace(/\r?\n/g, ' | ')}"`;
    }
  );

  recordCase(
    'TC-02',
    'Deteksi process.env.DATABASE_URL polos di TypeScript & default tipe string',
    'Warning diagnostic pada range member expression dan hasil sync DATABASE_URL=""',
    async () => {
      const doc = await openAndShowFile('db.ts', 'const u = process.env.DATABASE_URL;\n');
      const diags = await waitForDiagnostics(doc.uri, (ds) =>
        ds.some((d) => d.code === 'missing-from-example')
      );
      const warn = diags.find((d) => d.code === 'missing-from-example')!;
      assert.strictEqual(warn.severity, vscode.DiagnosticSeverity.Warning);
      assert.strictEqual(warn.range.start.line, 0);
      assert.strictEqual(warn.range.start.character, 10);

      await vscode.commands.executeCommand('envarchitex.syncEnvExample');
      const exampleUri = workspaceFileUri('.env.example');
      await waitForFileContent(exampleUri, (t) => t.includes('DATABASE_URL=""'));
      return `Range=${warn.range.start.line}:${warn.range.start.character}-${warn.range.end.character}; .env.example contains DATABASE_URL=""`;
    }
  );

  recordCase(
    'TC-03',
    'Deteksi bracket notation process.env["X"] dan destructuring dengan default di TypeScript',
    '3 Warning diagnostics pada range X, PORT, HOST dan sync menghasilkan X="", PORT= # type: number, HOST=""',
    async () => {
      const code = [
        'const x = process.env["X"];',
        'const { PORT = 3000, HOST } = process.env;'
      ].join('\n');
      const doc = await openAndShowFile('destructure.ts', code);
      const diags = await waitForDiagnostics(
        doc.uri,
        (ds) => ds.filter((d) => d.code === 'missing-from-example').length === 3
      );
      const warns = diags.filter((d) => d.code === 'missing-from-example');
      assert.strictEqual(warns.length, 3);
      assert.strictEqual(warns[0].range.start.line, 0);
      assert.strictEqual(warns[1].range.start.line, 1);
      assert.strictEqual(warns[2].range.start.line, 1);

      await vscode.commands.executeCommand('envarchitex.syncEnvExample');
      const exampleUri = workspaceFileUri('.env.example');
      const written = await waitForFileContent(
        exampleUri,
        (t) => t.includes('X=""') && t.includes('PORT= # type: number') && t.includes('HOST=""')
      );
      return `3 warnings at lines [${warns.map((w) => w.range.start.line + 1).join(',')}]; synced X="", PORT= # type: number, HOST="" (${written.length} bytes)`;
    }
  );

  recordCase(
    'TC-04',
    'Deteksi seragam di 9 bahasa polyglot (Python, PHP, Ruby, Go, Rust, Java, C#, C, C++)',
    'Seluruh 9 berkas bahasa memunculkan Warning diagnostic missing-from-example',
    async () => {
      const samples: Array<{ file: string; code: string; key: string }> = [
        { file: 's.py', code: 'import os\nx = os.getenv("PY_KEY")\n', key: 'PY_KEY' },
        { file: 's.php', code: "<?php\n$x = env('PHP_KEY');\n", key: 'PHP_KEY' },
        { file: 's.rb', code: "x = ENV.fetch('RB_KEY', 'a')\n", key: 'RB_KEY' },
        { file: 's.go', code: 'package main\nimport "os"\nfunc f(){ _ = os.Getenv("GO_KEY") }\n', key: 'GO_KEY' },
        { file: 's.rs', code: 'fn f(){ let _ = std::env::var("RS_KEY"); }\n', key: 'RS_KEY' },
        { file: 'S.java', code: 'class S { String f(){ return System.getenv("JAVA_KEY"); } }\n', key: 'JAVA_KEY' },
        { file: 'S.cs', code: 'using System;\nclass S { string f() => Environment.GetEnvironmentVariable("CS_KEY"); }\n', key: 'CS_KEY' },
        { file: 's.c', code: '#include <stdlib.h>\nconst char* f(){ return getenv("C_KEY"); }\n', key: 'C_KEY' },
        { file: 's.cpp', code: '#include <cstdlib>\nconst char* f(){ return std::getenv("CPP_KEY"); }\n', key: 'CPP_KEY' }
      ];
      const verified: string[] = [];
      for (const s of samples) {
        const doc = await openAndShowFile(s.file, s.code);
        const diags = await waitForDiagnostics(doc.uri, (ds) =>
          ds.some((d) => d.code === 'missing-from-example' && d.message.includes(s.key))
        );
        assert.ok(diags.some((d) => d.severity === vscode.DiagnosticSeverity.Warning));
        verified.push(`${s.file}:${s.key}`);
      }
      return `Verified 9/9 languages: ${verified.join(', ')}`;
    }
  );

  recordCase(
    'TC-05',
    'String default pada Python/Ruby tidak menimpa parent numeric cast',
    'int(os.getenv("PORT_PY", "8080")) dan ENV.fetch("PORT_RB", "3000").to_i disimpulkan bertipe number',
    async () => {
      const pyDoc = await openAndShowFile('cfg.py', 'import os\np = int(os.getenv("PORT_PY", "8080"))\n');
      await waitForDiagnostics(pyDoc.uri, (ds) => ds.some((d) => d.code === 'missing-from-example'));
      await vscode.commands.executeCommand('envarchitex.syncEnvExample');

      const rbDoc = await openAndShowFile('cfg.rb', 'p = ENV.fetch("PORT_RB", "3000").to_i\n');
      await waitForDiagnostics(rbDoc.uri, (ds) => ds.some((d) => d.code === 'missing-from-example'));
      await vscode.commands.executeCommand('envarchitex.syncEnvExample');

      const exampleUri = workspaceFileUri('.env.example');
      const written = await waitForFileContent(
        exampleUri,
        (t) => t.includes('PORT_PY= # type: number') && t.includes('PORT_RB= # type: number')
      );
      return `Synced: ${written.split(/\r?\n/).filter((l) => l.includes('PORT_')).join(' | ')}`;
    }
  );

  recordCase(
    'TC-06',
    'PHP getenv($name, true) mengabaikan flag $local_only sebagai tipe boolean',
    'API_KEY tetap disimpulkan sebagai string (API_KEY="")',
    async () => {
      const doc = await openAndShowFile('php_local.php', "<?php\n$k = getenv('API_KEY', true);\n");
      await waitForDiagnostics(doc.uri, (ds) => ds.some((d) => d.code === 'missing-from-example'));
      await vscode.commands.executeCommand('envarchitex.syncEnvExample');

      const exampleUri = workspaceFileUri('.env.example');
      const written = await waitForFileContent(exampleUri, (t) => t.includes('API_KEY=""'));
      assert.ok(!written.includes('API_KEY= # type: boolean'));
      return `Synced API_KEY="" without boolean misclassification`;
    }
  );

  recordCase(
    'TC-07',
    'Penolakan false positive pada komentar, string literal, dan regex literal JS',
    '0 EnvArchitex diagnostics setelah melewati debounce',
    async () => {
      const code = [
        '// process.env.OLD',
        'const msg = "process.env.FAKE";',
        'const re = /process\\.env\\.X/;'
      ].join('\n');
      const doc = await openAndShowFile('traps.js', code);
      await sleep(700);
      const diags = vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === 'EnvArchitex');
      assert.strictEqual(diags.length, 0);
      return `Observed 0 EnvArchitex diagnostics after 700ms`;
    }
  );

  recordCase(
    'TC-08',
    'Unary ! dan kondisi ternary JS tidak memicu false positive boolean',
    'API_KEY dan FAST_MODE keduanya tetap bertipe string ("")',
    async () => {
      const code = [
        'if (!process.env.API_KEY) {}',
        'const t = process.env.FAST_MODE ? 100 : 5000;'
      ].join('\n');
      const doc = await openAndShowFile('unary_ternary.js', code);
      await waitForDiagnostics(
        doc.uri,
        (ds) => ds.filter((d) => d.code === 'missing-from-example').length === 2
      );
      await vscode.commands.executeCommand('envarchitex.syncEnvExample');

      const exampleUri = workspaceFileUri('.env.example');
      const written = await waitForFileContent(
        exampleUri,
        (t) => t.includes('API_KEY=""') && t.includes('FAST_MODE=""')
      );
      assert.ok(!written.includes('# type: boolean'));
      return `Both API_KEY="" and FAST_MODE="" inferred as string`;
    }
  );

  recordCase(
    'TC-09',
    'Fallback operator || dan ?? pada TypeScript menyimpulkan number dan boolean',
    'A= # type: number dan B= # type: boolean pada .env.example',
    async () => {
      const code = 'const a = process.env.A || 8080;\nconst b = process.env.B ?? false;\n';
      const doc = await openAndShowFile('fallback.ts', code);
      await waitForDiagnostics(
        doc.uri,
        (ds) => ds.filter((d) => d.code === 'missing-from-example').length === 2
      );
      await vscode.commands.executeCommand('envarchitex.syncEnvExample');

      const exampleUri = workspaceFileUri('.env.example');
      await waitForFileContent(
        exampleUri,
        (t) => t.includes('A= # type: number') && t.includes('B= # type: boolean')
      );
      return `Synced A= # type: number and B= # type: boolean`;
    }
  );

  recordCase(
    'TC-10',
    'Rust chained .unwrap().parse::<T>() menyimpulkan number dan boolean (depth <= 8)',
    'B= # type: number dan C= # type: boolean pada .env.example',
    async () => {
      const code = [
        'fn main() {',
        '    let b = std::env::var("B").unwrap().parse::<u16>().unwrap();',
        '    let c = std::env::var("C").unwrap().parse::<bool>().unwrap();',
        '}'
      ].join('\n');
      const doc = await openAndShowFile('chain.rs', code);
      await waitForDiagnostics(
        doc.uri,
        (ds) => ds.filter((d) => d.code === 'missing-from-example').length === 2
      );
      await vscode.commands.executeCommand('envarchitex.syncEnvExample');

      const exampleUri = workspaceFileUri('.env.example');
      await waitForFileContent(
        exampleUri,
        (t) => t.includes('B= # type: number') && t.includes('C= # type: boolean')
      );
      return `Synced B= # type: number and C= # type: boolean`;
    }
  );

  recordCase(
    'TC-11',
    'Diagnostic missing-from-local ketika variabel ada di .env.example tetapi tidak di .env',
    "Information diagnostic 'Environment variable 'ONLY_IN_EXAMPLE' has no value in local .env.'",
    async () => {
      await resetWorkspaceFiles({
        envContent: '',
        exampleContent: 'ONLY_IN_EXAMPLE=""\n'
      });
      const doc = await openAndShowFile('local_check.js', 'const v = process.env.ONLY_IN_EXAMPLE;\n');
      const diags = await waitForDiagnostics(doc.uri, (ds) =>
        ds.some((d) => d.code === 'missing-from-local')
      );
      const warns = diags.filter((d) => d.code === 'missing-from-example');
      const info = diags.find((d) => d.code === 'missing-from-local')!;
      assert.strictEqual(warns.length, 0);
      assert.strictEqual(info.severity, vscode.DiagnosticSeverity.Information);
      assert.strictEqual(
        info.message,
        "Environment variable 'ONLY_IN_EXAMPLE' has no value in local .env."
      );
      return `Information diagnostic="${info.message}" (0 missing-from-example warnings)`;
    }
  );

  recordCase(
    'TC-12',
    'Quick Fix lightbulb menawarkan aksi tunggal, batch, dan tambah ke .env lalu membersihkan diagnostic',
    'CodeActions memuat Add single, Add 2 missing variables, dan Add to .env; eksekusi memperbarui file dan menghapus diagnostic',
    async () => {
      const code = 'const a = process.env.VAR_ONE;\nconst b = process.env.VAR_TWO;\n';
      const doc = await openAndShowFile('quickfix.js', code);
      await waitForDiagnostics(
        doc.uri,
        (ds) =>
          ds.filter((d) => d.code === 'missing-from-example').length === 2 &&
          ds.filter((d) => d.code === 'missing-from-local').length === 2
      );

      const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
        'vscode.executeCodeActionProvider',
        doc.uri,
        new vscode.Range(0, 0, 1, 35)
      );
      assert.ok(actions && actions.length > 0, 'Expected Quick Fix actions');
      const titles = actions.map((a) => a.title);

      assert.ok(titles.includes("Add 'VAR_ONE' to .env.example"), `Missing single fix: ${titles.join(', ')}`);
      assert.ok(titles.includes('Add 2 missing variables to .env.example'), `Missing batch fix: ${titles.join(', ')}`);
      assert.ok(titles.includes("Add 'VAR_ONE' to .env (empty placeholder)"), `Missing env fix: ${titles.join(', ')}`);

      const batchExample = actions.find((a) => a.title === 'Add 2 missing variables to .env.example')!;
      await vscode.commands.executeCommand(
        batchExample.command!.command,
        ...(batchExample.command!.arguments ?? [])
      );

      for (const key of ['VAR_ONE', 'VAR_TWO']) {
        const envFix = actions.find((a) => a.title === `Add '${key}' to .env (empty placeholder)`)!;
        await vscode.commands.executeCommand(
          envFix.command!.command,
          ...(envFix.command!.arguments ?? [])
        );
      }

      const exampleText = await waitForFileContent(
        workspaceFileUri('.env.example'),
        (t) => t.includes('VAR_ONE=""') && t.includes('VAR_TWO=""')
      );
      const envText = await waitForFileContent(
        workspaceFileUri('.env'),
        (t) => t.includes('VAR_ONE=""') && t.includes('VAR_TWO=""')
      );
      await waitForDiagnostics(doc.uri, (ds) => ds.length === 0);

      assert.ok(exampleText.includes('VAR_ONE=""') && envText.includes('VAR_TWO=""'));
      return `Offered ${actions.length} actions; executed batch .env.example + .env Quick Fixes; diagnostics cleared (0)`;
    }
  );

  recordCase(
    'TC-13',
    'Format output EnvExampleWriter dengan header # Added by EnvArchitex dan inline type comments',
    '.env.example memuat # Added by EnvArchitex, STR_VAR="", NUM_VAR= # type: number, BOOL_VAR= # type: boolean',
    async () => {
      const code = [
        'const s = process.env.STR_VAR;',
        'const n = parseInt(process.env.NUM_VAR, 10);',
        'const b = process.env.BOOL_VAR === "true";'
      ].join('\n');
      const doc = await openAndShowFile('format.js', code);
      await waitForDiagnostics(
        doc.uri,
        (ds) => ds.filter((d) => d.code === 'missing-from-example').length === 3
      );
      await vscode.commands.executeCommand('envarchitex.syncEnvExample');

      const written = await waitForFileContent(
        workspaceFileUri('.env.example'),
        (t) =>
          t.includes('# Added by EnvArchitex') &&
          t.includes('STR_VAR=""') &&
          t.includes('NUM_VAR= # type: number') &&
          t.includes('BOOL_VAR= # type: boolean')
      );
      return `Formatted output verified (${written.trim().split(/\r?\n/).length} lines)`;
    }
  );

  recordCase(
    'TC-14',
    'Invariant keamanan NFR-01: nilai .env dan blok PEM multi-baris tidak pernah bocor ke .env.example',
    '.env.example memuat key API_SECRET dan PRIVATE_KEY tanpa SECRET_MARKER_xyz123 atau baris PEM',
    async () => {
      const envPayload = [
        'API_SECRET=SECRET_MARKER_xyz123',
        'PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----',
        'MIIE_SECRET_LINE',
        '-----END RSA PRIVATE KEY-----"'
      ].join('\n') + '\n';
      await resetWorkspaceFiles({ envContent: envPayload, exampleContent: '' });

      await vscode.commands.executeCommand('envarchitex.syncExampleFromEnv');
      const written = await waitForFileContent(
        workspaceFileUri('.env.example'),
        (t) => t.includes('API_SECRET=') && t.includes('PRIVATE_KEY=')
      );

      assert.ok(!written.includes('SECRET_MARKER_xyz123'), 'Secret value leaked!');
      assert.ok(!written.includes('MIIE_SECRET_LINE'), 'Multi-line PEM body leaked!');
      assert.ok(!written.includes('BEGIN RSA PRIVATE KEY'), 'PEM header leaked!');
      return `Keys API_SECRET & PRIVATE_KEY synced with 0 secret/PEM leaks`;
    }
  );

  recordCase(
    'TC-15',
    'Auto-sync three-way chaining: Code -> .env.example -> .env dan .env -> .env.example saat save',
    'Save .js mengisi AUTO_KEY ke .env.example & .env; save .env menambah FROM_LOCAL="" ke .env.example tanpa secret999',
    async () => {
      await resetWorkspaceFiles({
        settings: {
          syncMode: 'auto',
          'syncEnvFromExample.mode': 'auto',
          'syncExampleFromEnv.mode': 'auto'
        }
      });

      const jsDoc = await openAndShowFile('auto.js', 'const x = 1;\n');
      await applyAndSaveEdit(jsDoc, 'const x = process.env.AUTO_KEY;\n');

      await waitForFileContent(workspaceFileUri('.env.example'), (t) => t.includes('AUTO_KEY=""'));
      await waitForFileContent(workspaceFileUri('.env'), (t) => t.includes('AUTO_KEY=""'));

      const envDoc = await vscode.workspace.openTextDocument(workspaceFileUri('.env'));
      await vscode.window.showTextDocument(envDoc, { preview: false });
      const prevEnv = envDoc.getText();
      await applyAndSaveEdit(envDoc, `${prevEnv}FROM_LOCAL=secret999\n`);

      const finalExample = await waitForFileContent(workspaceFileUri('.env.example'), (t) =>
        t.includes('FROM_LOCAL=""')
      );
      assert.ok(!finalExample.includes('secret999'), 'Value secret999 leaked to .env.example!');
      return `Chained Code->.env.example->.env for AUTO_KEY and .env->.env.example for FROM_LOCAL (secret999 excluded)`;
    }
  );

  recordCase(
    'TC-16',
    'Dirty-buffer deferral: tidak menimpa .env.example yang memiliki unsaved edit hingga user menyimpannya',
    '.env.example tidak ditimpa saat isDirty=true; DEFERRED_KEY otomatis ditulis setelah .env.example di-save',
    async () => {
      await resetWorkspaceFiles({
        exampleContent: '# Initial\n',
        settings: { syncMode: 'auto' }
      });

      const exampleUri = workspaceFileUri('.env.example');
      const exampleDoc = await vscode.workspace.openTextDocument(exampleUri);
      await vscode.window.showTextDocument(exampleDoc, { preview: false });

      const dirtyEdit = new vscode.WorkspaceEdit();
      dirtyEdit.insert(exampleUri, new vscode.Position(1, 0), '# Unsaved user comment\n');
      const applied = await vscode.workspace.applyEdit(dirtyEdit);
      assert.ok(applied && exampleDoc.isDirty, 'Expected .env.example to become dirty');

      const jsDoc = await openAndShowFile('deferred.js', 'const a = 1;\n');
      await applyAndSaveEdit(jsDoc, 'const a = process.env.DEFERRED_KEY;\n');

      await sleep(700);
      const diskWhileDirty = fs.readFileSync(exampleUri.fsPath, 'utf8');
      assert.ok(
        !diskWhileDirty.includes('DEFERRED_KEY'),
        'Disk .env.example should NOT be overwritten while buffer is dirty'
      );

      await exampleDoc.save();
      const diskAfterSave = await waitForFileContent(
        exampleUri,
        (t) => t.includes('# Unsaved user comment') && t.includes('DEFERRED_KEY=""')
      );
      assert.ok(diskAfterSave.includes('DEFERRED_KEY=""'));
      return `Deferred write while dirty; flushed DEFERRED_KEY="" after user saved .env.example`;
    }
  );

  recordCase(
    'TC-17',
    'Workspace-relative ignore globs tidak salah mengabaikan direktori induk bernama build/',
    'c:/tmp/build/my-app/src/index.ts tidak di-ignore, sedangkan <workspace>/build/out.js di-ignore (0 diagnostics)',
    async () => {
      const matcher = compileGlobs(['**/build/**', '**/out/**'], true);
      assert.strictEqual(matcher('c:/tmp/build/my-app/src/index.ts', 'src/index.ts'), false);
      assert.strictEqual(matcher('c:/tmp/build/my-app/build/out.js', 'build/out.js'), true);

      const ignoredDoc = await openAndShowFile('build/ignored.js', 'const x = process.env.IGNORED_VAR;\n');
      await sleep(650);
      const diags = vscode.languages
        .getDiagnostics(ignoredDoc.uri)
        .filter((d) => d.source === 'EnvArchitex');
      assert.strictEqual(diags.length, 0);
      return `Parent build/ allowed (false), workspace build/out.js ignored (true), editor diagnostics=0`;
    }
  );

  recordCase(
    'TC-18',
    'Batch scanWorkspace, syncWorkspace lintas berkas tertutup, dan cancellation token handling',
    'scanWorkspace mendiagnosis berkas tertutup, syncWorkspace menyinkronkan key, dan cancelled token berhenti bersih',
    async () => {
      await resetWorkspaceFiles({
        files: {
          'closed/a.ts': 'const a = process.env.WS_TS_KEY;\n',
          'closed/b.py': 'import os\nb = int(os.getenv("WS_PY_PORT", "8080"))\n',
          'closed/c.go': 'package main\nimport "os"\nfunc g(){ _ = os.Getenv("WS_GO_KEY") }\n'
        }
      });

      await vscode.commands.executeCommand('envarchitex.scanWorkspace');
      await waitForDiagnostics(workspaceFileUri('closed/a.ts'), (ds) =>
        ds.some((d) => d.code === 'missing-from-example' && d.message.includes('WS_TS_KEY'))
      );
      await waitForDiagnostics(workspaceFileUri('closed/b.py'), (ds) =>
        ds.some((d) => d.code === 'missing-from-example' && d.message.includes('WS_PY_PORT'))
      );
      await waitForDiagnostics(workspaceFileUri('closed/c.go'), (ds) =>
        ds.some((d) => d.code === 'missing-from-example' && d.message.includes('WS_GO_KEY'))
      );

      await vscode.commands.executeCommand('envarchitex.syncWorkspace');
      await waitForFileContent(
        workspaceFileUri('.env.example'),
        (t) =>
          t.includes('WS_TS_KEY=""') &&
          t.includes('WS_PY_PORT= # type: number') &&
          t.includes('WS_GO_KEY=""')
      );

      // Verify CancellationToken handling directly against AutoSyncCoordinator.runSyncBatch
      const folder = getWorkspaceFolder();
      const noopOut = {
        name: 'cancel-test',
        append() {},
        appendLine() {},
        replace() {},
        clear() {},
        show() {},
        hide() {},
        dispose() {}
      } as unknown as vscode.OutputChannel;
      const settings = new Settings();
      const fileFilter = new FileFilter(settings);
      const envarchitexDir = path.resolve(__dirname, '..', '..', '..');
      const pm = new ParserManager(
        { extensionUri: vscode.Uri.file(envarchitexDir) } as unknown as vscode.ExtensionContext,
        noopOut
      );
      const inf = new TypeInferenceEngine();
      const scanner = new EnvReferenceScanner(pm, inf);
      const envParser = new EnvFileParser();
      const envWs = new EnvWorkspace(envParser, settings, noopOut);
      const writer = new EnvExampleWriter(envParser, settings, noopOut);
      const coord = new AutoSyncCoordinator(scanner, envWs, writer, envParser, fileFilter, inf, settings, noopOut);

      const cts = new vscode.CancellationTokenSource();
      cts.cancel();
      const completed = await coord.runSyncBatch(
        [
          {
            uri: vscode.Uri.file(path.join(folder.uri.fsPath, 'closed/a.ts')),
            languageId: 'typescript',
            text: 'const a = process.env.WS_TS_KEY;'
          }
        ],
        cts.token
      );
      assert.strictEqual(completed, false);

      cts.dispose();
      coord.dispose();
      envWs.dispose();
      pm.dispose();
      fileFilter.dispose();
      settings.dispose();

      return `scanWorkspace populated 3 closed files; syncWorkspace wrote WS_TS_KEY, WS_PY_PORT, WS_GO_KEY; cancelled runSyncBatch returned false`;
    }
  );
});
