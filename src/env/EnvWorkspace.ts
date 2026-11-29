import * as vscode from 'vscode';
import * as path from 'node:path';
import { EnvFileParser } from './EnvFileParser.js';
import type { Settings, SyncMapping } from '../config/Settings.js';

interface FolderEntry {
  keysByFile: Map<string, Set<string>>;
}

export interface ResolvedTrackedEnv {
  folder: vscode.WorkspaceFolder;
  entry: string;
}

export class EnvWorkspace implements vscode.Disposable {
  private readonly entries = new Map<string, FolderEntry>();
  private readonly emitter = new vscode.EventEmitter<void>();
  private watchers: vscode.FileSystemWatcher[] = [];
  private watchedPatternsKey = '';
  private folderSub: vscode.Disposable | null = null;
  private settingsSub: vscode.Disposable | null = null;
  private refreshGeneration = 0;

  readonly onDidChange = this.emitter.event;

  constructor(
    private readonly parser: EnvFileParser,
    private readonly settings: Settings,
    private readonly output: vscode.OutputChannel
  ) {}

  async initialize(): Promise<void> {
    this.rebuildWatchers();

    this.folderSub = vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void this.refreshAll();
    });

    this.settingsSub = this.settings.onDidChange(() => {
      this.rebuildWatchers();
      void this.refreshAll();
    });

    await this.refreshAll();
  }

  get trackedBasenames(): Set<string> {
    const names = new Set<string>();
    for (const m of this.settings.syncMappings) {
      names.add(m.source);
      for (const t of m.targets) {
        names.add(t);
      }
    }
    return names;
  }

  hasKeyInFile(folderFsPath: string, basename: string, key: string): boolean {
    return this.entries.get(folderFsPath)?.keysByFile.get(basename)?.has(key) ?? false;
  }

  hasKeyInAny(folderFsPath: string, basenames: string[], key: string): boolean {
    const entry = this.entries.get(folderFsPath);
    if (!entry) {
      return false;
    }
    return basenames.some((b) => entry.keysByFile.get(b)?.has(key) ?? false);
  }

  setKeys(folderFsPath: string, entryName: string, keys: Set<string>): void {
    const prev = this.entries.get(folderFsPath)?.keysByFile.get(entryName);
    if (EnvWorkspace.setsEqual(prev, keys)) {
      return;
    }
    let entry = this.entries.get(folderFsPath);
    if (!entry) {
      entry = { keysByFile: new Map() };
      this.entries.set(folderFsPath, entry);
    }
    entry.keysByFile.set(entryName, new Set(keys));
    this.emitter.fire();
  }

  getFileUri(folderFsPath: string, basename: string): vscode.Uri {
    return vscode.Uri.file(path.join(folderFsPath, basename));
  }

  getTargetsForSource(sourceBasename: string): string[] {
    const targets: string[] = [];
    for (const m of this.settings.syncMappings) {
      if (m.source === sourceBasename) {
        targets.push(...m.targets);
      }
    }
    return [...new Set(targets)];
  }

  getSourcesForTarget(targetBasename: string): string[] {
    const sources: string[] = [];
    for (const m of this.settings.syncMappings) {
      if (m.targets.includes(targetBasename)) {
        sources.push(m.source);
      }
    }
    return [...new Set(sources)];
  }

  getAllSourceBasenames(): string[] {
    return [...new Set(this.settings.syncMappings.map((m) => m.source))];
  }

  getAllTargetBasenames(): string[] {
    return [...new Set(this.settings.syncMappings.flatMap((m) => m.targets))];
  }

  getMappings(): SyncMapping[] {
    return this.settings.syncMappings;
  }

  folderFor(documentUri: vscode.Uri): vscode.WorkspaceFolder | undefined {
    return vscode.workspace.getWorkspaceFolder(documentUri);
  }

  resolveTracked(uri: vscode.Uri): ResolvedTrackedEnv | null {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (!folder) {
      return null;
    }
    const rel = path.relative(folder.uri.fsPath, uri.fsPath).replace(/\\/g, '/');
    const caseInsensitive = process.platform === 'win32';
    const cmpRel = caseInsensitive ? rel.toLowerCase() : rel;
    for (const tracked of this.trackedBasenames) {
      const normTracked = tracked.replace(/\\/g, '/').replace(/^\.\//, '');
      const cmpTracked = caseInsensitive ? normTracked.toLowerCase() : normTracked;
      if (cmpRel === cmpTracked) {
        return { folder, entry: tracked };
      }
    }
    return null;
  }

  private rebuildWatchers(): void {
    const patterns = new Set<string>(['**/.env*']);
    for (const tracked of this.trackedBasenames) {
      const base = path.basename(tracked);
      const startsWithEnv =
        process.platform === 'win32'
          ? base.toLowerCase().startsWith('.env')
          : base.startsWith('.env');
      if (base.length > 0 && !startsWithEnv) {
        patterns.add(`**/${base}`);
      }
    }
    const nextKey = [...patterns].sort().join('\n');
    if (nextKey === this.watchedPatternsKey && this.watchers.length > 0) {
      return;
    }
    for (const w of this.watchers) {
      w.dispose();
    }
    this.watchers = [];
    this.watchedPatternsKey = nextKey;
    for (const pattern of patterns) {
      const w = vscode.workspace.createFileSystemWatcher(pattern);
      w.onDidCreate((uri) => void this.onWatched(uri));
      w.onDidChange((uri) => void this.onWatched(uri));
      w.onDidDelete((uri) => void this.onWatched(uri));
      this.watchers.push(w);
    }
  }

  private async onWatched(uri: vscode.Uri): Promise<void> {
    const resolved = this.resolveTracked(uri);
    if (!resolved) {
      return;
    }
    const fsPath = resolved.folder.uri.fsPath;
    const keys = await this.readKeys(path.join(fsPath, resolved.entry));
    const prev = this.entries.get(fsPath)?.keysByFile.get(resolved.entry);
    if (EnvWorkspace.setsEqual(prev, keys)) {
      return;
    }
    let folderEntry = this.entries.get(fsPath);
    if (!folderEntry) {
      folderEntry = { keysByFile: new Map() };
      this.entries.set(fsPath, folderEntry);
    }
    folderEntry.keysByFile.set(resolved.entry, keys);
    this.output.appendLine(
      `[env] folder '${resolved.folder.name}': updated ${resolved.entry}=${keys.size}`
    );
    this.emitter.fire();
  }

  private async refreshAll(): Promise<void> {
    const gen = ++this.refreshGeneration;
    const folders = vscode.workspace.workspaceFolders ?? [];
    const loaded = await Promise.all(
      folders.map(async (f) => [f.uri.fsPath, await this.loadFolder(f)] as const)
    );
    if (gen !== this.refreshGeneration) {
      return;
    }
    this.entries.clear();
    for (const [fsPath, entry] of loaded) {
      this.entries.set(fsPath, entry);
    }
    this.emitter.fire();
  }

  private async loadFolder(folder: vscode.WorkspaceFolder): Promise<FolderEntry> {
    const fsPath = folder.uri.fsPath;
    const names = [...this.trackedBasenames];
    const results = await Promise.all(
      names.map(
        async (basename) => [basename, await this.readKeys(path.join(fsPath, basename))] as const
      )
    );
    const keysByFile = new Map<string, Set<string>>(results);
    this.output.appendLine(
      `[env] folder '${folder.name}': tracking ${keysByFile.size} file(s): ${[...keysByFile.entries()].map(([b, k]) => `${b}=${k.size}`).join(', ')}`
    );
    return { keysByFile };
  }

  private async readKeys(fsPath: string): Promise<Set<string>> {
    try {
      const buf = await vscode.workspace.fs.readFile(vscode.Uri.file(fsPath));
      const text = Buffer.from(buf).toString('utf8');
      return this.parser.keysOf(this.parser.parse(text));
    } catch {
      return new Set<string>();
    }
  }

  private static setsEqual(a: Set<string> | undefined, b: Set<string>): boolean {
    if (!a || a.size !== b.size) {
      return false;
    }
    for (const k of a) {
      if (!b.has(k)) {
        return false;
      }
    }
    return true;
  }

  dispose(): void {
    for (const w of this.watchers) {
      w.dispose();
    }
    this.watchers = [];
    this.folderSub?.dispose();
    this.settingsSub?.dispose();
    this.emitter.dispose();
  }
}
