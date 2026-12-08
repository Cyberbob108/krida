export interface AppConfig {
  nodeEnv: string;
  port: number;
  appUrl: string;
  publicJoinBaseUrl: string;
  corsOrigins: string[];
  dbDriver: 'postgres' | 'memory';
  databaseUrl: string;
  redisDriver: 'redis' | 'memory';
  redisUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  cookieSecure: boolean | 'auto';
  adminBootstrapEmail?: string;
  adminBootstrapPassword?: string;
  adminBootstrapName: string;
  maxImageSizeBytes: number;
  throttleTtlMs: number;
  throttleLimit: number;
  joinThrottleLimit: number;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const dbDriver = (process.env.DB_DRIVER || 'postgres') as 'postgres' | 'memory';
  const redisDriver = (process.env.REDIS_DRIVER || 'redis') as 'redis' | 'memory';

  const jwtSecret = process.env.JWT_SECRET || '';
  if (nodeEnv === 'production' && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 characters in production.');
  }
  if (!jwtSecret) {
    throw new Error('JWT_SECRET environment variable is required.');
  }

  const databaseUrl = process.env.DATABASE_URL || '';
  if (dbDriver === 'postgres' && !databaseUrl) {
    throw new Error('DATABASE_URL is required when DB_DRIVER=postgres.');
  }

  const redisUrl = process.env.REDIS_URL || '';
  if (redisDriver === 'redis' && !redisUrl) {
    throw new Error('REDIS_URL is required when REDIS_DRIVER=redis.');
  }

  const corsRaw = process.env.CORS_ORIGINS || 'http://localhost:5173';
  const corsOrigins = corsRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const cookieSecureRaw = (process.env.COOKIE_SECURE || 'auto').toLowerCase();
  const cookieSecure: boolean | 'auto' =
    cookieSecureRaw === 'true' ? true : cookieSecureRaw === 'false' ? false : 'auto';

  return {
    nodeEnv,
    port: Number(process.env.PORT || 4000),
    appUrl: process.env.APP_URL || 'http://localhost:5173',
    publicJoinBaseUrl: process.env.PUBLIC_JOIN_BASE_URL || 'auto',
    corsOrigins,
    dbDriver,
    databaseUrl,
    redisDriver,
    redisUrl,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
    cookieSecure,
    adminBootstrapEmail: process.env.ADMIN_BOOTSTRAP_EMAIL,
    adminBootstrapPassword: process.env.ADMIN_BOOTSTRAP_PASSWORD,
    adminBootstrapName: process.env.ADMIN_BOOTSTRAP_NAME || 'Event Host Admin',
    maxImageSizeBytes: Number(process.env.MAX_IMAGE_SIZE_BYTES || 2 * 1024 * 1024),
    throttleTtlMs: Number(process.env.THROTTLE_TTL_MS || 60_000),
    throttleLimit: Number(process.env.THROTTLE_LIMIT || 120),
    joinThrottleLimit: Number(process.env.JOIN_THROTTLE_LIMIT || 20),
  };
}
