import * as vscode from 'vscode';
import {
  EnvReferenceScanner,
  languageIdForPath,
  type EnvReference
} from '../detection/EnvReferenceScanner.js';
import { EnvWorkspace } from '../env/EnvWorkspace.js';
import { Settings } from '../config/Settings.js';
import { FileFilter } from '../config/FileFilter.js';
import type { EnvType } from '../detection/TypeInferenceEngine.js';

export interface DiagnosticPayload {
  key: string;
  type: EnvType;
  kind: 'missing-from-example' | 'missing-from-local';
}

interface ClosedScanCacheEntry {
  mtime: number;
  size: number;
  languageId: string;
  useInference: boolean;
  references: EnvReference[];
}

const DEBOUNCE_MS = 300;
const REFRESH_ALL_COALESCE_MS = 50;
const WORKSPACE_CONCURRENCY = 8;
const MAX_CLOSED_CACHE_ENTRIES = 2000;

export class DiagnosticOrchestrator implements vscode.Disposable {
  private readonly collection: vscode.DiagnosticCollection;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly debounceTimers = new Map<string, NodeJS.Timeout>();
  private readonly closedScanCache = new Map<string, ClosedScanCacheEntry>();
  private refreshAllTimer: NodeJS.Timeout | null = null;
  private refreshAllGeneration = 0;

  constructor(
    private readonly scanner: EnvReferenceScanner,
    private readonly workspace: EnvWorkspace,
    private readonly settings: Settings,
    private readonly fileFilter: FileFilter,
    private readonly output: vscode.OutputChannel
  ) {
    this.collection = vscode.languages.createDiagnosticCollection('envarchitex');
    this.disposables.push(this.collection);

    this.disposables.push(
      vscode.workspace.onDidCloseTextDocument((doc) => {
        this.cancelDebounce(doc.uri);
        this.scanner.invalidate(doc.uri);
        this.closedScanCache.delete(doc.uri.toString());
        this.collection.delete(doc.uri);
      }),
      vscode.workspace.onDidDeleteFiles((e) => {
        for (const uri of e.files) {
          this.cancelDebounce(uri);
          this.scanner.invalidate(uri);
          this.closedScanCache.delete(uri.toString());
          this.collection.delete(uri);
        }
      }),
      this.workspace.onDidChange(() => {
        this.scheduleRefreshAllTracked();
      })
    );
  }

  clear(uri: vscode.Uri): void {
    this.cancelDebounce(uri);
    this.closedScanCache.delete(uri.toString());
    this.collection.delete(uri);
  }

  recordClosedScan(
    uri: vscode.Uri,
    mtime: number,
    size: number,
    languageId: string,
    useInference: boolean,
    references: EnvReference[]
  ): void {
    const key = uri.toString();
    if (this.closedScanCache.has(key)) {
      this.closedScanCache.delete(key);
    } else if (this.closedScanCache.size >= MAX_CLOSED_CACHE_ENTRIES) {
      const oldest = this.closedScanCache.keys().next().value;
      if (oldest !== undefined) {
        this.closedScanCache.delete(oldest);
      }
    }
    this.closedScanCache.set(key, { mtime, size, languageId, useInference, references });
  }

