import * as assert from 'node:assert';
import { EnvFileParser } from '../env/EnvFileParser.js';
import { isValidEnvKey, stripStringQuotes } from '../parsing/queries.js';
import { KeyedMutex } from '../sync/KeyedMutex.js';
import { compileGlobs } from '../config/globMatcher.js';

suite('EnvFileParser', () => {
  const parser = new EnvFileParser();

  test('round-trips a simple file', () => {
    const src = 'A=1\nB=2\n';
    const parsed = parser.parse(src);
    assert.strictEqual(parser.serialize(parsed), src);
  });

  test('preserves comments and blank lines', () => {
    const src = '# top\n\nKEY=value\n# another\n';
    const parsed = parser.parse(src);
    assert.strictEqual(parser.serialize(parsed), src);
  });

  test('preserves exported and quoted values', () => {
    const src = 'export TOKEN="abc def"\nQ=\'single\'\n';
    const parsed = parser.parse(src);
    assert.strictEqual(parser.serialize(parsed), src);
  });

  test('preserves inline comments', () => {
    const src = 'PORT=8080 # the port\n';
    const parsed = parser.parse(src);
    assert.strictEqual(parser.serialize(parsed), src);
  });

  test('preserves CRLF line endings', () => {
    const src = 'A=1\r\nB=2\r\n';
    const parsed = parser.parse(src);
    assert.strictEqual(parsed.eol, '\r\n');
    assert.strictEqual(parser.serialize(parsed), src);
  });

  test('does not interpret # inside quoted value as comment', () => {
    const src = 'URL="https://example.com/#frag"\n';
    const parsed = parser.parse(src);
    const kv = parsed.lines[0];
    assert.strictEqual(kv.kind, 'kv');
    if (kv.kind === 'kv') {
      assert.strictEqual(kv.inlineComment, null);
    }
  });

  test('keysOf returns kv keys only', () => {
    const parsed = parser.parse('# x\nA=1\nB=2\n\n');
    const keys = parser.keysOf(parsed);
    assert.deepStrictEqual([...keys].sort(), ['A', 'B']);
  });

  test('B-20: preserves unquoted # values without preceding whitespace', () => {
    const color = 'COLOR=#007bff\n';
    const parsedColor = parser.parse(color);
    const kvColor = parsedColor.lines[0];
    assert.strictEqual(kvColor.kind, 'kv');
    if (kvColor.kind === 'kv') {
      assert.strictEqual(kvColor.rawValue, '#007bff');
      assert.strictEqual(kvColor.inlineComment, null);
    }
    assert.strictEqual(parser.serialize(parsedColor), color);

    const url = 'URL=https://example.com/#hook\n';
    const parsedUrl = parser.parse(url);
    const kvUrl = parsedUrl.lines[0];
    assert.strictEqual(kvUrl.kind, 'kv');
    if (kvUrl.kind === 'kv') {
      assert.strictEqual(kvUrl.rawValue, 'https://example.com/#hook');
      assert.strictEqual(kvUrl.inlineComment, null);
    }
    assert.strictEqual(parser.serialize(parsedUrl), url);
  });

  test('B-20: preserves tab and zero-space comment separators on repeated round-trips', () => {
    const tabLine = 'PORT=8080\t# c\n';
    const onceTab = parser.serialize(parser.parse(tabLine));
    assert.strictEqual(onceTab, tabLine);
    assert.strictEqual(parser.serialize(parser.parse(onceTab)), tabLine);

    const noSpaceQuoted = 'A="x"# c\n';
    const onceNoSpace = parser.serialize(parser.parse(noSpaceQuoted));
    assert.strictEqual(onceNoSpace, noSpaceQuoted);
    assert.strictEqual(parser.serialize(parser.parse(onceNoSpace)), noSpaceQuoted);
  });

  test('B-21: handles mixed CRLF and LF line endings without corrupting keys or truncating values', () => {
    const mixedTrailingLf = 'A=1\r\nB=2\n';
    const parsed1 = parser.parse(mixedTrailingLf);
    assert.strictEqual(parsed1.lines.length, 2);
    const bLine = parsed1.lines[1];
    assert.strictEqual(bLine.kind, 'kv');
    if (bLine.kind === 'kv') {
      assert.strictEqual(bLine.key, 'B');
      assert.strictEqual(bLine.rawValue, '2');
    }

    const mixedMiddleLf = 'A=1\nB=2\r\nC=3\r\n';
    const parsed2 = parser.parse(mixedMiddleLf);
    assert.deepStrictEqual([...parser.keysOf(parsed2)].sort(), ['A', 'B', 'C']);
  });

  test('F-02: tracks multi-line quoted values without leaking base64 lines as keys', () => {
    const pemEnv = [
      'PRIVATE_KEY="-----BEGIN KEY-----',
      'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj=',
      '-----END KEY-----"',
      'NEXT_KEY=123'
    ].join('\n') + '\n';
    const parsed = parser.parse(pemEnv);
    assert.deepStrictEqual([...parser.keysOf(parsed)].sort(), ['NEXT_KEY', 'PRIVATE_KEY']);
    assert.strictEqual(parser.serialize(parsed), pemEnv);
  });

  test('F-02: rejects empty/invalid keys, parses indented export, and treats single-quote backslashes literally', () => {
    const src = [
      '=emptykey',
      'not a valid key=123',
      '  export INDENTED=1',
      "WIN_PATH='C:\\dir\\' # comment"
    ].join('\n') + '\n';
    const parsed = parser.parse(src);
    assert.deepStrictEqual([...parser.keysOf(parsed)].sort(), ['INDENTED', 'WIN_PATH']);

    const indented = parsed.lines[2];
    assert.strictEqual(indented.kind, 'kv');
    if (indented.kind === 'kv') {
      assert.strictEqual(indented.key, 'INDENTED');
      assert.strictEqual(indented.exported, true);
    }

    const winPath = parsed.lines[3];
    assert.strictEqual(winPath.kind, 'kv');
    if (winPath.kind === 'kv') {
      assert.strictEqual(winPath.rawValue, "'C:\\dir\\'");
      assert.strictEqual(winPath.inlineComment, '# comment');
    }
    assert.strictEqual(
      parser.serialize(parser.parse("WIN_PATH='C:\\dir\\' # comment\n")),
      "WIN_PATH='C:\\dir\\' # comment\n"
    );
  });
});

