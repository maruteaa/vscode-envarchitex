import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Parser, Language, Query, type Node } from 'web-tree-sitter';
import {
  queryFor,
  isValidEnvKey,
  stripStringQuotes,
  type GrammarTag
} from '../parsing/queries.js';
import { TypeInferenceEngine, type EnvType } from '../detection/TypeInferenceEngine.js';

interface ExtractedMatch {
  key: string;
  type: EnvType;
  range: {
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  };
}

const WASM_DIR = path.resolve(__dirname, '../../dist/resources');
const TEST_FILES_DIR = path.resolve(__dirname, '../../../test files');

const inference = new TypeInferenceEngine();
const grammarCache = new Map<GrammarTag, { parser: Parser; query: Query }>();
let parserReady = false;

async function scanSnippet(tag: GrammarTag, src: string): Promise<ExtractedMatch[]> {
  if (!parserReady) {
    await Parser.init();
    parserReady = true;
  }
  let cached = grammarCache.get(tag);
  if (!cached) {
    const wasmPath = path.join(WASM_DIR, `tree-sitter-${tag}.wasm`);
    const lang = await Language.load(wasmPath);
    const parser = new Parser();
    parser.setLanguage(lang);
    const query = new Query(lang, queryFor(tag));
    cached = { parser, query };
    grammarCache.set(tag, cached);
  }

  const tree = cached.parser.parse(src);
  assert.ok(tree, `expected non-null parse tree for ${tag}`);
  try {
    const out: ExtractedMatch[] = [];
    for (const m of cached.query.matches(tree.rootNode)) {
      let ref: Node | null = null;
      let name: Node | null = null;
      let nameStr: Node | null = null;
      let def: Node | null = null;
      for (const c of m.captures) {
        if (c.name === 'ref') {
          ref = c.node;
        } else if (c.name === 'var_name') {
          name = c.node;
        } else if (c.name === 'var_name_string') {
          nameStr = c.node;
        } else if (c.name === 'default_value') {
          def = c.node;
        }
      }
      if (!ref) {
        continue;
      }
      const key = name ? name.text : nameStr ? stripStringQuotes(nameStr.text) : '';
      if (!key || !isValidEnvKey(key)) {
        continue;
      }
      out.push({
        key,
        type: inference.infer(ref, def, tag),
        range: {
          startRow: ref.startPosition.row,
          startCol: ref.startPosition.column,
          endRow: ref.endPosition.row,
          endCol: ref.endPosition.column
        }
      });
    }
    out.sort((a, b) => {
      const rowDiff = a.range.startRow - b.range.startRow;
      return rowDiff !== 0 ? rowDiff : a.range.startCol - b.range.startCol;
    });
    return out;
  } finally {
    tree.delete();
  }
}

