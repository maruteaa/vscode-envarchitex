import * as vscode from 'vscode';
import { EnvWorkspace } from '../env/EnvWorkspace.js';
import { EnvReferenceScanner } from '../detection/EnvReferenceScanner.js';
import type { Settings } from '../config/Settings.js';
import type { VariableToAdd } from '../env/EnvExampleWriter.js';
import type { EnvType } from '../detection/TypeInferenceEngine.js';

const ADD_TO_EXAMPLE_CMD = 'envarchitex.internal.addToExample';
const ADD_TO_ENV_CMD = 'envarchitex.internal.addToEnv';

export interface AddArgs {
  targetUri: vscode.Uri;
  variables: VariableToAdd[];
}

interface GroupedMissing {
  key: string;
  type: EnvType;
  diags: vscode.Diagnostic[];
}

export class EnvCodeActionProvider implements vscode.CodeActionProvider {
  static readonly metadata: vscode.CodeActionProviderMetadata = {
    providedCodeActionKinds: [vscode.CodeActionKind.QuickFix]
  };

  constructor(
    private readonly scanner: EnvReferenceScanner,
    private readonly workspace: EnvWorkspace,
    private readonly settings: Settings,
    private readonly output: vscode.OutputChannel
  ) {}

  async provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
    _token: vscode.CancellationToken
  ): Promise<vscode.CodeAction[]> {
    if (!this.settings.enabledLanguages.includes(document.languageId)) {
      return [];
    }
    const diagnostics = context.diagnostics.filter((d) => d.source === 'EnvArchitex');
    if (diagnostics.length === 0) {
      return [];
    }
    const folder = this.workspace.folderFor(document.uri);
    if (!folder) {
      return [];
    }

    const { references } = await this.scanner.scanDocument(
      document,
      this.settings.typeInferenceEnabled
    );
    const typeByKey = new Map<string, EnvType>();
    for (const ref of references) {
      typeByKey.set(ref.key, ref.inferredType);
    }

    const missingExample = new Map<string, GroupedMissing>();
    const missingLocal = new Map<string, GroupedMissing>();

    for (const diag of diagnostics) {
      const key = this.keyFromDiagnostic(diag);
      if (!key) {
        continue;
      }
      const type = typeByKey.get(key) ?? 'string';
      if (diag.code === 'missing-from-example') {
        const entry = missingExample.get(key);
        if (entry) {
          entry.diags.push(diag);
        } else {
          missingExample.set(key, { key, type, diags: [diag] });
        }
      } else if (diag.code === 'missing-from-local') {
        const entry = missingLocal.get(key);
        if (entry) {
          entry.diags.push(diag);
        } else {
          missingLocal.set(key, { key, type, diags: [diag] });
        }
      }
    }

    const actions: vscode.CodeAction[] = [];
    const offeredTargets = new Set<string>();
    const offeredSources = new Set<string>();
    const preferredExampleKeys = new Set<string>();

    for (const mapping of this.workspace.getMappings()) {
      for (const target of mapping.targets) {
        if (offeredTargets.has(target)) {
          continue;
        }
        offeredTargets.add(target);

        const missingForTarget = [...missingExample.values()].filter(
          (m) => !this.workspace.hasKeyInFile(folder.uri.fsPath, target, m.key)
        );
        if (missingForTarget.length === 0) {
          continue;
        }

        const targetUri = this.workspace.getFileUri(folder.uri.fsPath, target);
        for (const m of missingForTarget) {
          const a = new vscode.CodeAction(
            `Add '${m.key}' to ${target}`,
            vscode.CodeActionKind.QuickFix
          );
          a.diagnostics = m.diags;
          if (!preferredExampleKeys.has(m.key)) {
            a.isPreferred = true;
            preferredExampleKeys.add(m.key);
          }
          a.command = {
            command: ADD_TO_EXAMPLE_CMD,
            title: a.title,
            arguments: [
              {
                targetUri,
                variables: [{ key: m.key, type: m.type }]
              } satisfies AddArgs
            ]
          };
          actions.push(a);
        }

        if (missingForTarget.length > 1) {
          const batch = new vscode.CodeAction(
            `Add ${missingForTarget.length} missing variables to ${target}`,
            vscode.CodeActionKind.QuickFix
          );
          batch.diagnostics = missingForTarget.flatMap((m) => m.diags);
          batch.command = {
            command: ADD_TO_EXAMPLE_CMD,
            title: batch.title,
            arguments: [
              {
                targetUri,
                variables: missingForTarget.map((m) => ({ key: m.key, type: m.type }))
              } satisfies AddArgs
            ]
          };
          actions.push(batch);
        }
      }

      if (!offeredSources.has(mapping.source)) {
        offeredSources.add(mapping.source);
        const missingForSource = [...missingLocal.values()].filter(
          (m) => !this.workspace.hasKeyInFile(folder.uri.fsPath, mapping.source, m.key)
        );
        const sourceUri = this.workspace.getFileUri(folder.uri.fsPath, mapping.source);
        for (const m of missingForSource) {
          const a = new vscode.CodeAction(
            `Add '${m.key}' to ${mapping.source} (empty placeholder)`,
            vscode.CodeActionKind.QuickFix
          );
          a.diagnostics = m.diags;
          a.command = {
            command: ADD_TO_ENV_CMD,
            title: a.title,
            arguments: [
              {
                targetUri: sourceUri,
                variables: [{ key: m.key, type: m.type }]
              } satisfies AddArgs
            ]
          };
          actions.push(a);
        }
      }
    }

    this.output.appendLine(`[quickfix] offered ${actions.length} action(s)`);
    return actions;
  }

  private keyFromDiagnostic(diag: vscode.Diagnostic): string | null {
    const m = /'([^']+)'/.exec(diag.message);
    return m ? m[1] : null;
  }
}
