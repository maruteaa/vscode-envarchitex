import * as vscode from 'vscode';
import { EnvReferenceScanner } from '../detection/EnvReferenceScanner.js';
import { TypeInferenceEngine, type EnvType } from '../detection/TypeInferenceEngine.js';
import { isValidEnvKey } from '../parsing/queries.js';
import { EnvWorkspace } from '../env/EnvWorkspace.js';
import { EnvExampleWriter, type VariableToAdd } from '../env/EnvExampleWriter.js';
import { EnvFileParser } from '../env/EnvFileParser.js';
import type { Settings } from '../config/Settings.js';
import type { FileFilter } from '../config/FileFilter.js';

const TYPE_COMMENT_RE = /^#\s*type:\s*(string|number|boolean)\b/;
const DEBOUNCE_MS = 300;

interface PendingHint {
  folderFs: string;
  uri: vscode.Uri;
  targetBasename: string;
  vars: VariableToAdd[];
}

export interface SyncSourceInput {
  uri: vscode.Uri;
  languageId: string;
  text?: string;
  document?: vscode.TextDocument;
}

export interface AggregatedFolderVars {
  folder: vscode.WorkspaceFolder;
  orderedKeys: string[];
  aggregated: Map<string, EnvType>;
  sourceLabel: string;
}

interface SummaryWrite {
  target: string;
  count: number;
}

export class AutoSyncCoordinator implements vscode.Disposable {
  private readonly debounceTimers = new Map<string, NodeJS.Timeout>();
  private readonly pendingHints = new Map<string, PendingHint>();
  private readonly statusBar: vscode.StatusBarItem;

  constructor(
    private readonly scanner: EnvReferenceScanner,
    private readonly workspace: EnvWorkspace,
    private readonly writer: EnvExampleWriter,
    private readonly envFileParser: EnvFileParser,
    private readonly fileFilter: FileFilter,
    private readonly inference: TypeInferenceEngine,
    private readonly settings: Settings,
    private readonly output: vscode.OutputChannel
  ) {
    this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.statusBar.command = 'envarchitex.openEnvExample';
    this.updateStatusBar();
  }

  onDidSave(document: vscode.TextDocument): void {
    const resolved = this.workspace.resolveTracked(document.uri);
    if (resolved) {
      const sourcesForThisTarget = this.workspace.getSourcesForTarget(resolved.entry);
      if (sourcesForThisTarget.length > 0) {
        this.onDidSaveTarget(document, resolved.folder, resolved.entry, sourcesForThisTarget);
        return;
      }

      const targetsForThisSource = this.workspace.getTargetsForSource(resolved.entry);
      if (targetsForThisSource.length > 0) {
        this.onDidSaveSource(document, resolved.folder, resolved.entry, targetsForThisSource);
        return;
      }
      return;
    }

    if (this.settings.syncMode !== 'auto') {
      this.output.appendLine(
        `[sync] skip ${vscode.workspace.asRelativePath(document.uri)}: syncMode='manual'`
      );
      return;
    }

    const eligibility = this.fileFilter.isEligibleDocument(document);
    if (!eligibility.ok) {
      this.output.appendLine(
        `[sync] skip ${vscode.workspace.asRelativePath(document.uri)}: ${eligibility.reason}`
      );
      return;
    }

    const key = document.uri.toString();
    const existing = this.debounceTimers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    const t = setTimeout(() => {
      this.debounceTimers.delete(key);
      if (!document.isClosed) {
        this.runGuarded('sync', () => this.runSyncForDocument(document));
      }
    }, DEBOUNCE_MS);
    this.debounceTimers.set(key, t);
  }

  private onDidSaveTarget(
    document: vscode.TextDocument,
    folder: vscode.WorkspaceFolder,
    targetBasename: string,
    sources: string[]
  ): void {
    const key = document.uri.toString();
    const hasPending = this.pendingHints.has(key);
    if (!hasPending && this.settings.syncEnvFromExampleMode !== 'auto') {
      this.output.appendLine(
        `[sync-env] skip ${vscode.workspace.asRelativePath(document.uri)}: syncEnvFromExample='manual'`
      );
      return;
    }

    const existing = this.debounceTimers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    const t = setTimeout(() => {
      this.debounceTimers.delete(key);
      this.runGuarded('sync-env', () =>
        this.flushPendingAndSyncTarget(document, folder, targetBasename, sources)
      );
    }, DEBOUNCE_MS);
    this.debounceTimers.set(key, t);
  }

