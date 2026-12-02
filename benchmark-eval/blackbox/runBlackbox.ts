import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';

async function main(): Promise<void> {
  // Ensure VS Code launches as Electron rather than plain Node when invoked from an Electron-based terminal
  delete process.env.ELECTRON_RUN_AS_NODE;

  const rootDir = path.resolve(__dirname, '..', '..');
  const repoRoot = path.resolve(rootDir, '..');
  const workspaceDir = path.join(rootDir, '.test-workspace', 'app');
  const vscodeDir = path.join(workspaceDir, '.vscode');
  const userDataDir = path.join(rootDir, '.vscode-test', 'user-data');
  const extensionsDir = path.join(rootDir, '.vscode-test', 'extensions');

  fs.mkdirSync(vscodeDir, { recursive: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(extensionsDir, { recursive: true });

  fs.writeFileSync(path.join(workspaceDir, '.env'), '', 'utf8');
  fs.writeFileSync(path.join(workspaceDir, '.env.example'), '', 'utf8');
  fs.writeFileSync(
    path.join(vscodeDir, 'settings.json'),
    JSON.stringify(
      {
        'envarchitex.syncMode': 'manual',
        'envarchitex.syncEnvFromExample.mode': 'manual',
        'envarchitex.syncExampleFromEnv.mode': 'manual',
        'envarchitex.notifications.onSync': 'off'
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  let vscodeExecutablePath: string | undefined = process.env.VSCODE_EXECUTABLE_PATH;
  if (!vscodeExecutablePath && process.platform === 'win32') {
    const winDefault = path.join(
      os.homedir(),
      'AppData',
      'Local',
      'Programs',
      'Microsoft VS Code',
      'Code.exe'
    );
    if (fs.existsSync(winDefault)) {
      vscodeExecutablePath = winDefault;
    }
  }

  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: repoRoot,
    extensionTestsPath: path.join(rootDir, 'out', 'blackbox', 'index.js'),
    launchArgs: [
      workspaceDir,
      `--user-data-dir=${userDataDir}`,
      `--extensions-dir=${extensionsDir}`,
      '--disable-extensions'
    ]
  });
}

main().catch((err) => {
  console.error('[runBlackbox] Failed to run VS Code tests:', err);
  process.exit(1);
});
