import * as vscode from 'vscode';
import * as path from 'node:path';
import type { Node } from 'web-tree-sitter';
import { ParserManager } from '../parsing/ParserManager.js';
import { TypeInferenceEngine, type EnvType } from './TypeInferenceEngine.js';
import { isValidEnvKey, stripStringQuotes } from '../parsing/queries.js';

export interface EnvReference {
  key: string;
  range: vscode.Range;
  uri: vscode.Uri;
  inferredType: EnvType;
}

export interface ScanResult {
  references: EnvReference[];
  inferred: Map<string, EnvType>;
}

interface CacheEntry {
  version: number;
  useInference: boolean;
  result: ScanResult;
}

const MAX_CACHE_ENTRIES = 64;

const EXT_TO_LANGUAGE_ID: Record<string, string> = {
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascriptreact',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'typescriptreact',
  '.py': 'python',
  '.rs': 'rust',
  '.php': 'php',
  '.go': 'go',
  '.rb': 'ruby',
  '.java': 'java',
  '.cs': 'csharp',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.cxx': 'cpp',
  '.hpp': 'cpp',
  '.hh': 'cpp',
  '.hxx': 'cpp'
};

export function languageIdForPath(fsPath: string): string | null {
  return EXT_TO_LANGUAGE_ID[path.extname(fsPath).toLowerCase()] ?? null;
}

export function extensionsForLanguages(languages: readonly string[]): string[] {
  const enabled = new Set(languages);
  const exts: string[] = [];
  for (const [ext, langId] of Object.entries(EXT_TO_LANGUAGE_ID)) {
    if (enabled.has(langId)) {
      exts.push(ext.slice(1));
    }
  }
  return exts;
}

export class EnvReferenceScanner {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly parserManager: ParserManager,
    private readonly inference: TypeInferenceEngine
  ) {}

  invalidate(uri: vscode.Uri): void {
    this.cache.delete(uri.toString());
  }

  async scanDocument(document: vscode.TextDocument, useInference: boolean): Promise<ScanResult> {
    const key = document.uri.toString();
    const cached = this.cache.get(key);
    if (cached && cached.version === document.version && cached.useInference === useInference) {
      // Refresh LRU recency
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached.result;
    }

    const version = document.version;
    const result = await this.scanText(
      document.getText(),
      document.languageId,
      document.uri,
      useInference
    );

    if (!document.isClosed && document.version === version) {
      if (this.cache.has(key)) {
        this.cache.delete(key);
      } else if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) {
          this.cache.delete(oldestKey);
        }
      }
      this.cache.set(key, { version, useInference, result });
    }

    return result;
  }

  async scanText(
    text: string,
    languageId: string,
    uri: vscode.Uri,
    useInference: boolean
  ): Promise<ScanResult> {
    const empty: ScanResult = { references: [], inferred: new Map() };
    const bundle = await this.parserManager.getBundle(languageId);
    if (!bundle) {
      return empty;
    }
    const tag = this.parserManager.tagFor(languageId);
    if (!tag) {
      return empty;
    }

    const tree = bundle.parser.parse(text);
    if (!tree) {
      return empty;
    }
    try {
      const matches = bundle.query.matches(tree.rootNode);
      const inferred = new Map<string, EnvType>();
      const provisional: { key: string; range: vscode.Range; localType: EnvType }[] = [];

      for (const match of matches) {
        let refNode: Node | null = null;
        let nameNode: Node | null = null;
        let nameStringNode: Node | null = null;
        let defaultValueNode: Node | null = null;
        for (const cap of match.captures) {
          if (cap.name === 'ref') {
            refNode = cap.node;
          } else if (cap.name === 'var_name') {
            nameNode = cap.node;
          } else if (cap.name === 'var_name_string') {
            nameStringNode = cap.node;
          } else if (cap.name === 'default_value') {
            defaultValueNode = cap.node;
          }
        }
        if (!refNode) {
          continue;
        }
        const rawKey = nameNode
          ? nameNode.text
          : nameStringNode
            ? stripStringQuotes(nameStringNode.text)
            : '';
        if (!rawKey || !isValidEnvKey(rawKey)) {
          continue;
        }
        const localType: EnvType = useInference
          ? this.inference.infer(refNode, defaultValueNode, tag)
          : 'string';
        inferred.set(rawKey, this.inference.aggregate(inferred.get(rawKey), localType));

        provisional.push({
          key: rawKey,
          range: this.rangeOf(refNode),
          localType
        });
      }

      provisional.sort((a, b) => {
        const lineDiff = a.range.start.line - b.range.start.line;
        return lineDiff !== 0 ? lineDiff : a.range.start.character - b.range.start.character;
      });

      const references: EnvReference[] = provisional.map((p) => ({
        key: p.key,
        range: p.range,
        uri,
        inferredType: inferred.get(p.key) ?? 'string'
      }));

      return { references, inferred };
    } finally {
      try {
        tree.delete();
      } catch {
        /* best-effort */
      }
    }
  }

  private rangeOf(node: Node): vscode.Range {
    return new vscode.Range(
      new vscode.Position(node.startPosition.row, node.startPosition.column),
      new vscode.Position(node.endPosition.row, node.endPosition.column)
    );
  }
}