  private async flushPendingAndSyncTarget(
    document: vscode.TextDocument,
    folder: vscode.WorkspaceFolder,
    targetBasename: string,
    sources: string[]
  ): Promise<void> {
    const uriKey = document.uri.toString();
    const pending = this.pendingHints.get(uriKey);
    if (pending && !document.isDirty) {
      const result = await this.writer.append(document.uri, pending.vars);
      this.workspace.setKeys(folder.uri.fsPath, targetBasename, result.allKeys);
      this.clearPendingHint(document.uri);
      if (result.added.length > 0 && this.settings.notifyOnSync !== 'off') {
        this.notifyText(
          vscode.workspace.asRelativePath(document.uri),
          targetBasename,
          result.added
        );
      }
    }

    if (this.settings.syncEnvFromExampleMode !== 'auto') {
      return;
    }

    const summaryWrites: SummaryWrite[] = [];
    for (const source of sources) {
      await this.runSyncSourceFromTarget(folder, source, targetBasename, summaryWrites);
    }
    this.emitSummaryIfNeeded(summaryWrites);
  }

  private onDidSaveSource(
    document: vscode.TextDocument,
    folder: vscode.WorkspaceFolder,
    sourceBasename: string,
    targets: string[]
  ): void {
    if (this.settings.syncExampleFromEnvMode !== 'auto') {
      this.output.appendLine(
        `[sync-example] skip ${vscode.workspace.asRelativePath(document.uri)}: syncExampleFromEnv='manual'`
      );
      return;
    }
    const key = document.uri.toString();
    const existing = this.debounceTimers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    const t = setTimeout(() => {
      this.debounceTimers.delete(key);
      this.runGuarded('sync-example', () =>
        this.runSyncTargetsFromSource(folder, sourceBasename, targets)
      );
    }, DEBOUNCE_MS);
    this.debounceTimers.set(key, t);
  }

  async runSyncForDocument(document: vscode.TextDocument): Promise<void> {
    await this.runSyncBatch([
      {
        uri: document.uri,
        languageId: document.languageId,
        document
      }
    ]);
  }

  async runSyncForWorkspace(documents: vscode.TextDocument[]): Promise<void> {
    await this.runSyncBatch(
      documents.map((d) => ({
        uri: d.uri,
        languageId: d.languageId,
        document: d
      }))
    );
  }

  async runSyncBatch(
    inputs: SyncSourceInput[],
    token?: vscode.CancellationToken
  ): Promise<boolean> {
    const byFolder = new Map<string, { folder: vscode.WorkspaceFolder; items: SyncSourceInput[] }>();

    for (const input of inputs) {
      if (token?.isCancellationRequested) {
        return false;
      }
      if (input.document) {
        const elig = this.fileFilter.isEligibleDocument(input.document);
        if (!elig.ok) {
          continue;
        }
        let bucket = byFolder.get(elig.folder.uri.fsPath);
        if (!bucket) {
          bucket = { folder: elig.folder, items: [] };
          byFolder.set(elig.folder.uri.fsPath, bucket);
        }
        bucket.items.push(input);
      } else {
        const elig = this.fileFilter.isEligibleUri(input.uri, input.languageId);
        if (!elig.ok || input.text === undefined) {
          continue;
        }
        if (this.fileFilter.exceedsMaxBytes(input.text).exceeded) {
          this.output.appendLine(
            `[sync] skip ${vscode.workspace.asRelativePath(input.uri)}: exceeds maxFileBytes`
          );
          continue;
        }
        let bucket = byFolder.get(elig.folder.uri.fsPath);
        if (!bucket) {
          bucket = { folder: elig.folder, items: [] };
          byFolder.set(elig.folder.uri.fsPath, bucket);
        }
        bucket.items.push(input);
      }
    }

    const folderBatches: AggregatedFolderVars[] = [];

    for (const { folder, items } of byFolder.values()) {
      if (token?.isCancellationRequested) {
        return false;
      }

      const aggregated = new Map<string, EnvType>();
      const orderedKeys: string[] = [];

      for (const item of items) {
        if (token?.isCancellationRequested) {
          return false;
        }
        const scanResult = item.document
          ? await this.scanner.scanDocument(item.document, this.settings.typeInferenceEnabled)
          : await this.scanner.scanText(
              item.text!,
              item.languageId,
              item.uri,
              this.settings.typeInferenceEnabled
            );

        for (const ref of scanResult.references) {
          if (!aggregated.has(ref.key)) {
            orderedKeys.push(ref.key);
          }
          aggregated.set(ref.key, this.inference.aggregate(aggregated.get(ref.key), ref.inferredType));
        }
      }

      const sourceLabel =
        items.length === 1
          ? vscode.workspace.asRelativePath(items[0].uri)
          : `${items.length} file(s) in ${folder.name}`;

      folderBatches.push({ folder, orderedKeys, aggregated, sourceLabel });
    }

    return this.syncAggregatedFolders(folderBatches, token);
  }

