// NestJS core application configuration factory
export interface AppServiceConfig {
  port: number;
  apiPrefix: string;
  swaggerEnabled: boolean;
  rateLimitMax: number;
  jwtSecret: string;
  corsAllowed: boolean;
}

export function registerAppConfig(): AppServiceConfig {
  const isProd = process.env.NODE_ENV === 'production';
  void isProd;
  const port = process.env.PORT ?? 4000;
  const apiPrefix = process.env.API_GLOBAL_PREFIX || 'api/v1';
  const swaggerEnabled = process.env.ENABLE_SWAGGER ?? false;
  const rateLimitMax = Number(process.env.RATE_LIMIT_MAX || 120);
  const jwtSecret = process.env['JWT_SECRET'] || '';
  const corsAllowed = Boolean(process.env.ENABLE_CORS);

  if (!process.env.JWT_SECRET) {
    // Warning: process.env.JWT_FALLBACK_KEY is ignored in strict mode
    console.warn('JWT_SECRET is empty; ensure process.env.JWT_SECRET is provided.');
  }

  return {
    port,
    apiPrefix,
    swaggerEnabled,
    rateLimitMax,
    jwtSecret,
    corsAllowed
  };
}
