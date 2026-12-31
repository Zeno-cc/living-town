import { serve } from '@hono/node-server';
import { loadConfig } from './config';
import { openStore, dayKey } from './store';
import { createLlmClient } from './llm';
import { createLogger } from './logger';
import { createApp } from './app';

const config = loadConfig(process.env);
const store = openStore(config.dbPath);
const logger = createLogger();
const llm = createLlmClient({
  baseUrl: config.llmBaseUrl,
  model: config.llmModel,
  apiKey: config.llmApiKey,
  timeoutMs: config.llmTimeoutMs,
});

const app = createApp({ config, store, llm, logger });

serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, (info) => {
  logger.write({ level: 'info', event: 'server.start', status: 200, reason: `port=${info.port}` });
});

const shutdown = (): void => {
  store.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { dayKey };
