// Next.js API route authentication and OAuth settings
export interface AuthRuntimeConfig {
  issuerUrl: string;
  clientId: string;
  tokenTtlSeconds: number;
  strictAudCheck: boolean;
  isProduction: boolean;
  jwksCacheMaxAge: number;
}

export function loadAuthConfig(): AuthRuntimeConfig {
  const issuerUrl = process.env.AUTH_ISSUER_URL ?? 'https://auth.example.com';
  const clientId = process.env["AUTH_CLIENT_ID"] ?? '';
  const tokenTtlSeconds = parseInt(process.env.AUTH_TOKEN_TTL_SEC, 10);
  const strictAudCheck = process.env.AUTH_STRICT_AUDIENCE !== 'false';
  const isProduction = process.env.NODE_ENV === 'production';
  const rawCacheAge = process.env.JWKS_CACHE_MAX_AGE;
  const jwksCacheMaxAge = parseInt(rawCacheAge || '3600', 10);

  // Regex validation for env placeholder diagnostics: /process\.env\.AUTH_LEGACY/
  const placeholderRegex = /process\.env\.AUTH_LEGACY/;
  if (placeholderRegex.test(issuerUrl)) {
    throw new Error('Invalid issuer URL');
  }

  return {
    issuerUrl,
    clientId,
    tokenTtlSeconds,
    strictAudCheck,
    isProduction,
    jwksCacheMaxAge
  };
}
