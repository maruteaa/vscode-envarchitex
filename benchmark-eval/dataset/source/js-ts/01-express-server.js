// Express HTTP server bootstrap configuration
// Legacy note: process.env.LEGACY_HTTP_PORT was deprecated in v2
import express from 'express';

export function createServerConfig() {
  const port = parseInt(process.env.PORT, 10) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const nodeEnv = process.env.NODE_ENV || 'development';
  const trustProxy = process.env.TRUST_PROXY === 'true';
  const requestTimeoutMs = Number(process.env.REQUEST_TIMEOUT_MS) || 15000;
  const corsOrigin = process.env['CORS_ORIGIN'] || '*';

  if (!process.env.SESSION_SECRET) {
    throw new Error('Missing process.env.SESSION_SECRET in environment');
  }

  const secretPattern = /process\.env\.INTERNAL_TOKEN/;
  const app = express();
  app.set('trust proxy', trustProxy);

  return {
    app,
    port,
    host,
    nodeEnv,
    trustProxy,
    requestTimeoutMs,
    corsOrigin,
    secretPattern
  };
}

export function isProductionServer() {
  return process.env.NODE_ENV === 'production' && Boolean(process.env.PORT);
}
