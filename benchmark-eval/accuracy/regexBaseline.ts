export interface RegexDetection {
  key: string;
  line: number; // 1-based
  column: number; // 0-based
}

const JS_TS_RE =
  /\b(?:process\.env|import\.meta\.env)(?:\.([A-Z_][A-Z0-9_]*)|\[['"]([A-Z_][A-Z0-9_]*)['"]\])/g;
const PYTHON_RE =
  /\bos\.(?:environ(?:\.get)?|getenv)\s*[\(\[]\s*['"]([A-Z_][A-Z0-9_]*)['"]/g;
const PHP_RE =
  /\b(?:getenv|env)\s*\(\s*['"]([A-Z_][A-Z0-9_]*)['"]|\$_(?:ENV|SERVER)\s*\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\]/g;
const GO_RE = /\bos\.(?:Getenv|LookupEnv)\s*\(\s*"([A-Z_][A-Z0-9_]*)"/g;
const RUST_RE = /\b(?:std::)?env::(?:var|var_os)\s*\(\s*"([A-Z_][A-Z0-9_]*)"/g;
const RUBY_RE = /\bENV(?:\.fetch\s*\(\s*|\[\s*)['"]([A-Z_][A-Z0-9_]*)['"]/g;
const JAVA_RE = /\bSystem\.getenv\s*\(\s*"([A-Z_][A-Z0-9_]*)"/g;
const CSHARP_RE = /\bEnvironment\.GetEnvironmentVariable\s*\(\s*"([A-Z_][A-Z0-9_]*)"/g;
const CPP_RE = /\b(?:std::)?getenv\s*\(\s*"([A-Z_][A-Z0-9_]*)"/g;

function patternForLanguage(languageId: string): RegExp | null {
  switch (languageId) {
    case 'javascript':
    case 'javascriptreact':
    case 'typescript':
    case 'typescriptreact':
      return JS_TS_RE;
    case 'python':
      return PYTHON_RE;
    case 'php':
      return PHP_RE;
    case 'go':
      return GO_RE;
    case 'rust':
      return RUST_RE;
    case 'ruby':
      return RUBY_RE;
    case 'java':
      return JAVA_RE;
    case 'csharp':
      return CSHARP_RE;
    case 'c':
    case 'cpp':
      return CPP_RE;
    default:
      return null;
  }
}

function buildLineStarts(content: string): number[] {
  const starts = [0];
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToLineColumn(lineStarts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const lineIdx = Math.max(0, hi);
  return {
    line: lineIdx + 1,
    column: offset - lineStarts[lineIdx]
  };
}

export function scanWithRegex(content: string, languageId: string): RegexDetection[] {
  const basePattern = patternForLanguage(languageId);
  if (!basePattern) {
    return [];
  }
  const re = new RegExp(basePattern.source, basePattern.flags);
  const lineStarts = buildLineStarts(content);
  const results: RegexDetection[] = [];

  let match: RegExpExecArray | null;
  while ((match = re.exec(content)) !== null) {
    const key = match[1] ?? match[2] ?? '';
    if (!key) {
      continue;
    }
    const { line, column } = offsetToLineColumn(lineStarts, match.index);
    results.push({ key, line, column });
  }
  return results;
}
