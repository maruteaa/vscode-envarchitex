import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';

let resetSeq = 0;

export function getWorkspaceFolder(): vscode.WorkspaceFolder {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    throw new Error('No workspace folder open in VS Code Extension Host.');
  }
  return folders[0];
}

export function workspaceFileUri(relPath: string): vscode.Uri {
  const folder = getWorkspaceFolder();
  return vscode.Uri.file(path.join(folder.uri.fsPath, relPath));
}

export async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function revertAndCloseAllEditors(): Promise<void> {
  let guard = 0;
  while (vscode.window.activeTextEditor && guard < 20) {
    guard++;
    if (vscode.window.activeTextEditor.document.isDirty) {
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    } else {
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    }
  }
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
}

export interface ResetOptions {
  envContent?: string;
  exampleContent?: string;
  files?: Record<string, string>;
  settings?: Record<string, unknown>;
}

async function writeFileWithRetry(filePath: string, content: string): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      fs.writeFileSync(filePath, content, 'utf8');
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as { code?: string } | null)?.code;
      if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
        await sleep(60);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function resetWorkspaceFiles(options: ResetOptions = {}): Promise<void> {
  await revertAndCloseAllEditors();

  const folder = getWorkspaceFolder();
  const rootFs = folder.uri.fsPath;

  for (const entry of fs.readdirSync(rootFs)) {
    if (entry === '.vscode' || entry === '.env' || entry === '.env.example') {
      continue;
    }
    fs.rmSync(path.join(rootFs, entry), {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50
    });
  }

  await writeFileWithRetry(path.join(rootFs, '.env'), options.envContent ?? '');
  await writeFileWithRetry(path.join(rootFs, '.env.example'), options.exampleContent ?? '');

  if (options.files) {
    for (const [rel, content] of Object.entries(options.files)) {
      const fullPath = path.join(rootFs, rel);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
    }
  }

  const cfg = vscode.workspace.getConfiguration('envarchitex', folder.uri);
  const defaults: Record<string, unknown> = {
    syncMode: 'manual',
    'syncEnvFromExample.mode': 'manual',
    'syncExampleFromEnv.mode': 'manual',
    'diagnostics.envExample': 'warning',
    'diagnostics.envLocal': 'info',
    'typeInference.enabled': true,
    'typeInference.emitTypeComment': true,
    'notifications.onSync': 'off'
  };

  const merged = { ...defaults, ...(options.settings ?? {}) };
  for (const [key, value] of Object.entries(merged)) {
    await cfg.update(key, value, vscode.ConfigurationTarget.Workspace);
  }

  // Trigger EnvWorkspace.refreshAll() deterministically via config change listener
  resetSeq++;
  await cfg.update('maxFileBytes', 1_048_576 + resetSeq, vscode.ConfigurationTarget.Workspace);
  await sleep(150);
}

export async function openAndShowFile(relPath: string, content?: string): Promise<vscode.TextDocument> {
  const uri = workspaceFileUri(relPath);
  if (content !== undefined) {
    const dir = path.dirname(uri.fsPath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(uri.fsPath, content, 'utf8');
  }
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc, { preview: false });
  return doc;
}

export async function waitForDiagnostics(
  uri: vscode.Uri,
  predicate: (diags: vscode.Diagnostic[]) => boolean,
  timeoutMs = 8000
): Promise<vscode.Diagnostic[]> {
  const deadline = Date.now() + timeoutMs;
  let last: vscode.Diagnostic[] = [];
  while (Date.now() < deadline) {
    last = vscode.languages.getDiagnostics(uri).filter((d) => d.source === 'EnvArchitex');
    if (predicate(last)) {
      return last;
    }
    await sleep(50);
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for diagnostics on ${uri.fsPath}. Last count=${last.length}: ${last.map((d) => `${String(d.code)}:${d.message}`).join(' | ')}`
  );
}

export async function waitForFileContent(
  uri: vscode.Uri,
  predicate: (text: string) => boolean,
  timeoutMs = 8000
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let lastText = '';
  while (Date.now() < deadline) {
    try {
      const buf = await vscode.workspace.fs.readFile(uri);
      lastText = Buffer.from(buf).toString('utf8');
      if (predicate(lastText)) {
        return lastText;
      }
    } catch {
      /* file may not exist yet */
    }
    await sleep(50);
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for file content on ${uri.fsPath}. Last content:\n${lastText}`
  );
}

export async function applyAndSaveEdit(doc: vscode.TextDocument, newText: string): Promise<void> {
  const edit = new vscode.WorkspaceEdit();
  const fullRange = new vscode.Range(
    doc.positionAt(0),
    doc.positionAt(doc.getText().length)
  );
  edit.replace(doc.uri, fullRange, newText);
  const ok = await vscode.workspace.applyEdit(edit);
  if (!ok) {
    throw new Error(`Failed to apply WorkspaceEdit on ${doc.uri.fsPath}`);
  }
  await doc.save();
}
