import * as vscode from 'vscode';
import * as path from 'node:path';
import type { Settings } from './Settings.js';
import { compileGlobs } from './globMatcher.js';

export type IneligibilityReason = 'scheme' | 'language' | 'ignored' | 'maxBytes' | 'noFolder';

export type EligibilityResult =
  | { ok: true; folder: vscode.WorkspaceFolder }
  | { ok: false; reason: IneligibilityReason; byteLen?: number };

export class FileFilter implements vscode.Disposable {
  private readonly sub: vscode.Disposable;
  private matcher: (absPath: string, relPath?: string | null) => boolean;

  constructor(private readonly settings: Settings) {
    this.matcher = compileGlobs(this.settings.ignoreGlobs);
    this.sub = this.settings.onDidChange(() => {
      this.matcher = compileGlobs(this.settings.ignoreGlobs);
    });
  }

  isIgnored(uri: vscode.Uri): boolean {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    const relPath = folder ? path.relative(folder.uri.fsPath, uri.fsPath) : null;
    return this.matcher(uri.fsPath, relPath);
  }

  exceedsMaxBytes(text: string): { exceeded: boolean; byteLen: number } {
    const max = this.settings.maxFileBytes;
    if (text.length * 3 <= max) {
      return { exceeded: false, byteLen: text.length };
    }
    const byteLen = Buffer.byteLength(text, 'utf8');
    return { exceeded: byteLen > max, byteLen };
  }

  isEligibleUri(uri: vscode.Uri, languageId: string): EligibilityResult {
    if (uri.scheme !== 'file') {
      return { ok: false, reason: 'scheme' };
    }
    if (!this.settings.enabledLanguages.includes(languageId)) {
      return { ok: false, reason: 'language' };
    }
    if (this.isIgnored(uri)) {
      return { ok: false, reason: 'ignored' };
    }
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (!folder) {
      return { ok: false, reason: 'noFolder' };
    }
    return { ok: true, folder };
  }

  isEligibleDocument(document: vscode.TextDocument): EligibilityResult {
    const base = this.isEligibleUri(document.uri, document.languageId);
    if (!base.ok) {
      return base;
    }
    const size = this.exceedsMaxBytes(document.getText());
    if (size.exceeded) {
      return { ok: false, reason: 'maxBytes', byteLen: size.byteLen };
    }
    return base;
  }

  excludeGlobPattern(): string {
    const patterns = [...this.settings.ignoreGlobs, '**/.git/**'].filter((p) => p.trim().length > 0);
    return `{${patterns.join(',')}}`;
  }

  dispose(): void {
    this.sub.dispose();
  }
}

