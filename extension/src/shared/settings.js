/**
 * 使用者設定的讀寫（IIR-005）。
 * API Key 只存在瀏覽器本機的 chrome.storage.local（SFR-001）。
 */
export const DEFAULT_SETTINGS = {
  provider: 'selfHosted',
  // 目前使用中服務的連線設定（Background 直接使用）
  apiUrl: '',
  apiKey: '',
  model: '',
  // 各服務分開保存的設定：{ [providerId]: { apiUrl, apiKey, model } }，切換服務時不會混用金鑰
  profiles: {},
  targetLang: 'zh-TW',
  // 翻譯偏好（與服務無關）
  style: 'general',          // FNR-016：general | formal | casual
  glossary: [],              // FNR-015：[{ source, target }]
  showOriginalOnHover: true, // FNR-013：滑鼠停在譯文上時顯示原文
  concurrency: null,         // PER-004：同時送出的請求數 1～10；null 表示使用服務的預設值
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
