import { AppConfig } from '../config.js';

export interface LlmMessage {
  role: 'system' | 'user';
  content: string;
}

export interface LlmCompletionResult {
  text: string;
  provider: 'gemini' | 'groq' | 'openrouter' | 'openai';
}

export class LlmClient {
  private readonly cfg: AppConfig['llm'];
  private lastGeminiWarningAt = 0;

  private warnGemini(reason: string): void {
    const now = Date.now();
    if (now - this.lastGeminiWarningAt < 60_000) return;
    this.lastGeminiWarningAt = now;
    console.warn(`[AI] Gemini request failed: ${reason}`);
  }

  constructor(cfg: AppConfig['llm']) {
    this.cfg = cfg;
  }

  get isConfigured(): boolean {
    return Boolean(
      this.cfg.geminiApiKey ||
        this.cfg.groqApiKey ||
        this.cfg.openrouterApiKey ||
        this.cfg.openaiApiKey
    );
  }

  async complete(
    messages: LlmMessage[],
    options: { maxTokens?: number; temperature?: number; timeoutMs?: number } = {}
  ): Promise<LlmCompletionResult | null> {
    if (!this.isConfigured) return null;
    const timeoutMs = options.timeoutMs ?? 4500;
    const maxTokens = options.maxTokens ?? 250;
    const temperature = options.temperature ?? 0.2;

    if (this.cfg.geminiApiKey) {
      const res = await this.callGemini(messages, maxTokens, temperature, timeoutMs);
      if (res) return { text: res, provider: 'gemini' };
    }
    if (this.cfg.groqApiKey) {
      const res = await this.callOpenAiCompatible(
        'https://api.groq.com/openai/v1/chat/completions',
        this.cfg.groqApiKey,
        this.cfg.groqModel,
        messages,
        maxTokens,
        temperature,
        timeoutMs
      );
      if (res) return { text: res, provider: 'groq' };
    }
    if (this.cfg.openrouterApiKey) {
      const res = await this.callOpenAiCompatible(
        'https://openrouter.ai/api/v1/chat/completions',
        this.cfg.openrouterApiKey,
        this.cfg.openrouterModel,
        messages,
        maxTokens,
        temperature,
        timeoutMs
      );
      if (res) return { text: res, provider: 'openrouter' };
    }
    if (this.cfg.openaiApiKey) {
      const base = this.cfg.openaiBaseUrl.replace(/\/+$/, '');
      const res = await this.callOpenAiCompatible(
        `${base}/chat/completions`,
        this.cfg.openaiApiKey,
        this.cfg.openaiModel,
        messages,
        maxTokens,
        temperature,
        timeoutMs
      );
      if (res) return { text: res, provider: 'openai' };
    }

    return null;
  }

  private async callGemini(
    messages: LlmMessage[],
    maxTokens: number,
    temperature: number,
    timeoutMs: number
  ): Promise<string | null> {
    const systemMsg = messages.find((m) => m.role === 'system')?.content;
    const userText = messages
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .join('\n\n');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.cfg.geminiModel
    )}:generateContent?key=${encodeURIComponent(this.cfg.geminiApiKey!)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
          contents: [{ role: 'user', parts: [{ text: userText }] }],
          generationConfig: {
            maxOutputTokens: maxTokens,
            temperature,
          },
        }),
      });
      if (!res.ok) {
        this.warnGemini(`HTTP ${res.status}`);
        return null;
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) this.warnGemini('empty response');
      return text || null;
    } catch (error) {
      this.warnGemini(error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network error');
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async callOpenAiCompatible(
    endpoint: string,
    apiKey: string,
    model: string,
    messages: LlmMessage[],
    maxTokens: number,
    temperature: number,
    timeoutMs: number
  ): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages,
          max_tokens: maxTokens,
          temperature,
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      return text || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
