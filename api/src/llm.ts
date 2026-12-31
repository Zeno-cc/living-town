import type { LlmMessage } from './prompt';
import type { ChatOutput } from './schema';
import { parseModelOutput } from './schema';

export interface LlmConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
}

export type LlmResult =
  | { ok: true; output: ChatOutput; tokens: number }
  | { ok: false; reason: 'unconfigured' | 'timeout' | 'http' | 'network' | 'parse' };

export interface LlmClient {
  complete(messages: LlmMessage[]): Promise<LlmResult>;
}

export function createLlmClient(config: LlmConfig, fetchImpl: typeof fetch = fetch): LlmClient {
  const configured = config.baseUrl !== '' && config.model !== '' && config.apiKey !== '';
  return {
    async complete(messages: LlmMessage[]): Promise<LlmResult> {
      if (!configured) return { ok: false, reason: 'unconfigured' };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.timeoutMs);
      try {
        const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages,
            max_tokens: 160,
            temperature: 0.8,
            response_format: { type: 'json_object' },
          }),
          signal: controller.signal,
        });
        if (!response.ok) return { ok: false, reason: 'http' };
        const data = (await response.json()) as {
          choices?: { message?: { content?: string } }[];
          usage?: { total_tokens?: number };
        };
        const content = data.choices?.[0]?.message?.content;
        if (typeof content !== 'string') return { ok: false, reason: 'parse' };
        const output = parseModelOutput(content);
        if (!output) return { ok: false, reason: 'parse' };
        const tokens =
          typeof data.usage?.total_tokens === 'number' && Number.isFinite(data.usage.total_tokens)
            ? Math.max(0, Math.round(data.usage.total_tokens))
            : 0;
        return { ok: true, output, tokens };
      } catch (error) {
        if (controller.signal.aborted) return { ok: false, reason: 'timeout' };
        return { ok: false, reason: 'network' };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