  async syncAggregatedFolders(
    folderBatches: AggregatedFolderVars[],
    token?: vscode.CancellationToken
  ): Promise<boolean> {
    const summaryWrites: SummaryWrite[] = [];

    for (const { folder, orderedKeys, aggregated, sourceLabel } of folderBatches) {
      if (token?.isCancellationRequested) {
        return false;
      }

      this.output.appendLine(`[sync] ${sourceLabel}: ${orderedKeys.length} unique key(s)`);

      for (const mapping of this.workspace.getMappings()) {
        for (const target of mapping.targets) {
          if (token?.isCancellationRequested) {
            return false;
          }
          const targetUri = this.workspace.getFileUri(folder.uri.fsPath, target);
          const missing: VariableToAdd[] = [];
          for (const key of orderedKeys) {
            if (!this.workspace.hasKeyInFile(folder.uri.fsPath, target, key)) {
              missing.push({
                key,
                type: aggregated.get(key) ?? 'string'
              });
            }
          }

          if (missing.length === 0) {
            continue;
          }

          if (this.isDocDirty(targetUri)) {
            this.output.appendLine(
              `[sync] defer: ${target} for '${folder.name}' is open with unsaved changes`
            );
            this.setPendingHint(folder.uri.fsPath, targetUri, target, missing);
            continue;
          }

          const result = await this.writer.append(targetUri, missing);
          this.workspace.setKeys(folder.uri.fsPath, target, result.allKeys);
          this.clearPendingHint(targetUri);

          if (result.added.length > 0) {
            if (this.settings.notifyOnSync === 'summary') {
              summaryWrites.push({ target, count: result.added.length });
            } else if (this.settings.notifyOnSync === 'always') {
              this.notifyText(sourceLabel, target, result.added);
            }
          }

          if (this.settings.syncEnvFromExampleMode === 'auto') {
            await this.runSyncSourceFromTarget(folder, mapping.source, target, summaryWrites);
          }
        }
      }
    }

    this.emitSummaryIfNeeded(summaryWrites);
    return true;
  }