suite('Queries & TypeInferenceEngine', () => {
  test('B-01: PHP env() default values unwrap (argument) and handle encapsed_string', async () => {
    const matches = await scanSnippet(
      'php',
      `<?php $a = env('A', true); $b = env('B', 3600); $c = env("C", "true"); $d = env('D');`
    );
    assert.deepStrictEqual(
      matches.map((m) => [m.key, m.type]),
      [
        ['A', 'boolean'],
        ['B', 'number'],
        ['C', 'boolean'],
        ['D', 'string']
      ]
    );
  });

  test('F-05 & F-06: PHP intval/floatval/boolval infer types and getenv($name, true) stays string', async () => {
    const matches = await scanSnippet(
      'php',
      `<?php $p = intval(getenv("PORT")); $r = floatval(getenv("RATE")); $f = boolval(getenv("FLAG")); $k = getenv("API_KEY", true);`
    );
    assert.deepStrictEqual(
      matches.map((m) => [m.key, m.type]),
      [
        ['PORT', 'number'],
        ['RATE', 'number'],
        ['FLAG', 'boolean'],
        ['API_KEY', 'string']
      ]
    );
  });

  test('B-02: string defaults in Python and Ruby do not short-circuit parent casts', async () => {
    const py = await scanSnippet('python', `import os\np = int(os.getenv("PORT", "8080"))`);
    assert.deepStrictEqual(
      py.map((m) => [m.key, m.type]),
      [['PORT', 'number']]
    );

    const rb = await scanSnippet('ruby', `p = ENV.fetch("PORT", "3000").to_i`);
    assert.deepStrictEqual(
      rb.map((m) => [m.key, m.type]),
      [['PORT', 'number']]
    );
  });

  test('B-03: JS/TS || and ?? fallback literals infer number and boolean', async () => {
    const js = await scanSnippet(
      'javascript',
      `const a = process.env.A || 8080; const b = process.env.B ?? false; const c = process.env.C || 'str';`
    );
    assert.deepStrictEqual(
      js.map((m) => [m.key, m.type]),
      [
        ['A', 'number'],
        ['B', 'boolean'],
        ['C', 'string']
      ]
    );
  });

  test('B-04: Go and Ruby == comparisons only infer boolean against boolean literals', async () => {
    const go = await scanSnippet(
      'go',
      `package main\nimport "os"\nfunc main(){ a := os.Getenv("GO_ENV") == "production"; b := os.Getenv("FLAG") == "true"; _, _ = a, b }`
    );
    assert.deepStrictEqual(
      go.map((m) => [m.key, m.type]),
      [
        ['GO_ENV', 'string'],
        ['FLAG', 'boolean']
      ]
    );

    const rb = await scanSnippet(
      'ruby',
      `a = ENV['RAILS_ENV'] == 'staging'\nb = ENV['ENABLE_SSL'] == 'true'`
    );
    assert.deepStrictEqual(
      rb.map((m) => [m.key, m.type]),
      [
        ['RAILS_ENV', 'string'],
        ['ENABLE_SSL', 'boolean']
      ]
    );
  });

  test('B-05: Java valueOf/equals and C# bool.Parse/int.Parse disambiguate types', async () => {
    const java = await scanSnippet(
      'java',
      `class T { void m(){ boolean a = Boolean.valueOf(System.getenv("FLAG")); int n = Integer.valueOf(System.getenv("PORT")); boolean b = "production".equals(System.getenv("APP_ENV")); boolean c = "TRUE".equalsIgnoreCase(System.getenv("CLUSTER")); } }`
    );
    assert.deepStrictEqual(
      java.map((m) => [m.key, m.type]),
      [
        ['FLAG', 'boolean'],
        ['PORT', 'number'],
        ['APP_ENV', 'string'],
        ['CLUSTER', 'boolean']
      ]
    );

    const cs = await scanSnippet(
      'c-sharp',
      `class T { void M(){ var a = bool.Parse(Environment.GetEnvironmentVariable("FLAG")); var b = int.Parse(Environment.GetEnvironmentVariable("PORT")); } }`
    );
    assert.deepStrictEqual(
      cs.map((m) => [m.key, m.type]),
      [
        ['FLAG', 'boolean'],
        ['PORT', 'number']
      ]
    );
  });

  test('B-06: JS unary ! does not coerce string env vars to boolean', async () => {
    const js = await scanSnippet('javascript', `if (!process.env.API_KEY) { throw new Error(); }`);
    assert.deepStrictEqual(
      js.map((m) => [m.key, m.type]),
      [['API_KEY', 'string']]
    );
  });

  test('B-07: JS ternary condition does not inherit branch literal types', async () => {
    const js = await scanSnippet('javascript', `const t = process.env.FAST_MODE ? 100 : 5000;`);
    assert.deepStrictEqual(
      js.map((m) => [m.key, m.type]),
      [['FAST_MODE', 'string']]
    );
  });

  test('B-08: Rust chained unwrap().parse() and turbofish .parse::<T>()', async () => {
    const rs = await scanSnippet(
      'rust',
      `fn main(){ let a: u16 = std::env::var("A").unwrap().parse().unwrap(); let b = std::env::var("B").unwrap().parse::<u16>().unwrap(); let c = std::env::var("C").unwrap().parse::<bool>().unwrap(); }`
    );
    assert.deepStrictEqual(
      rs.map((m) => [m.key, m.type]),
      [
        ['A', 'number'],
        ['B', 'number'],
        ['C', 'boolean']
      ]
    );
  });

  test('B-09: JS Number.parseInt and Number.parseFloat', async () => {
    const js = await scanSnippet(
      'javascript',
      `const p = Number.parseInt(process.env.PORT, 10); const f = Number.parseFloat(process.env.RATE);`
    );
    assert.deepStrictEqual(
      js.map((m) => [m.key, m.type]),
      [
        ['PORT', 'number'],
        ['RATE', 'number']
      ]
    );
  });

  test('B-10 & B-11: JS destructuring defaults and per-identifier ranges', async () => {
    const js = await scanSnippet(
      'javascript',
      `const {\n  PORT = 3000,\n  HOST,\n  ENABLED: isEnabled = false\n} = process.env;`
    );
    assert.deepStrictEqual(
      js.map((m) => [m.key, m.type]),
      [
        ['PORT', 'number'],
        ['HOST', 'string'],
        ['ENABLED', 'boolean']
      ]
    );
    assert.strictEqual(js[0].range.startRow, 1);
    assert.strictEqual(js[0].range.endRow, 1);
    assert.strictEqual(js[1].range.startRow, 2);
    assert.strictEqual(js[1].range.endRow, 2);
    assert.strictEqual(js[2].range.startRow, 3);
    assert.strictEqual(js[2].range.endRow, 3);
  });

  test('B-12: Rust rejects non-env paths and non-first string args', async () => {
    const rs = await scanSnippet(
      'rust',
      `fn main(){ let a = config::var("NOT_ENV"); let b = var(1, "SECOND_ARG"); }`
    );
    assert.strictEqual(rs.length, 0);
  });

  test('B-13: Python triple-quoted env key is extracted', async () => {
    const py = await scanSnippet('python', `import os\na = os.getenv("""TRIPLE_KEY""")`);
    assert.deepStrictEqual(
      py.map((m) => m.key),
      ['TRIPLE_KEY']
    );
  });

  test('Regression guard: all 11 fixture files detect expected unique key counts', async () => {
    const expectedCounts: Array<{ file: string; tag: GrammarTag; count: number }> = [
      { file: 'test_js.js', tag: 'javascript', count: 11 },
      { file: 'test_ts.ts', tag: 'typescript', count: 11 },
      { file: 'test_tsx.tsx', tag: 'tsx', count: 7 },
      { file: 'test_py.py', tag: 'python', count: 11 },
      { file: 'test_rs.rs', tag: 'rust', count: 7 },
      { file: 'test_php.php', tag: 'php', count: 11 },
      { file: 'test_go.go', tag: 'go', count: 8 },
      { file: 'test_rb.rb', tag: 'ruby', count: 8 },
      { file: 'TestJava.java', tag: 'java', count: 6 },
      { file: 'test_cs.cs', tag: 'c-sharp', count: 6 },
      { file: 'test_cpp.cpp', tag: 'cpp', count: 6 }
    ];

    for (const item of expectedCounts) {
      const src = fs.readFileSync(path.join(TEST_FILES_DIR, item.file), 'utf8');
      const matches = await scanSnippet(item.tag, src);
      const uniqueKeys = new Set(matches.map((m) => m.key));
      assert.strictEqual(
        uniqueKeys.size,
        item.count,
        `${item.file} expected ${item.count} keys, got ${uniqueKeys.size}`
      );
    }
  });
});

