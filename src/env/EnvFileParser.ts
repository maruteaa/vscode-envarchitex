import { isValidEnvKey } from '../parsing/queries.js';

export type Quote = '"' | "'" | null;

export type EnvLine =
  | {
      kind: 'kv';
      key: string;
      rawValue: string;
      quote: Quote;
      commentSep: string;
      inlineComment: string | null;
      exported: boolean;
      lineNumber: number;
    }
  | { kind: 'continuation'; text: string; lineNumber: number }
  | { kind: 'comment'; text: string; lineNumber: number }
  | { kind: 'blank'; lineNumber: number };

export interface ParsedEnvFile {
  lines: EnvLine[];
  eol: '\n' | '\r\n';
  trailingNewline: boolean;
}

const EXPORT_PREFIX = /^\s*export\s+/;

export class EnvFileParser {
  parse(text: string): ParsedEnvFile {
    const crlfCount = (text.match(/\r\n/g) ?? []).length;
    const lfCount = (text.match(/(?<!\r)\n/g) ?? []).length;
    const eol: '\n' | '\r\n' = crlfCount > lfCount ? '\r\n' : '\n';

    const trailingMatch = /\r?\n$/.exec(text);
    const trailingNewline = trailingMatch !== null;
    const stripped = trailingMatch ? text.slice(0, text.length - trailingMatch[0].length) : text;

    const rawLines = text.length === 0 ? [] : stripped.split(/\r?\n/);
    const lines: EnvLine[] = [];
    let openQuote: '"' | "'" | null = null;

    for (let idx = 0; idx < rawLines.length; idx++) {
      const raw = rawLines[idx];
      const lineNumber = idx + 1;
      if (openQuote !== null) {
        lines.push({ kind: 'continuation', text: raw, lineNumber });
        if (this.hasClosingQuote(raw, openQuote)) {
          openQuote = null;
        }
        continue;
      }

      const parsed = this.parseLine(raw, lineNumber);
      lines.push(parsed.line);
      if (parsed.unclosedQuote !== null) {
        openQuote = parsed.unclosedQuote;
      }
    }

    return { lines, eol, trailingNewline };
  }

  keysOf(file: ParsedEnvFile): Set<string> {
    const out = new Set<string>();
    for (const line of file.lines) {
      if (line.kind === 'kv') {
        out.add(line.key);
      }
    }
    return out;
  }

  serialize(file: ParsedEnvFile): string {
    const body = file.lines.map((line) => this.serializeLine(line)).join(file.eol);
    if (file.lines.length === 0) {
      return file.trailingNewline ? file.eol : '';
    }
    return file.trailingNewline ? body + file.eol : body;
  }

  private hasClosingQuote(raw: string, quote: '"' | "'"): boolean {
    let i = 0;
    while (i < raw.length) {
      const c = raw.charAt(i);
      if (quote === '"' && c === '\\' && i + 1 < raw.length) {
        i += 2;
        continue;
      }
      if (c === quote) {
        return true;
      }
      i++;
    }
    return false;
  }

  private parseLine(raw: string, lineNumber: number): { line: EnvLine; unclosedQuote: '"' | "'" | null } {
    if (raw.trim().length === 0) {
      return { line: { kind: 'blank', lineNumber }, unclosedQuote: null };
    }
    const leading = raw.replace(/^\s+/, '');
    if (leading.startsWith('#')) {
      return { line: { kind: 'comment', text: raw, lineNumber }, unclosedQuote: null };
    }

    let exported = false;
    let working = raw;
    const exportMatch = working.match(EXPORT_PREFIX);
    if (exportMatch) {
      exported = true;
      working = working.slice(exportMatch[0].length);
    }

    const eqIdx = working.indexOf('=');
    if (eqIdx === -1) {
      return { line: { kind: 'comment', text: raw, lineNumber }, unclosedQuote: null };
    }

    const key = working.slice(0, eqIdx).trim();
    if (!isValidEnvKey(key)) {
      return { line: { kind: 'comment', text: raw, lineNumber }, unclosedQuote: null };
    }

    const rest = working.slice(eqIdx + 1);
    const parsed = this.splitValueAndComment(rest);

    return {
      line: {
        kind: 'kv',
        key,
        rawValue: parsed.value,
        quote: parsed.quote,
        commentSep: parsed.commentSep,
        inlineComment: parsed.inlineComment,
        exported,
        lineNumber
      },
      unclosedQuote: parsed.unclosedQuote
    };
  }

  private splitValueAndComment(rest: string): {
    value: string;
    quote: Quote;
    commentSep: string;
    inlineComment: string | null;
    unclosedQuote: '"' | "'" | null;
  } {
    let i = 0;
    while (i < rest.length && (rest.charAt(i) === ' ' || rest.charAt(i) === '\t')) {
      i++;
    }
    const leading = rest.slice(0, i);
    const trimmed = rest.slice(i);

    if (trimmed.length === 0) {
      return { value: leading, quote: null, commentSep: '', inlineComment: null, unclosedQuote: null };
    }

    const first = trimmed.charAt(0);
    if (first === '"' || first === "'") {
      const quote: '"' | "'" = first;
      let j = 1;
      let closed = false;
      while (j < trimmed.length) {
        const c = trimmed.charAt(j);
        if (quote === '"' && c === '\\' && j + 1 < trimmed.length) {
          j += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          break;
        }
        j++;
      }
      if (!closed) {
        return {
          value: leading + trimmed,
          quote,
          commentSep: '',
          inlineComment: null,
          unclosedQuote: quote
        };
      }
      const valueWithQuotes = trimmed.slice(0, j + 1);
      const after = trimmed.slice(j + 1);
      const commentIdx = after.indexOf('#');
      if (commentIdx >= 0) {
        return {
          value: leading + valueWithQuotes,
          quote,
          commentSep: after.slice(0, commentIdx),
          inlineComment: after.slice(commentIdx),
          unclosedQuote: null
        };
      }
      return {
        value: leading + valueWithQuotes + after,
        quote,
        commentSep: '',
        inlineComment: null,
        unclosedQuote: null
      };
    }

    if (leading.length > 0 && first === '#') {
      return {
        value: '',
        quote: null,
        commentSep: leading,
        inlineComment: trimmed,
        unclosedQuote: null
      };
    }

    const match = /(\s+)(#.*)$/.exec(trimmed);
    if (match && match.index !== undefined) {
      const valuePart = trimmed.slice(0, match.index);
      return {
        value: leading + valuePart,
        quote: null,
        commentSep: match[1],
        inlineComment: match[2],
        unclosedQuote: null
      };
    }

    return { value: leading + trimmed, quote: null, commentSep: '', inlineComment: null, unclosedQuote: null };
  }

  private serializeLine(line: EnvLine): string {
    switch (line.kind) {
      case 'blank':
        return '';
      case 'comment':
      case 'continuation':
        return line.text;
      case 'kv': {
        const prefix = line.exported ? 'export ' : '';
        const comment = line.inlineComment ?? '';
        const sep = line.inlineComment ? line.commentSep : '';
        return `${prefix}${line.key}=${line.rawValue}${sep}${comment}`;
      }
    }
  }
}