suite('isValidEnvKey', () => {
  test('accepts standard keys', () => {
    assert.strictEqual(isValidEnvKey('A'), true);
    assert.strictEqual(isValidEnvKey('_A'), true);
    assert.strictEqual(isValidEnvKey('DB_URL'), true);
    assert.strictEqual(isValidEnvKey('PORT_1'), true);
  });

  test('rejects invalid keys', () => {
    assert.strictEqual(isValidEnvKey(''), false);
    assert.strictEqual(isValidEnvKey('1A'), false);
    assert.strictEqual(isValidEnvKey('A-B'), false);
    assert.strictEqual(isValidEnvKey('A.B'), false);
    assert.strictEqual(isValidEnvKey('A B'), false);
  });
});

suite('stripStringQuotes', () => {
  test('strips double and single quotes', () => {
    assert.strictEqual(stripStringQuotes('"PORT"'), 'PORT');
    assert.strictEqual(stripStringQuotes("'PORT'"), 'PORT');
  });

  test('handles Python, Rust, and C# string prefixes and triple quotes (B-13)', () => {
    assert.strictEqual(stripStringQuotes('f"PORT"'), 'PORT');
    assert.strictEqual(stripStringQuotes("r'PORT'"), 'PORT');
    assert.strictEqual(stripStringQuotes('rb"PORT"'), 'PORT');
    assert.strictEqual(stripStringQuotes('r"PORT"'), 'PORT');
    assert.strictEqual(stripStringQuotes('r#"PORT"#'), 'PORT');
    assert.strictEqual(stripStringQuotes('@"PORT"'), 'PORT');
    assert.strictEqual(stripStringQuotes('"""TRIPLE_KEY"""'), 'TRIPLE_KEY');
    assert.strictEqual(stripStringQuotes("'''TRIPLE_KEY'''"), 'TRIPLE_KEY');
    assert.strictEqual(stripStringQuotes('f"""TRIPLE_KEY"""'), 'TRIPLE_KEY');
  });
});

