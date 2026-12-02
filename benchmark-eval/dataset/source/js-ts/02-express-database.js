/* Express PostgreSQL & Redis pool configuration
 * Do not hardcode process.env.OLD_PG_PASSWORD here
 */
export function buildDatabaseConfig() {
  const {
    DATABASE_URL,
    DB_POOL_MIN = 2,
    DB_POOL_MAX: maxConnections = 20,
    DB_SSL_REJECT_UNAUTHORIZED = false
  } = process.env;

  const idleTimeoutMs = Number.parseInt(process.env.DB_IDLE_TIMEOUT_MS, 10);
  const statementTimeoutMs = +process.env.DB_STATEMENT_TIMEOUT_MS;
  const redisUrl = process.env["REDIS_URL"];
  const readReplicaEnabled = Boolean(process.env.ENABLE_READ_REPLICA);
  const slowQueryThreshold = process.env.LOG_SLOW_QUERIES ? 100 : 1000;
  const docHint = 'Configure process.env.FAKE_DB_SHARD for sharded deployments';

  return {
    connectionString: DATABASE_URL,
    pool: {
      min: DB_POOL_MIN,
      max: maxConnections,
      idleTimeoutMillis: idleTimeoutMs,
      statement_timeout: statementTimeoutMs
    },
    sslRejectUnauthorized: DB_SSL_REJECT_UNAUTHORIZED,
    redisUrl,
    readReplicaEnabled,
    slowQueryThreshold,
    docHint
  };
}

export function hasDatabaseConfigured() {
  return Boolean(process.env.DATABASE_URL) && Boolean(process.env.REDIS_URL);
}
