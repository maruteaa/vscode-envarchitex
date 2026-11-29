import * as vscode from 'vscode';
import * as path from 'node:path';
import { ALL_SUPPORTED_LANGUAGES, Settings } from './config/Settings.js';
import { FileFilter } from './config/FileFilter.js';
import { ParserManager } from './parsing/ParserManager.js';
import { TypeInferenceEngine, type EnvType } from './detection/TypeInferenceEngine.js';
import {
  EnvReferenceScanner,
  extensionsForLanguages,
  languageIdForPath
} from './detection/EnvReferenceScanner.js';
import { EnvFileParser } from './env/EnvFileParser.js';
import { EnvExampleWriter } from './env/EnvExampleWriter.js';
import { EnvWorkspace } from './env/EnvWorkspace.js';
import { DiagnosticOrchestrator } from './diagnostics/DiagnosticOrchestrator.js';
import { EnvCodeActionProvider, type AddArgs } from './diagnostics/EnvCodeActionProvider.js';
import { AutoSyncCoordinator, type AggregatedFolderVars } from './sync/AutoSyncCoordinator.js';

const WORKSPACE_SCAN_CONCURRENCY = 8;

interface StreamedSourceFile {
  uri: vscode.Uri;
  languageId: string;
  folder: vscode.WorkspaceFolder;
  text: string;
  mtime?: number;
  size?: number;
  document?: vscode.TextDocument;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel('EnvArchitex');
  context.subscriptions.push(output);
  output.appendLine('[activate] starting...');

  const settings = new Settings();
  context.subscriptions.push(settings);

  const fileFilter = new FileFilter(settings);
  context.subscriptions.push(fileFilter);

  const parserManager = new ParserManager(context, output);
  context.subscriptions.push(parserManager);

  const inference = new TypeInferenceEngine();
  const envFileParser = new EnvFileParser();
  const scanner = new EnvReferenceScanner(parserManager, inference);

  const envWorkspace = new EnvWorkspace(envFileParser, settings, output);
  await envWorkspace.initialize();
  context.subscriptions.push(envWorkspace);

  const writer = new EnvExampleWriter(envFileParser, settings, output);

  const orchestrator = new DiagnosticOrchestrator(
    scanner,
    envWorkspace,
    settings,
    fileFilter,
    output
  );
  context.subscriptions.push(orchestrator);

  const coordinator = new AutoSyncCoordinator(
    scanner,
    envWorkspace,
    writer,
    envFileParser,
    fileFilter,
    inference,
    settings,
    output
  );
  context.subscriptions.push(coordinator);

  output.appendLine(
    `[config] syncMode=${settings.syncMode}, enabledLanguages=${settings.enabledLanguages.join(',')}`
  );
  const folders = vscode.workspace.workspaceFolders ?? [];
  output.appendLine(
    `[config] workspace folders: ${folders.map((f) => f.name).join(', ') || '(none)'}`
  );

