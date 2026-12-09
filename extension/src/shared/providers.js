/**
 * LLM 服務預設設定（EIR-004）。
 *
 * 本專案以組員自架的 LLM 伺服器為主要翻譯服務（翻譯品質較好，也是與市面工具的差異），
 * Gemini 作為備援。自架伺服器的網址由使用者輸入，不寫進程式碼。
 *
 * 不同服務的速度與限制差很多，批次大小依服務調整：
 * - Gemini：回應快（8 段約 1.3 秒），但免費方案每分鐘只能送 15 個請求，
 *   所以每批放較多段落，減少請求次數（191 段 → 8 個請求，約 6 秒）。
 * - 自架伺服器：回應慢（10 段約 38 秒），但可同時處理多個請求，所以用小批次並行。
 */
export const PROVIDERS = {
  selfHosted: {
    id: 'selfHosted',
    label: '自架 LLM 伺服器（預設）',
    apiUrl: '',
    model: '',
    fixedEndpoint: false,
    requiresKey: false,
    keyHint: '伺服器不需要金鑰時可留空',
    batch: { maxSegments: 8, maxChars: 1200 },
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini（備援）',
    apiUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-3.5-flash-lite',
    fixedEndpoint: true, // 網址與模型固定，設定頁收進「進階設定」
    requiresKey: true,
    keyHint: '在 Google AI Studio（aistudio.google.com）申請的 API Key',
    batch: { maxSegments: 25, maxChars: 4000 },
  },
  custom: {
    id: 'custom',
    label: '自訂（OpenAI 相容 API）',
    apiUrl: '',
    model: '',
    fixedEndpoint: false,
    requiresKey: false,
    keyHint: '服務提供的 API Key（不需要時可留空）',
    batch: { maxSegments: 12, maxChars: 2000 },
  },
};

/** 取得目前設定對應的服務；舊設定沒有 provider 欄位時依網址判斷，尚未設定則為自架伺服器 */
export function getProvider(settings) {
  if (PROVIDERS[settings.provider]) return PROVIDERS[settings.provider];
  if (!settings.apiUrl) return PROVIDERS.selfHosted;
  if (settings.apiUrl.includes('generativelanguage.googleapis.com')) return PROVIDERS.gemini;
  return PROVIDERS.custom;
}
