import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  port: number;
  nodeEnv: string;
  instanceId: string;
  jwtSecret: string;
  sqlitePath: string;
  databaseUrl: string | null;
  redisUrl: string | null;
  simulatorEnabled: boolean;
  simulatorIntervalMs: number;
  adminEmail: string;
  adminPassword: string;
  adminName: string;
  cricApiKey: string | null;
  cricApiCacheTtlMs: number;
  dataSportsApiKey: string | null;
  dataSportsCacheTtlMs: number;
  llm: {
    geminiApiKey: string | null;
    geminiModel: string;
    groqApiKey: string | null;
    groqModel: string;
    openrouterApiKey: string | null;
    openrouterModel: string;
    openaiApiKey: string | null;
    openaiBaseUrl: string;
    openaiModel: string;
  };
}

export function loadConfig(overrides?: Partial<AppConfig>): AppConfig {
  const base: AppConfig = {
    port: Number(process.env.PORT || 3000),
    nodeEnv: process.env.NODE_ENV || 'development',
    instanceId: process.env.INSTANCE_ID || `hub-${process.pid}`,
    jwtSecret: process.env.JWT_SECRET || 'krikbuzz-live-dev-secret-change-me',
    sqlitePath: process.env.SQLITE_PATH || './data/krikbuzz.db',
    databaseUrl: process.env.DATABASE_URL?.trim() || null,
    redisUrl: process.env.REDIS_URL?.trim() || null,
    simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
    simulatorIntervalMs: Math.max(250, Number(process.env.SIMULATOR_INTERVAL_MS || 2500)),
    adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').trim().toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD || 'Admin@1234',
    adminName: process.env.ADMIN_NAME || 'Match Referee',
    cricApiKey: process.env.CRICAPI_KEY?.trim() || null,
    cricApiCacheTtlMs: Math.max(10_000, Number(process.env.CRICAPI_CACHE_TTL_MS || 60_000)),
    dataSportsApiKey: process.env.DATASPORTS_API_KEY?.trim() || null,
    dataSportsCacheTtlMs: Math.max(5_000, Number(process.env.DATASPORTS_CACHE_TTL_MS || 15_000)),
    llm: {
      geminiApiKey: process.env.GEMINI_API_KEY?.trim() || null,
      geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      groqApiKey: process.env.GROQ_API_KEY?.trim() || null,
      groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
      openrouterApiKey: process.env.OPENROUTER_API_KEY?.trim() || null,
      openrouterModel: process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-001',
      openaiApiKey: process.env.OPENAI_API_KEY?.trim() || null,
      openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
      openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    },
  };
  const config = { ...base, ...overrides };
  if (config.nodeEnv === 'production') {
    if (config.jwtSecret.length < 32 || config.jwtSecret.startsWith('replace-with-') || config.jwtSecret === 'krikbuzz-live-dev-secret-change-me' || config.jwtSecret === 'krikbuzz-cluster-secret') {
      throw new Error('Production requires a unique JWT_SECRET of at least 32 characters');
    }
    if (config.adminPassword.length < 12 || config.adminPassword === 'Admin@1234') {
      throw new Error('Production requires a unique ADMIN_PASSWORD of at least 12 characters');
    }
  }
  return config;
}