  const primaryStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 101);
  primaryStatus.command = 'envarchitex.syncEnvExample';
  const refreshStatus = (): void => {
    primaryStatus.text = `$(database) EnvArchitex: ${settings.syncMode}`;
    primaryStatus.tooltip = 'Click to sync env targets with detected variables.';
    primaryStatus.show();
  };
  refreshStatus();
  context.subscriptions.push(primaryStatus, settings.onDidChange(refreshStatus));

  const codeActionSelector: vscode.DocumentSelector = ALL_SUPPORTED_LANGUAGES.map((l) => ({
    language: l,
    scheme: 'file'
  }));
  const codeActionProvider = new EnvCodeActionProvider(scanner, envWorkspace, settings, output);
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      codeActionSelector,
      codeActionProvider,
      EnvCodeActionProvider.metadata
    )
  );

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => {
      void orchestrator.refreshDocument(doc);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.contentChanges.length > 0) {
        orchestrator.scheduleRefresh(e.document);
      }
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      output.appendLine(`[event] onDidSave ${vscode.workspace.asRelativePath(doc.uri)}`);
      void orchestrator.refreshDocument(doc);
      coordinator.onDidSave(doc);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('envarchitex.syncEnvExample', async () => {
      output.appendLine('[cmd] envarchitex.syncEnvExample invoked');
      const docs = vscode.window.visibleTextEditors
        .map((e) => e.document)
        .filter((d) => fileFilter.isEligibleDocument(d).ok);
      if (docs.length === 0) {
        void vscode.window.showInformationMessage('EnvArchitex: no visible source files to scan.');
        return;
      }
      await coordinator.runSyncForWorkspace(docs);
      void vscode.window.showInformationMessage('EnvArchitex: sync complete.');
    }),
    vscode.commands.registerCommand('envarchitex.syncEnvFromExample', async () => {
      output.appendLine('[cmd] envarchitex.syncEnvFromExample invoked');
      const currentFolders = vscode.workspace.workspaceFolders ?? [];
      if (currentFolders.length === 0) {
        void vscode.window.showWarningMessage('EnvArchitex: no workspace folder open.');
        return;
      }
      for (const folder of currentFolders) {
        for (const mapping of envWorkspace.getMappings()) {
          for (const target of mapping.targets) {
            await coordinator.runSyncSourceFromTarget(folder, mapping.source, target);
          }
        }
      }
      void vscode.window.showInformationMessage('EnvArchitex: source env sync complete.');
    }),
    vscode.commands.registerCommand('envarchitex.syncExampleFromEnv', async () => {
      output.appendLine('[cmd] envarchitex.syncExampleFromEnv invoked');
      const currentFolders = vscode.workspace.workspaceFolders ?? [];
      if (currentFolders.length === 0) {
        void vscode.window.showWarningMessage('EnvArchitex: no workspace folder open.');
        return;
      }
      for (const folder of currentFolders) {
        for (const mapping of envWorkspace.getMappings()) {
          await coordinator.runSyncTargetsFromSource(folder, mapping.source, mapping.targets);
        }
      }
      void vscode.window.showInformationMessage('EnvArchitex: target example sync complete.');
    }),
    vscode.commands.registerCommand('envarchitex.scanWorkspace', async () => {
      output.appendLine('[cmd] envarchitex.scanWorkspace invoked');
      const outcome = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'EnvArchitex: Scanning workspace',
          cancellable: true
        },
        async (progress, token) =>
          forEachWorkspaceSourceBatch(
            fileFilter,
            settings,
            output,
            progress,
            token,
            async (batch) => {
              const useInference = settings.typeInferenceEnabled;
              await Promise.all(
                batch.map(async (f) => {
                  if (f.document) {
                    await orchestrator.refreshDocument(f.document);
                  } else {
                    const { references } = await scanner.scanText(
                      f.text,
                      f.languageId,
                      f.uri,
                      useInference
                    );
                    if (f.mtime !== undefined && f.size !== undefined) {
                      orchestrator.recordClosedScan(
                        f.uri,
                        f.mtime,
                        f.size,
                        f.languageId,
                        useInference,
                        references
                      );
                    }
                    orchestrator.applyDiagnostics(f.uri, f.folder, references, f.languageId);
                  }
                })
              );
            }
          )
      );
      if (outcome.cancelled) {
        void vscode.window.showInformationMessage(
          `EnvArchitex: workspace scan cancelled after ${outcome.processed} file(s).`
        );
      } else {
        void vscode.window.showInformationMessage(
          `EnvArchitex: scanned ${outcome.processed} workspace file(s).`
        );
      }
    }),
    vscode.commands.registerCommand('envarchitex.syncWorkspace', async () => {
      output.appendLine('[cmd] envarchitex.syncWorkspace invoked');
      const outcome = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'EnvArchitex: Syncing workspace',
          cancellable: true
        },
        async (progress, token) => {
          const byFolder = new Map<
            string,
            {
              folder: vscode.WorkspaceFolder;
              orderedKeys: string[];
              aggregated: Map<string, EnvType>;
              fileCount: number;
              firstUri: vscode.Uri;
            }
          >();

          const scanOutcome = await forEachWorkspaceSourceBatch(
            fileFilter,
            settings,
            output,
            progress,
            token,
            async (batch) => {
              const useInference = settings.typeInferenceEnabled;
              const results = await Promise.all(
                batch.map((f) =>
                  f.document
                    ? scanner.scanDocument(f.document, useInference)
                    : scanner.scanText(f.text, f.languageId, f.uri, useInference)
                )
              );

              for (let idx = 0; idx < batch.length; idx++) {
                const f = batch[idx];
                const { references } = results[idx];
                let bucket = byFolder.get(f.folder.uri.fsPath);
                if (!bucket) {
                  bucket = {
                    folder: f.folder,
                    orderedKeys: [],
                    aggregated: new Map(),
                    fileCount: 0,
                    firstUri: f.uri
                  };
                  byFolder.set(f.folder.uri.fsPath, bucket);
                }
                bucket.fileCount++;
                for (const ref of references) {
                  if (!bucket.aggregated.has(ref.key)) {
                    bucket.orderedKeys.push(ref.key);
                  }
                  bucket.aggregated.set(
                    ref.key,
                    inference.aggregate(bucket.aggregated.get(ref.key), ref.inferredType)
                  );
                }
              }
            }
          );

          if (scanOutcome.cancelled) {
            return { processed: 0, cancelled: true };
          }
          if (scanOutcome.processed === 0) {
            return { processed: 0, cancelled: false };
          }

          const folderBatches: AggregatedFolderVars[] = [];
          for (const bucket of byFolder.values()) {
            const sourceLabel =
              bucket.fileCount === 1
                ? vscode.workspace.asRelativePath(bucket.firstUri)
                : `${bucket.fileCount} file(s) in ${bucket.folder.name}`;
            folderBatches.push({
              folder: bucket.folder,
              orderedKeys: bucket.orderedKeys,
              aggregated: bucket.aggregated,
              sourceLabel
            });
          }

          progress.report({ message: 'Writing env files…' });
          const completed = await coordinator.syncAggregatedFolders(folderBatches, token);
          return completed
            ? { processed: scanOutcome.processed, cancelled: false }
            : { processed: 0, cancelled: true };
        }
      );

      if (outcome.cancelled) {
        void vscode.window.showInformationMessage('EnvArchitex: workspace sync cancelled.');
      } else {
        void vscode.window.showInformationMessage(
          `EnvArchitex: synced ${outcome.processed} workspace file(s).`
        );
      }
    }),
    vscode.commands.registerCommand('envarchitex.toggleSyncMode', async () => {
      const next = settings.syncMode === 'auto' ? 'manual' : 'auto';
      try {
        await settings.setSyncMode(next);
        output.appendLine(`[cmd] envarchitex.toggleSyncMode -> ${next}`);
        void vscode.window.showInformationMessage(`EnvArchitex: sync mode is now '${next}'.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        output.appendLine(`[cmd] envarchitex.toggleSyncMode FAILED: ${msg}`);
        void vscode.window.showErrorMessage(`EnvArchitex: failed to toggle sync mode — ${msg}`);
      }
    }),
    vscode.commands.registerCommand('envarchitex.openEnvExample', async () => {
      output.appendLine('[cmd] envarchitex.openEnvExample invoked');
      const folder = await pickWorkspaceFolder();
      if (!folder) {
        void vscode.window.showWarningMessage('EnvArchitex: no workspace folder open.');
        return;
      }
      const targets = envWorkspace.getAllTargetBasenames();
      let chosen = targets[0] ?? '.env.example';
      if (targets.length > 1) {
        const pick = await vscode.window.showQuickPick(targets, {
          placeHolder: 'Select target example file to open'
        });
        if (!pick) {
          return;
        }
        chosen = pick;
      }
      const uri = envWorkspace.getFileUri(folder.uri.fsPath, chosen);
      try {
        await vscode.workspace.fs.stat(uri);
      } catch {
        await vscode.workspace.fs.writeFile(uri, Buffer.from('', 'utf8'));
      }
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
    }),
    vscode.commands.registerCommand('envarchitex.showOutput', () => {
      output.show(true);
    }),
    vscode.commands.registerCommand('envarchitex.internal.addToExample', async (args: AddArgs) => {
      const targetName = path.basename(args.targetUri.fsPath);
      output.appendLine(`[quickfix-example] add ${args.variables.length} variable(s) to ${targetName}`);
      try {
        const result = await writer.append(args.targetUri, args.variables);
        const folder = envWorkspace.folderFor(args.targetUri);
        if (folder && args.variables.length > 0) {
          const entry = envWorkspace.resolveTracked(args.targetUri)?.entry ?? targetName;
          envWorkspace.setKeys(folder.uri.fsPath, entry, result.allKeys);
        }
        if (result.added.length > 0) {
          void vscode.window.showInformationMessage(
            `EnvArchitex: added ${result.added.join(', ')} to ${targetName}.`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        output.appendLine(`[quickfix-example] FAILED: ${msg}`);
        void vscode.window.showErrorMessage(`EnvArchitex: failed to update ${targetName} — ${msg}`);
      }
    }),
    vscode.commands.registerCommand('envarchitex.internal.addToEnv', async (args: AddArgs) => {
      const targetName = path.basename(args.targetUri.fsPath);
      output.appendLine(`[quickfix-env] add ${args.variables.length} variable(s) to ${targetName}`);
      try {
        const result = await writer.append(args.targetUri, args.variables);
        const folder = envWorkspace.folderFor(args.targetUri);
        if (folder && args.variables.length > 0) {
          const entry = envWorkspace.resolveTracked(args.targetUri)?.entry ?? targetName;
          envWorkspace.setKeys(folder.uri.fsPath, entry, result.allKeys);
        }
        if (result.added.length > 0) {
          void vscode.window.showInformationMessage(
            `EnvArchitex: added ${result.added.join(', ')} to ${targetName} (empty placeholder).`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        output.appendLine(`[quickfix-env] FAILED: ${msg}`);
        void vscode.window.showErrorMessage(`EnvArchitex: failed to update ${targetName} — ${msg}`);
      }
    })
  );

  output.appendLine('[register] event listeners and commands attached');

  for (const editor of vscode.window.visibleTextEditors) {
    void orchestrator.refreshDocument(editor.document);
  }

  output.appendLine('[activate] ready');
}

export function deactivate(): void {
  /* disposables on subscriptions */
}

async function pickWorkspaceFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  if (activeUri) {
    const activeFolder = vscode.workspace.getWorkspaceFolder(activeUri);
    if (activeFolder) {
      return activeFolder;
    }
  }
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length <= 1) {
    return folders[0];
  }
  return vscode.window.showWorkspaceFolderPick({
    placeHolder: 'Select workspace folder for env file'
  });
}

async function forEachWorkspaceSourceBatch(
  fileFilter: FileFilter,
  settings: Settings,
  output: vscode.OutputChannel,
  progress: vscode.Progress<{ message?: string; increment?: number }>,
  token: vscode.CancellationToken,
  onBatch: (files: StreamedSourceFile[]) => Promise<void>
): Promise<{ processed: number; cancelled: boolean }> {
  const exts = extensionsForLanguages(settings.enabledLanguages);
  if (exts.length === 0) {
    return { processed: 0, cancelled: false };
  }
  const pattern = exts.length === 1 ? `**/*.${exts[0]}` : `**/*.{${exts.join(',')}}`;
  const exclude = fileFilter.excludeGlobPattern();
  const uris = await vscode.workspace.findFiles(pattern, exclude, undefined, token);
  output.appendLine(`[workspace] found ${uris.length} source file(s) matching patterns`);
  if (token.isCancellationRequested) {
    return { processed: 0, cancelled: true };
  }

  const openByUri = new Map<string, vscode.TextDocument>();
  for (const doc of vscode.workspace.textDocuments) {
    openByUri.set(doc.uri.toString(), doc);
  }

  let processed = 0;
  let visited = 0;
  for (let i = 0; i < uris.length; i += WORKSPACE_SCAN_CONCURRENCY) {
    if (token.isCancellationRequested) {
      return { processed, cancelled: true };
    }
    const batchUris = uris.slice(i, i + WORKSPACE_SCAN_CONCURRENCY);
    const results = await Promise.all(
      batchUris.map(async (uri): Promise<StreamedSourceFile | null> => {
        const openDoc = openByUri.get(uri.toString());
        if (openDoc) {
          const elig = fileFilter.isEligibleDocument(openDoc);
          if (!elig.ok) {
            return null;
          }
          return {
            uri,
            languageId: openDoc.languageId,
            folder: elig.folder,
            text: openDoc.getText(),
            document: openDoc
          };
        }

        const languageId = languageIdForPath(uri.fsPath);
        if (!languageId) {
          return null;
        }
        const elig = fileFilter.isEligibleUri(uri, languageId);
        if (!elig.ok) {
          return null;
        }

        try {
          const stat = await vscode.workspace.fs.stat(uri);
          if (stat.size > settings.maxFileBytes) {
            output.appendLine(
              `[workspace] skip ${vscode.workspace.asRelativePath(uri)}: ${stat.size} bytes exceeds maxFileBytes`
            );
            return null;
          }
          const buf = await vscode.workspace.fs.readFile(uri);
          if (buf.byteLength > settings.maxFileBytes) {
            return null;
          }
          const text = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength).toString('utf8');
          return {
            uri,
            languageId,
            folder: elig.folder,
            text,
            mtime: stat.mtime,
            size: stat.size
          };
        } catch (err) {
          output.appendLine(`[workspace] failed to read ${uri.fsPath}: ${err}`);
          return null;
        }
      })
    );

    if (token.isCancellationRequested) {
      return { processed, cancelled: true };
    }

    const batchFiles = results.filter((r): r is StreamedSourceFile => r !== null);
    if (batchFiles.length > 0) {
      await onBatch(batchFiles);
      processed += batchFiles.length;
    }

    visited += batchUris.length;
    progress.report({
      message: `${visited}/${uris.length} file(s)`,
      increment: uris.length > 0 ? (batchUris.length / uris.length) * 100 : 100
    });
  }

  return { processed, cancelled: token.isCancellationRequested };
}
