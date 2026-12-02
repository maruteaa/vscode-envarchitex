import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface FixtureMeta {
  name: string;
  filePath: string;
  languageId: string;
  targetLines: number;
  actualLines: number;
  bytes: number;
  exceedsDefaultMaxFileBytes: boolean;
}

const DEFAULT_MAX_FILE_BYTES = 1_048_576;

function generateTypeScriptLines(targetLines: number): string {
  const lines: string[] = [
    '// Deterministic synthetic Express/TypeScript benchmark fixture',
    "import type { Request, Response } from 'express';"
  ];

  if (targetLines === 10) {
    lines.push(
      'export function registerRoute0(req: Request, res: Response) {',
      '  const port = parseInt(process.env.PORT_0, 10) || 3000;',
      "  const debug = process.env.DEBUG_0 === 'true';",
      '  const apiUrl = process.env.API_URL_0;',
      '  // Trap: process.env.IGNORED_COMMENT_0',
      '  const hint = "Trap: process.env.IGNORED_STR_0";',
      '  return res.json({ port, debug, apiUrl, hint, path: req.path });',
      '}'
    );
    return lines.join('\n');
  }

  let blockIdx = 0;
  while (lines.length < targetLines) {
    const n = blockIdx++;
    const block = [
      `export function handleServiceBlock_${n}(req: Request, res: Response) {`,
      `  const port_${n} = parseInt(process.env.PORT_${n}, 10) || ${3000 + (n % 1000)};`,
      `  const debug_${n} = process.env.DEBUG_${n} === 'true';`,
      `  const apiUrl_${n} = process.env.API_URL_${n} || 'https://api.example.com';`,
      `  const { SERVICE_KEY_${n}, SERVICE_TIMEOUT_${n} = 5000 } = process.env;`,
      `  // Comment trap: process.env.TRAP_COMMENT_${n}`,
      `  const trapStr_${n} = 'String trap: process.env.TRAP_STR_${n}';`,
      `  const trapRe_${n} = /process\\.env\\.TRAP_RE_${n}/;`,
      `  if (!process.env.REQUIRED_TOKEN_${n}) {`,
      `    return res.status(500).json({ error: 'missing token' });`,
      `  }`,
      `  return res.json({`,
      `    port: port_${n},`,
      `    debug: debug_${n},`,
      `    apiUrl: apiUrl_${n},`,
      `    key: SERVICE_KEY_${n},`,
      `    timeout: SERVICE_TIMEOUT_${n},`,
      `    trapStr: trapStr_${n},`,
      `    reOk: trapRe_${n}.test(req.path)`,
      `  });`
    ];
    for (const line of block) {
      if (lines.length >= targetLines - 1) {
        break;
      }
      lines.push(line);
    }
    if (lines.length < targetLines) {
      lines.push('}');
    }
  }

  return lines.slice(0, targetLines).join('\n');
}

function generatePythonLines(targetLines: number): string {
  const lines: string[] = [
    '"""Deterministic synthetic Python benchmark fixture."""',
    'import os'
  ];

  let blockIdx = 0;
  while (lines.length < targetLines) {
    const n = blockIdx++;
    const block = [
      `def build_block_${n}():`,
      `    port = int(os.getenv("PORT_${n}", "8000"))`,
      `    debug = os.getenv("DEBUG_${n}", "false") == "true"`,
      `    api_url = os.environ.get("API_URL_${n}", "https://api.example.com")`,
      `    token = os.environ["SERVICE_TOKEN_${n}"]`,
      `    # Comment trap: os.getenv("TRAP_COMMENT_${n}")`,
      `    hint = "String trap: os.environ['TRAP_STR_${n}']"`,
      `    return {`,
      `        "port": port,`,
      `        "debug": debug,`,
      `        "api_url": api_url,`,
      `        "token": token,`,
      `        "hint": hint,`,
      `    }`
    ];
    for (const line of block) {
      if (lines.length >= targetLines) {
        break;
      }
      lines.push(line);
    }
  }

  return lines.slice(0, targetLines).join('\n');
}

function generateRustLines(targetLines: number): string {
  const lines: string[] = [
    '// Deterministic synthetic Rust benchmark fixture',
    'use std::env;'
  ];

  let blockIdx = 0;
  while (lines.length < targetLines) {
    const n = blockIdx++;
    const block = [
      `pub fn load_block_${n}() -> (u16, bool, String) {`,
      `    let port = env::var("PORT_${n}").unwrap().parse::<u16>().unwrap();`,
      `    let debug = env::var("DEBUG_${n}").unwrap().parse::<bool>().unwrap();`,
      `    let api_url = env::var("API_URL_${n}").unwrap_or_default();`,
      `    // Comment trap: std::env::var("TRAP_COMMENT_${n}")`,
      `    let _hint = "String trap: std::env::var(\\"TRAP_STR_${n}\\")";`,
      `    (port, debug, api_url)`,
      `}`
    ];
    for (const line of block) {
      if (lines.length >= targetLines) {
        break;
      }
      lines.push(line);
    }
  }

  return lines.slice(0, targetLines).join('\n');
}

function main(): void {
  const rootDir = path.resolve(__dirname, '..');
  const fixturesDir = path.join(rootDir, 'benchmarks', 'fixtures');
  fs.mkdirSync(fixturesDir, { recursive: true });

  const specs: Array<{ name: string; languageId: string; targetLines: number; content: string }> = [
    { name: 'ts-10.ts', languageId: 'typescript', targetLines: 10, content: generateTypeScriptLines(10) },
    { name: 'ts-100.ts', languageId: 'typescript', targetLines: 100, content: generateTypeScriptLines(100) },
    { name: 'ts-1000.ts', languageId: 'typescript', targetLines: 1000, content: generateTypeScriptLines(1000) },
    { name: 'ts-10000.ts', languageId: 'typescript', targetLines: 10000, content: generateTypeScriptLines(10000) },
    { name: 'ts-100000.ts', languageId: 'typescript', targetLines: 100000, content: generateTypeScriptLines(100000) },
    { name: 'py-1000.py', languageId: 'python', targetLines: 1000, content: generatePythonLines(1000) },
    { name: 'rs-1000.rs', languageId: 'rust', targetLines: 1000, content: generateRustLines(1000) }
  ];

  const manifest: FixtureMeta[] = [];
  for (const spec of specs) {
    const filePath = path.join(fixturesDir, spec.name);
    fs.writeFileSync(filePath, spec.content, 'utf8');
    const actualLines = spec.content.split('\n').length;
    assert.strictEqual(
      actualLines,
      spec.targetLines,
      `${spec.name} expected ${spec.targetLines} lines, got ${actualLines}`
    );
    const bytes = Buffer.byteLength(spec.content, 'utf8');
    manifest.push({
      name: spec.name,
      filePath,
      languageId: spec.languageId,
      targetLines: spec.targetLines,
      actualLines,
      bytes,
      exceedsDefaultMaxFileBytes: bytes > DEFAULT_MAX_FILE_BYTES
    });
  }

  fs.writeFileSync(
    path.join(fixturesDir, 'manifest.json'),
    JSON.stringify({ defaultMaxFileBytes: DEFAULT_MAX_FILE_BYTES, fixtures: manifest }, null, 2) + '\n',
    'utf8'
  );

  for (const m of manifest) {
    console.log(
      `[fixtures] ${m.name}: ${m.actualLines} lines, ${m.bytes} bytes (exceedsMaxFileBytes=${m.exceedsDefaultMaxFileBytes})`
    );
  }
}

main();
