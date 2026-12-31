export interface Config {
  port: number;
  dbPath: string;
  sessionSecret: string;
  allowedOrigin: string;
  llmBaseUrl: string;
  llmModel: string;
  llmApiKey: string;
  dailyGlobalLimit: number;
  perIpDailyLimit: number;
  perSaveDailyLimit: number;
  tokenHardLimit: number;
  tokenSoftLimit: number;
  tokenEstimate: number;
  llmTimeoutMs: number;
  tokenTtlSeconds: number;
  ipWindowMs: number;
  ipWindowMax: number;
  cacheMaxEntries: number;
  cacheReserveOnFailure: boolean;
}

function intEnv(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`invalid integer env ${key}`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const sessionSecret = env.SESSION_SECRET ?? '';
  if (sessionSecret.length < 16) {
    throw new Error('SESSION_SECRET must be at least 16 characters');
  }
  const allowedOrigin = (env.ALLOWED_ORIGIN ?? '').replace(/\/+$/, '');
  if (allowedOrigin === '') {
    throw new Error('ALLOWED_ORIGIN is required');
  }
  return {
    port: intEnv(env, 'PORT', 8787),
    dbPath: env.DB_PATH ?? '/data/api.sqlite',
    sessionSecret,
    allowedOrigin,
    llmBaseUrl: (env.LLM_BASE_URL ?? '').replace(/\/+$/, ''),
    llmModel: env.LLM_MODEL ?? '',
    llmApiKey: env.LLM_API_KEY ?? '',
    dailyGlobalLimit: intEnv(env, 'DAILY_GLOBAL_LIMIT', 1200),
    perIpDailyLimit: intEnv(env, 'PER_IP_DAILY_LIMIT', 30),
    perSaveDailyLimit: intEnv(env, 'PER_SAVE_DAILY_LIMIT', 8),
    tokenHardLimit: intEnv(env, 'TOKEN_HARD_LIMIT', 10000),
    tokenSoftLimit: intEnv(env, 'TOKEN_SOFT_LIMIT', 9000),
    tokenEstimate: intEnv(env, 'TOKEN_ESTIMATE', 8),
    llmTimeoutMs: intEnv(env, 'LLM_TIMEOUT_MS', 8000),
    tokenTtlSeconds: intEnv(env, 'TOKEN_TTL_SECONDS', 900),
    ipWindowMs: intEnv(env, 'IP_WINDOW_MS', 60000),
    ipWindowMax: intEnv(env, 'IP_WINDOW_MAX', 60),
    cacheMaxEntries: intEnv(env, 'CACHE_MAX_ENTRIES', 500),
    cacheReserveOnFailure: env.CACHE_RESERVE_ON_FAILURE !== 'false',
  };
}
