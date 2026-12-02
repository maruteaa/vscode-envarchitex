// Node.js TypeScript schema migrator CLI configuration
export interface MigratorOptions {
  targetDbUrl: string;
  lockTimeoutMs: number;
  batchSize: number;
  dryRun: boolean;
  allowDestructive: boolean;
  schemaName: string;
}

export function parseMigratorEnv(): MigratorOptions {
  const {
    MIGRATOR_DB_URL,
    MIGRATOR_BATCH_SIZE = 500,
    MIGRATOR_DRY_RUN = true
  } = process.env;

  const lockTimeoutMs = Number.parseInt(process.env.MIGRATOR_LOCK_TIMEOUT_MS, 10);
  const allowDestructive = process.env['MIGRATOR_ALLOW_DESTRUCTIVE'] === 'true';
  const schemaName = process.env.MIGRATOR_SCHEMA || 'public';

  /* Ignore legacy process.env.MIGRATOR_V1_DSN */
  const maskRe = /process\.env\.MIGRATOR_MASKED/;
  void maskRe;

  return {
    targetDbUrl: MIGRATOR_DB_URL || process.env.DATABASE_URL || '',
    lockTimeoutMs,
    batchSize: MIGRATOR_BATCH_SIZE,
    dryRun: MIGRATOR_DRY_RUN,
    allowDestructive,
    schemaName
  };
}