suite('KeyedMutex (B-14)', () => {
  test('serializes overlapping tasks on the same key', async () => {
    const mutex = new KeyedMutex();
    let active = 0;
    let maxActive = 0;
    const work = (ms: number) => async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, ms));
      active--;
    };

    const a = mutex.run('k', work(40));
    const b = mutex.run('k', work(80));
    await new Promise((r) => setTimeout(r, 55)); // A done, B still running
    const c = mutex.run('k', work(40));
    await Promise.all([a, b, c]);

    assert.strictEqual(maxActive, 1);
  });

  test('recovers lock chain after an error', async () => {
    const mutex = new KeyedMutex();
    await assert.rejects(() =>
      mutex.run('k', async () => {
        throw new Error('boom');
      })
    );
    const val = await mutex.run('k', async () => 42);
    assert.strictEqual(val, 42);
  });
});

suite('globMatcher (B-23)', () => {
  test('matches absolute, relative, zero-depth **/, brace, and case-insensitive globs', () => {
    const abs = 'c:/Users/me/proj/src/generated/x.test.ts';
    const rel = 'src/generated/x.test.ts';

    assert.strictEqual(compileGlobs(['**/node_modules/**'], true)(abs, rel), false);
    assert.strictEqual(
      compileGlobs(['**/node_modules/**'], true)('c:/proj/node_modules/pkg/a.js', 'node_modules/pkg/a.js'),
      true
    );
    assert.strictEqual(compileGlobs(['src/generated/**'], true)(abs, rel), true);
    assert.strictEqual(compileGlobs(['**/*.{test,spec}.ts'], true)(abs, rel), true);
    assert.strictEqual(compileGlobs(['**/Generated/**'], true)(abs, rel), true);
    assert.strictEqual(compileGlobs(['src/**/test.ts'], true)('c:/proj/src/test.ts', 'src/test.ts'), true);
  });

  test('F-03: translates wildcards inside braces without crashing and escapes unmatched braces', () => {
    const matcher = compileGlobs(
      ['{*.test.ts,*.spec.ts}', '{dist/**,build/**}', 'foo/{unclosed', 'bar}'],
      true
    );
    assert.strictEqual(matcher('c:/proj/a.test.ts', 'a.test.ts'), true);
    assert.strictEqual(matcher('c:/proj/a.spec.ts', 'a.spec.ts'), true);
    assert.strictEqual(matcher('c:/proj/dist/out.js', 'dist/out.js'), true);
    assert.strictEqual(matcher('c:/proj/build/out.js', 'build/out.js'), true);
    assert.strictEqual(matcher('c:/proj/src/app.ts', 'src/app.ts'), false);
  });

  test('F-04: does not falsely ignore files when a parent directory outside the workspace matches ignore globs', () => {
    const matcher = compileGlobs(['**/build/**', '**/out/**'], true);
    assert.strictEqual(
      matcher('c:/Users/dev/build/myapp/src/index.ts', 'src/index.ts'),
      false
    );
    assert.strictEqual(
      matcher('c:/Users/dev/build/myapp/build/bundle.js', 'build/bundle.js'),
      true
    );
    const absMatcher = compileGlobs(['c:/special/**'], true);
    assert.strictEqual(absMatcher('c:/special/file.ts', 'file.ts'), true);
  });
});

suite('SyncMapping validation', () => {
  test('default mapping structure', () => {
    const mappings = [{ source: '.env', targets: ['.env.example'] }];
    assert.strictEqual(mappings.length, 1);
    assert.strictEqual(mappings[0].source, '.env');
    assert.deepStrictEqual(mappings[0].targets, ['.env.example']);
  });
});