  async runSyncSourceFromTarget(
    folder: vscode.WorkspaceFolder,
    sourceBasename: string,
    targetBasename: string,
    summaryCollector?: SummaryWrite[]
  ): Promise<void> {
    const targetUri = this.workspace.getFileUri(folder.uri.fsPath, targetBasename);
    let text: string;
    try {
      const buf = await vscode.workspace.fs.readFile(targetUri);
      text = Buffer.from(buf).toString('utf8');
    } catch {
      this.output.appendLine(`[sync-env] no ${targetBasename} in '${folder.name}'`);
      return;
    }

    const parsed = this.envFileParser.parse(text);
    const vars: VariableToAdd[] = [];
    const seen = new Set<string>();
    for (const line of parsed.lines) {
      if (line.kind !== 'kv' || !isValidEnvKey(line.key) || seen.has(line.key)) {
        continue;
      }
      seen.add(line.key);
      if (this.workspace.hasKeyInFile(folder.uri.fsPath, sourceBasename, line.key)) {
        continue;
      }
      vars.push({ key: line.key, type: this.parseTypeFromInline(line.inlineComment) });
    }
    this.output.appendLine(
      `[sync-env] '${folder.name}': ${vars.length} key(s) missing from ${sourceBasename}`
    );
    if (vars.length === 0) {
      return;
    }

    const sourceUri = this.workspace.getFileUri(folder.uri.fsPath, sourceBasename);
    if (this.isDocDirty(sourceUri)) {
      this.output.appendLine(
        `[sync-env] defer: ${sourceBasename} for '${folder.name}' is open with unsaved changes`
      );
      return;
    }

    const result = await this.writer.append(sourceUri, vars);
    this.workspace.setKeys(folder.uri.fsPath, sourceBasename, result.allKeys);
    if (result.added.length > 0) {
      if (summaryCollector && this.settings.notifyOnSync === 'summary') {
        summaryCollector.push({ target: sourceBasename, count: result.added.length });
      } else if (this.settings.notifyOnSync !== 'off') {
        this.notify(targetUri, sourceBasename, result.added);
      }
    }
  }

  async runSyncTargetsFromSource(
    folder: vscode.WorkspaceFolder,
    sourceBasename: string,
    targetBasenames: string[]
  ): Promise<void> {
    const sourceUri = this.workspace.getFileUri(folder.uri.fsPath, sourceBasename);
    let text: string;
    try {
      const buf = await vscode.workspace.fs.readFile(sourceUri);
      text = Buffer.from(buf).toString('utf8');
    } catch {
      this.output.appendLine(`[sync-example] no ${sourceBasename} in '${folder.name}'`);
      return;
    }

    const parsed = this.envFileParser.parse(text);
    const summaryWrites: SummaryWrite[] = [];

    for (const targetBasename of targetBasenames) {
      const vars: VariableToAdd[] = [];
      const seen = new Set<string>();
      for (const line of parsed.lines) {
        if (line.kind !== 'kv' || !isValidEnvKey(line.key) || seen.has(line.key)) {
          continue;
        }
        seen.add(line.key);
        if (this.workspace.hasKeyInFile(folder.uri.fsPath, targetBasename, line.key)) {
          continue;
        }
        vars.push({ key: line.key, type: this.inferTypeFromEnvValue(line) });
      }
      this.output.appendLine(
        `[sync-example] '${folder.name}': ${vars.length} key(s) missing from ${targetBasename}`
      );
      const targetUri = this.workspace.getFileUri(folder.uri.fsPath, targetBasename);
      if (vars.length === 0) {
        this.clearPendingHint(targetUri);
        continue;
      }

      if (this.isDocDirty(targetUri)) {
        this.output.appendLine(
          `[sync-example] defer: ${targetBasename} for '${folder.name}' is open with unsaved changes`
        );
        this.setPendingHint(folder.uri.fsPath, targetUri, targetBasename, vars);
        continue;
      }

      const result = await this.writer.append(targetUri, vars);
      this.workspace.setKeys(folder.uri.fsPath, targetBasename, result.allKeys);
      this.clearPendingHint(targetUri);
      if (result.added.length > 0) {
        if (this.settings.notifyOnSync === 'summary') {
          summaryWrites.push({ target: targetBasename, count: result.added.length });
        } else if (this.settings.notifyOnSync === 'always') {
          this.notify(sourceUri, targetBasename, result.added);
        }
      }
    }

    this.emitSummaryIfNeeded(summaryWrites);
  }

