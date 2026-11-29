function findMatchingBrace(str: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '{') {
      depth++;
    } else if (str[i] === '}') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function splitBraceAlternatives(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
    } else if (c === ',' && depth === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}

function translateGlobFragment(normalized: string): string {
  let out = '';
  let i = 0;
  while (i < normalized.length) {
    const c = normalized[i];
    if (c === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 3;
          continue;
        }
        out += '.*';
        i += 2;
        continue;
      }
      out += '[^/]*';
      i++;
      continue;
    }
    if (c === '?') {
      out += '[^/]';
      i++;
      continue;
    }
    if (c === '{') {
      const close = findMatchingBrace(normalized, i);
      if (close !== -1) {
        const inner = normalized.slice(i + 1, close);
        const parts = splitBraceAlternatives(inner).map((p) => translateGlobFragment(p));
        out += `(?:${parts.join('|')})`;
        i = close + 1;
        continue;
      }
    }
    if ('+^$()|[]\\.{}/'.includes(c)) {
      out += c === '/' ? '/' : `\\${c}`;
    } else {
      out += c;
    }
    i++;
  }
  return out;
}

function isAbsoluteGlob(glob: string): boolean {
  const norm = glob.replace(/\\/g, '/');
  return norm.startsWith('/') || /^[A-Za-z]:\//.test(norm);
}

export function globToRegExp(glob: string, caseInsensitive = false): RegExp {
  const normalized = glob.replace(/\\/g, '/');
  return new RegExp(`^${translateGlobFragment(normalized)}$`, caseInsensitive ? 'i' : '');
}

export function compileGlobs(
  globs: string[],
  caseInsensitive = process.platform === 'win32'
): (absPath: string, relPath?: string | null) => boolean {
  const compiled: { re: RegExp; absolute: boolean }[] = [];
  for (const g of globs) {
    const trimmed = g.trim();
    if (trimmed.length === 0) {
      continue;
    }
    try {
      compiled.push({
        re: globToRegExp(trimmed, caseInsensitive),
        absolute: isAbsoluteGlob(trimmed)
      });
    } catch {
      /* ignore malformed glob instead of crashing activation */
    }
  }

  return (absPath: string, relPath?: string | null): boolean => {
    const normAbs = absPath.replace(/\\/g, '/');
    const normRel = relPath !== undefined && relPath !== null ? relPath.replace(/\\/g, '/') : null;
    for (const { re, absolute } of compiled) {
      if (absolute) {
        if (re.test(normAbs)) {
          return true;
        }
      } else {
        const target = normRel !== null ? normRel : normAbs;
        if (re.test(target)) {
          return true;
        }
      }
    }
    return false;
  };
}
