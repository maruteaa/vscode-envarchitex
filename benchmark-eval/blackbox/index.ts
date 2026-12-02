import * as fs from 'node:fs';
import * as path from 'node:path';
import Mocha from 'mocha';

export function run(): Promise<void> {
  const mocha = new Mocha({
    ui: 'tdd',
    color: true,
    timeout: 30000
  });

  const repoRoot = path.resolve(__dirname, '..', '..', '..');
  const coreOutTest = path.join(repoRoot, 'out', 'test');

  for (const coreFile of ['extension.test.js', 'inference.test.js']) {
    const full = path.join(coreOutTest, coreFile);
    if (fs.existsSync(full)) {
      mocha.addFile(full);
    }
  }
  mocha.addFile(path.join(__dirname, 'blackbox.test.js'));

  return new Promise((resolve, reject) => {
    try {
      mocha.run((failures) => {
        if (failures > 0) {
          reject(new Error(`${failures} test(s) failed.`));
        } else {
          resolve();
        }
      });
    } catch (err) {
      reject(err);
    }
  });
}