  private runGuarded(label: string, fn: () => Promise<void>): void {
    void fn().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      this.output.appendLine(`[${label}] FAILED: ${msg}`);
      void vscode.window.showErrorMessage(`EnvArchitex: sync failed — ${msg}`);
    });
  }

  private parseTypeFromInline(comment: string | null): EnvType {
    if (!comment) {
      return 'string';
    }
    const m = TYPE_COMMENT_RE.exec(comment);
    return m ? (m[1] as EnvType) : 'string';
  }

  private inferTypeFromEnvValue(line: {
    inlineComment: string | null;
    quote: '"' | "'" | null;
    rawValue: string;
  }): EnvType {
    if (line.inlineComment) {
      const m = TYPE_COMMENT_RE.exec(line.inlineComment);
      if (m) {
        return m[1] as EnvType;
      }
    }
    if (line.quote !== null) {
      return 'string';
    }
    const raw = line.rawValue.trim();
    if (raw === '') {
      return 'string';
    }
    if (/^-?\d+(\.\d+)?$/.test(raw)) {
      return 'number';
    }
    if (/^(true|false|True|False|TRUE|FALSE)$/.test(raw)) {
      return 'boolean';
    }
    return 'string';
  }

  private notify(sourceUri: vscode.Uri, target: string, added: string[]): void {
    this.notifyText(vscode.workspace.asRelativePath(sourceUri), target, added);
  }

  private notifyText(sourceLabel: string, target: string, added: string[]): void {
    if (this.settings.notifyOnSync === 'off') {
      return;
    }
    const display = added.slice(0, 5).map((k) => `'${k}'`).join(', ');
    const extra = added.length > 5 ? ` (+${added.length - 5} more)` : '';
    const message = `EnvArchitex: Added ${added.length} variable(s) to ${target} from ${sourceLabel}: ${display}${extra}`;
    void vscode.window.showInformationMessage(message);
  }

  private emitSummaryIfNeeded(summaryWrites: SummaryWrite[]): void {
    if (this.settings.notifyOnSync !== 'summary' || summaryWrites.length === 0) {
      return;
    }
    const total = summaryWrites.reduce((acc, w) => acc + w.count, 0);
    const targets = [...new Set(summaryWrites.map((w) => w.target))].join(', ');
    void vscode.window.showInformationMessage(
      `EnvArchitex: Added ${total} variable(s) across ${summaryWrites.length} file write(s) (${targets}).`
    );
  }

  private isDocDirty(uri: vscode.Uri): boolean {
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.uri.toString() === uri.toString() && doc.isDirty) {
        return true;
      }
    }
    return false;
  }

  private setPendingHint(
    folderFs: string,
    uri: vscode.Uri,
    targetBasename: string,
    vars: VariableToAdd[]
  ): void {
    const key = uri.toString();
    const existing = this.pendingHints.get(key);
    const merged = new Map<string, VariableToAdd>();
    if (existing) {
      for (const v of existing.vars) {
        merged.set(v.key, v);
      }
    }
    for (const v of vars) {
      const prev = merged.get(v.key);
      merged.set(v.key, {
        key: v.key,
        type: this.inference.aggregate(prev?.type, v.type)
      });
    }
    this.pendingHints.set(key, {
      folderFs,
      uri,
      targetBasename,
      vars: [...merged.values()]
    });
    this.updateStatusBar();
  }

  private clearPendingHint(uri: vscode.Uri): void {
    if (this.pendingHints.delete(uri.toString())) {
      this.updateStatusBar();
    }
  }

  private updateStatusBar(): void {
    if (this.pendingHints.size === 0) {
      this.statusBar.hide();
      return;
    }
    const hints = [...this.pendingHints.values()];
    const totalKeys = hints.reduce((n, p) => n + p.vars.length, 0);
    const sample = hints[0].vars
      .slice(0, 3)
      .map((v) => v.key)
      .join(', ');
    this.statusBar.text = `$(warning) EnvArchitex: ${totalKeys} pending (${sample}…) — save target file`;
    this.statusBar.tooltip =
      'EnvArchitex has new variables to sync, but target file has unsaved changes.';
    this.statusBar.show();
  }

  dispose(): void {
    for (const t of this.debounceTimers.values()) {
      clearTimeout(t);
    }
    this.debounceTimers.clear();
    this.pendingHints.clear();
    this.statusBar.dispose();
  }
}
