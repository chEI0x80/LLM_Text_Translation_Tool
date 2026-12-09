/**
 * BGS 1.3.2 LLM 用戶端
 *
 * 呼叫 OpenAI 相容 API（EIR-001、EIR-002、DIC-003）。
 * 不使用任何 chrome API，所以也能在 Node（scripts/try-llm.mjs）與單元測試中執行。
 * 提示詞集中在這個檔案管理（MTR-002）。
 */
import { parseTranslationArray } from './response-parser.js';
import { getLanguage } from '../shared/languages.js';

export const DEFAULTS = { timeoutMs: 90_000, retries: 2 }; // RLR-001、RLR-003

export class LlmError extends Error {
  constructor(message, { retryable = true } = {}) {
    super(message);
    this.name = 'LlmError';
    this.retryable = retryable;
  }
}

/** 組合翻譯提示詞 */
export function buildMessages(texts, { targetLang, pageTitle } = {}) {
  const lang = getLanguage(targetLang).promptName;
  const rules = [
    `You are a professional web page translator. Translate every string in the user's JSON array into ${lang}.`,
    'Rules:',
    `1. Return ONLY a JSON array of strings with exactly ${texts.length} items, in the same order. No explanations, no code fences.`,
    '2. Keep placeholder tags such as <0>, </0> and <1/> unchanged, placed around the corresponding translated words.',
    '3. Keep URLs, code, numbers and names that should not be translated as they are.',
    `4. If a string is already in ${lang}, return it unchanged.`,
  ];
  if (pageTitle) rules.push(`Context: the text comes from a web page titled "${pageTitle}".`);
  return [
    { role: 'system', content: rules.join('\n') },
    { role: 'user', content: JSON.stringify(texts) },
  ];
}

async function request(settings, path, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${settings.apiUrl}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}),
      },
    });
  } catch (e) {
    if (controller.signal.aborted) throw new LlmError(`LLM 伺服器超過 ${timeoutMs / 1000} 秒未回應`);
    throw new LlmError('無法連線到 LLM 伺服器，請確認 API URL 與網路');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) {
    throw new LlmError('API Key 錯誤或沒有權限', { retryable: false });
  }
  if (res.status === 404) {
    throw new LlmError('找不到 API 端點，請確認 API URL（通常以 /v1 結尾）', { retryable: false });
  }
  if (!res.ok) throw new LlmError(`LLM 伺服器錯誤（HTTP ${res.status}）`);
  try {
    return await res.json();
  } catch {
    throw new LlmError('LLM 伺服器回傳的不是 JSON');
  }
}

/**
 * 翻譯一批文字，失敗時重試（FNR-008）。
 * @param {{apiUrl: string, apiKey: string, model: string}} settings
 * @param {string[]} texts
 * @returns {Promise<string[]>} 與 texts 一一對應的譯文
 */
export async function translateTexts(settings, texts, context = {}, options = {}) {
  const { timeoutMs, retries } = { ...DEFAULTS, ...options };
  const body = JSON.stringify({
    model: settings.model,
    temperature: 0.2,
    messages: buildMessages(texts, context),
  });
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const data = await request(settings, '/chat/completions', { method: 'POST', body }, timeoutMs);
      return parseTranslationArray(data?.choices?.[0]?.message?.content, texts.length);
    } catch (e) {
      lastError = e;
      if (e instanceof LlmError && !e.retryable) break;
    }
  }
  throw lastError;
}

/** 取得可用模型列表，用於連線測試（EIR-002） */
export async function listModels(settings, { timeoutMs = 15_000 } = {}) {
  const data = await request(settings, '/models', { method: 'GET' }, timeoutMs);
  if (!Array.isArray(data?.data)) throw new LlmError('回應格式不符合 OpenAI /models API', { retryable: false });
  return data.data.map((m) => m.id);
}
