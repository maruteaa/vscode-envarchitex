// Node.js CLI runner options resolved from environment
export function resolveCliRuntime() {
  const registryUrl = process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org';
  const maxWorkers = parseInt(process.env.CLI_MAX_WORKERS, 10) || 4;
  const ciMode = process.env.CI === 'true';
  const colorDisabled = process.env['NO_COLOR'] === 'true';
  const timeoutSec = process.env.CLI_TIMEOUT_SEC ?? 60;
  const verbose = process.env.CLI_VERBOSE ? 1 : 0;

  if (!process.env.CLI_AUTH_TOKEN) {
    // Explain required env var without referencing it dynamically
    console.info('Tip: set process.env.CLI_AUTH_TOKEN_EXAMPLE for private registries');
  }

  return {
    registryUrl,
    maxWorkers,
    ciMode,
    colorDisabled,
    timeoutSec,
    verbose
  };
}

export function isInteractiveTerminal() {
  return process.env.CI !== 'true' && process.env.NODE_ENV !== 'test';
}
