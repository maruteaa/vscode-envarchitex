export function globToRegExp(glob: string, caseInsensitive = false): RegExp {
  const normalized = glob.replace(/\\/g, '/');
  let out = '^';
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
      const close = normalized.indexOf('}', i + 1);
      if (close !== -1) {
        const parts = normalized
          .slice(i + 1, close)
          .split(',')
          .map((p) => p.replace(/[.+^${}()|[\]\\]/g, '\\$&'));
        out += `(?:${parts.join('|')})`;
        i = close + 1;
        continue;
      }
    }
    if ('/+^$()|[]\\.'.includes(c)) {
      out += c === '/' ? '/' : `\\${c}`;
    } else {
      out += c;
    }
    i++;
  }
  out += '$';
  return new RegExp(out, caseInsensitive ? 'i' : '');
}

export function compileGlobs(
  globs: string[],
  caseInsensitive = process.platform === 'win32'
): (absPath: string, relPath?: string | null) => boolean {
  const regexes = globs.map((g) => globToRegExp(g, caseInsensitive));
  return (absPath: string, relPath?: string | null): boolean => {
    const normAbs = absPath.replace(/\\/g, '/');
    const normRel = relPath ? relPath.replace(/\\/g, '/') : null;
    for (const re of regexes) {
      if (re.test(normAbs) || (normRel !== null && re.test(normRel))) {
        return true;
      }
    }
    return false;
  };
}