  scheduleRefresh(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    const existing = this.debounceTimers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      this.debounceTimers.delete(key);
      if (!document.isClosed) {
        void this.refreshDocument(document);
      }
    }, DEBOUNCE_MS);
    this.debounceTimers.set(key, timer);
  }

  async refreshDocument(document: vscode.TextDocument): Promise<void> {
    this.closedScanCache.delete(document.uri.toString());

    if (this.areDiagnosticsDisabled()) {
      this.collection.delete(document.uri);
      return;
    }

    const eligibility = this.fileFilter.isEligibleDocument(document);
    if (!eligibility.ok) {
      if (eligibility.reason === 'maxBytes') {
        this.output.appendLine(
          `[scan] skip ${vscode.workspace.asRelativePath(document.uri)}: ${eligibility.byteLen ?? 0} bytes exceeds maxFileBytes`
        );
      }
      this.collection.delete(document.uri);
      return;
    }

    const versionBefore = document.version;
    const { references } = await this.scanner.scanDocument(
      document,
      this.settings.typeInferenceEnabled
    );
    if (document.isClosed || document.version !== versionBefore) {
      return;
    }

    this.applyDiagnostics(document.uri, eligibility.folder, references, document.languageId);
  }

  applyDiagnostics(
    uri: vscode.Uri,
    folder: vscode.WorkspaceFolder,
    references: EnvReference[],
    languageId?: string
  ): void {
    const exampleSev = this.settings.envExampleSeverity;
    const localSev = this.settings.envLocalSeverity;
    if (exampleSev === 'off' && localSev === 'off') {
      this.collection.delete(uri);
      return;
    }

    const diagnostics: vscode.Diagnostic[] = [];
    const mappings = this.workspace.getMappings();
    const reportedKeys = new Set<string>();

    for (const ref of references) {
      for (const mapping of mappings) {
        const missingTargets = mapping.targets.filter(
          (t) => !this.workspace.hasKeyInFile(folder.uri.fsPath, t, ref.key)
        );
        const missingSource = !this.workspace.hasKeyInFile(folder.uri.fsPath, mapping.source, ref.key);

        if (missingTargets.length > 0 && exampleSev === 'warning') {
          const keyId = `${ref.range.start.line}:${ref.range.start.character}:${ref.key}:example:${missingTargets.join(',')}`;
          if (!reportedKeys.has(keyId)) {
            reportedKeys.add(keyId);
            const targetList = missingTargets.join(', ');
            const d = new vscode.Diagnostic(
              ref.range,
              `Environment variable '${ref.key}' is missing from ${targetList}.`,
              vscode.DiagnosticSeverity.Warning
            );
            d.code = 'missing-from-example';
            d.source = 'EnvArchitex';
            diagnostics.push(d);
          }
        }

        if (missingSource && localSev === 'info') {
          const keyId = `${ref.range.start.line}:${ref.range.start.character}:${ref.key}:local:${mapping.source}`;
          if (!reportedKeys.has(keyId)) {
            reportedKeys.add(keyId);
            const d = new vscode.Diagnostic(
              ref.range,
              `Environment variable '${ref.key}' has no value in local ${mapping.source}.`,
              vscode.DiagnosticSeverity.Information
            );
            d.code = 'missing-from-local';
            d.source = 'EnvArchitex';
            diagnostics.push(d);
          }
        }
      }
    }

    this.collection.set(uri, diagnostics);
    const langTag = languageId ? ` (${languageId})` : '';
    this.output.appendLine(
      `[scan] ${vscode.workspace.asRelativePath(uri)}${langTag}: ${references.length} ref(s), ${diagnostics.length} diagnostic(s)`
    );
  }

  private areDiagnosticsDisabled(): boolean {
    return this.settings.envExampleSeverity === 'off' && this.settings.envLocalSeverity === 'off';
  }

  private scheduleRefreshAllTracked(): void {
    if (this.refreshAllTimer) {
      clearTimeout(this.refreshAllTimer);
    }
    this.refreshAllTimer = setTimeout(() => {
      this.refreshAllTimer = null;
      void this.refreshAllTracked();
    }, REFRESH_ALL_COALESCE_MS);
  }

  private async refreshAllTracked(): Promise<void> {
    const gen = ++this.refreshAllGeneration;

    if (this.areDiagnosticsDisabled()) {
      this.collection.clear();
      this.closedScanCache.clear();
      return;
    }

    const trackedUris = new Map<string, vscode.Uri>();
    this.collection.forEach((uri) => {
      trackedUris.set(uri.toString(), uri);
    });
    for (const editor of vscode.window.visibleTextEditors) {
      trackedUris.set(editor.document.uri.toString(), editor.document.uri);
    }

    const openByUri = new Map<string, vscode.TextDocument>();
    for (const doc of vscode.workspace.textDocuments) {
      openByUri.set(doc.uri.toString(), doc);
    }

    const closedUris: vscode.Uri[] = [];
    const openPromises: Promise<void>[] = [];

    for (const [key, uri] of trackedUris) {
      const openDoc = openByUri.get(key);
      if (openDoc) {
        openPromises.push(this.refreshDocument(openDoc));
      } else {
        closedUris.push(uri);
      }
    }

    await Promise.all(openPromises);

    for (let i = 0; i < closedUris.length; i += WORKSPACE_CONCURRENCY) {
      if (gen !== this.refreshAllGeneration) {
        return;
      }
      const batch = closedUris.slice(i, i + WORKSPACE_CONCURRENCY);
      await Promise.all(batch.map((uri) => this.refreshClosedUri(uri, gen)));
    }
  }

  private async refreshClosedUri(uri: vscode.Uri, gen: number): Promise<void> {
    if (gen !== this.refreshAllGeneration) {
      return;
    }
    if (this.areDiagnosticsDisabled()) {
      this.collection.delete(uri);
      this.closedScanCache.delete(uri.toString());
      return;
    }
    const languageId = languageIdForPath(uri.fsPath);
    if (!languageId) {
      this.collection.delete(uri);
      this.closedScanCache.delete(uri.toString());
      return;
    }
    const elig = this.fileFilter.isEligibleUri(uri, languageId);
    if (!elig.ok) {
      this.collection.delete(uri);
      this.closedScanCache.delete(uri.toString());
      return;
    }
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (gen !== this.refreshAllGeneration) {
        return;
      }
      if (stat.size > this.settings.maxFileBytes) {
        this.collection.delete(uri);
        this.closedScanCache.delete(uri.toString());
        return;
      }

      const useInference = this.settings.typeInferenceEnabled;
      const cached = this.closedScanCache.get(uri.toString());
      if (
        cached &&
        cached.mtime === stat.mtime &&
        cached.size === stat.size &&
        cached.languageId === languageId &&
        cached.useInference === useInference
      ) {
        this.applyDiagnostics(uri, elig.folder, cached.references, languageId);
        return;
      }

      const buf = await vscode.workspace.fs.readFile(uri);
      if (gen !== this.refreshAllGeneration) {
        return;
      }
      if (buf.byteLength > this.settings.maxFileBytes) {
        this.collection.delete(uri);
        this.closedScanCache.delete(uri.toString());
        return;
      }
      const text = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength).toString('utf8');
      const { references } = await this.scanner.scanText(text, languageId, uri, useInference);
      if (gen !== this.refreshAllGeneration) {
        return;
      }
      this.recordClosedScan(uri, stat.mtime, stat.size, languageId, useInference, references);
      this.applyDiagnostics(uri, elig.folder, references, languageId);
    } catch {
      this.collection.delete(uri);
      this.closedScanCache.delete(uri.toString());
    }
  }

  private cancelDebounce(uri: vscode.Uri): void {
    const key = uri.toString();
    const timer = this.debounceTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.debounceTimers.delete(key);
    }
  }

  dispose(): void {
    this.refreshAllGeneration++;
    if (this.refreshAllTimer) {
      clearTimeout(this.refreshAllTimer);
      this.refreshAllTimer = null;
    }
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    this.closedScanCache.clear();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
