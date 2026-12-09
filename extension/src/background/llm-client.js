/**
 * BGS 1.3.2 LLM 用戶端
 *
 * 呼叫 OpenAI 相容 API（EIR-001、EIR-002、DIC-003）。
 * 不使用任何 chrome API，所以也能在 Node（scripts/try-llm.mjs）與單元測試中執行。
 * 提示詞集中在這個檔案管理（MTR-002）。
 */
import { parseTranslationArray } from './response-parser.js';
import { getLanguage } from '../shared/languages.js';
import { isKeyAllowedFor } from '../shared/key-guard.js';
import { getStyle, relevantTerms } from '../shared/preferences.js';

export const DEFAULTS = {
  timeoutMs: 90_000,          // RLR-001
  retries: 2,                 // RLR-003：格式錯誤、連線失敗時的重試次數
  rateLimitWaits: 3,          // 被限制請求次數（HTTP 429）時，最多等待幾次
  maxRateLimitWaitMs: 65_000, // 需要等更久（例如每日額度用完）就直接回報錯誤
};

export class LlmError extends Error {
  constructor(message, { retryable = true, retryAfterMs = null } = {}) {
    super(message);
    this.name = 'LlmError';
    this.retryable = retryable;
    /** 伺服器要求等待的時間（HTTP 429）；null 表示不是請求次數限制 */
    this.retryAfterMs = retryAfterMs;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 解析 HTTP 429 回應：依 Retry-After 標頭或錯誤訊息中的「retry in 35.4s」決定等待時間。
 * Gemini 的每日額度用完時（quotaId 含 PerDay）等待也沒用，直接回報。
 */
async function rateLimitError(res) {
  const body = await res.text().catch(() => '');
  if (/PerDay/i.test(body)) {
    return new LlmError('已達 LLM 服務今日的用量上限，請明天再試或更換服務', { retryable: false });
  }
  const header = Number(res.headers.get('retry-after'));
  const match = body.match(/retry in ([\d.]+)\s*s/i);
  const seconds = header > 0 ? header : match ? Number(match[1]) : 10;
  return new LlmError('LLM 服務請求次數超過限制，請稍後再試', {
    retryAfterMs: Math.ceil(seconds * 1000) + 500,
  });
}

/**
 * 組合翻譯提示詞。
 * @param {object} context
 * @param {string} [context.style]  翻譯風格 id（FNR-016）
 * @param {{source: string, target: string}[]} [context.glossary]  術語表（FNR-015），只附上這批用得到的詞條
 */
export function buildMessages(texts, { targetLang, pageTitle, style, glossary } = {}) {
  const lang = getLanguage(targetLang).promptName;
  const rules = [
    `You are a professional web page translator. Translate every string in the user's JSON array into ${lang}.`,
    'Rules:',
    `1. Return ONLY a JSON array of strings with exactly ${texts.length} items, in the same order. No explanations, no code fences.`,
    '2. Keep placeholder tags such as <0>, </0> and <1/> unchanged, placed around the corresponding translated words.',
    '3. Keep URLs, code, numbers and names that should not be translated as they are.',
    `4. If a string is already in ${lang}, return it unchanged.`,
  ];
  const stylePrompt = getStyle(style).prompt;
  if (stylePrompt) rules.push(`5. ${stylePrompt}`);
  const terms = relevantTerms(glossary, texts);
  if (terms.length > 0) {
    rules.push(`${rules.length - 1}. Always translate these terms exactly as specified (source => translation):`);
    for (const t of terms) rules.push(`   ${t.source} => ${t.target}`);
  }
  if (pageTitle) rules.push(`Context: the text comes from a web page titled "${pageTitle}".`);
  return [
    { role: 'system', content: rules.join('\n') },
    { role: 'user', content: JSON.stringify(texts) },
  ];
}

async function request(settings, path, init, timeoutMs) {
  // SFR-004：就算設定有誤，也絕不把 Google 金鑰送到其他伺服器
  if (!isKeyAllowedFor(settings.apiKey ?? '', settings.apiUrl)) {
    throw new LlmError('API Key 是 Google Gemini 的金鑰，不能送到其他伺服器，請到設定頁修正', { retryable: false });
  }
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
  if (res.status === 429) throw await rateLimitError(res);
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
  const { timeoutMs, retries, rateLimitWaits, maxRateLimitWaitMs } = { ...DEFAULTS, ...options };
  const body = JSON.stringify({
    model: settings.model,
    temperature: 0.2,
    messages: buildMessages(texts, context),
  });
  let lastError;
  let attempts = 0;
  let waits = 0;
  while (attempts <= retries) {
    try {
      const data = await request(settings, '/chat/completions', { method: 'POST', body }, timeoutMs);
      return parseTranslationArray(data?.choices?.[0]?.message?.content, texts.length);
    } catch (e) {
      lastError = e;
      if (e instanceof LlmError && !e.retryable) break;
      if (e instanceof LlmError && e.retryAfterMs !== null) {
        // 請求次數限制：照伺服器指定的時間等待後再送，不計入一般重試次數
        if (waits >= rateLimitWaits || e.retryAfterMs > maxRateLimitWaitMs) break;
        waits++;
        await sleep(e.retryAfterMs);
        continue;
      }
      attempts++;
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
