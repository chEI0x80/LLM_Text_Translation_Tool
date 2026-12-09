/**
 * 使用者設定的讀寫（IIR-005）。
 * API Key 只存在瀏覽器本機的 chrome.storage.local（SFR-001）。
 */
export const DEFAULT_SETTINGS = {
  provider: 'selfHosted',
  apiUrl: '',
  apiKey: '',
  model: '',
  targetLang: 'zh-TW',
};

export async function loadSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(partial) {
  await chrome.storage.local.set(partial);
}

/** 去掉結尾斜線，例如 http://host:1234/v1/ → http://host:1234/v1 */
export function normalizeApiUrl(url) {
  return url.trim().replace(/\/+$/, '');
}

export function isConfigured(settings) {
  return Boolean(settings.apiUrl && settings.model);
}

/** 由 API URL 產生 host 權限的比對樣式（DIC-005），例如 http://example.com/* */
export function originPattern(apiUrl) {
  const u = new URL(apiUrl);
  return `${u.protocol}//${u.hostname}/*`;
}
