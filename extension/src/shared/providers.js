/**
 * LLM 服務預設設定（EIR-004）。
 *
 * 本專案以組員自架的 LLM 伺服器為主要翻譯服務（翻譯品質較好，也是與市面工具的差異），
 * Gemini 作為備援。自架伺服器的網址由使用者輸入，不寫進程式碼。
 *
 * 不同服務的速度與限制差很多，批次大小依服務調整：
 * - Gemini：回應快（8 段約 1.3 秒），但免費方案每分鐘只能送 15 個請求，
 *   所以每批放較多段落，減少請求次數（191 段 → 8 個請求，約 6 秒）。
 * - 自架伺服器：同時送多個請求會互相拖慢，第一批要等很久（同時 3 個×每批 8 段，
 *   第一批 65.4 秒）。重點是讓使用者讀完一段時下一段已經翻好，所以：
 *   1. 串流回應（stream）：每段譯文一完成就顯示，不等整批。實測 8 段一批，
 *      第一段 7.7 秒，之後約每 3 秒一段，比讀一段譯文的時間短。
 *   2. 錯開送出：同時最多 2 個請求，但前一個開始回傳譯文後才送下一個。實測同時 2 個時每段
 *      3.9 → 3.2 秒，而第一段不會因同時讀提示詞而變慢（同時送出時第一段 7 → 15 秒）。
 *   3. 捲動時陸續進入畫面的零碎段落先排隊，請求進行中累積的段落合併成下一個請求
 *      （見 background/service-worker.js 的 pump()）。
 */
/**
 * 網頁端的送出節奏（Content Script 使用）：
 * - inFlight：已送出、等待譯文的段落上限。比一批多一些，伺服器翻完一批時下一批已經在排隊。
 * - readAheadScreens：畫面附近都送完後，預先翻譯畫面下方幾個畫面高度內的段落。
 */
export const DEFAULT_FLOW = { inFlight: 24, readAheadScreens: 2 };

export const PROVIDERS = {
  selfHosted: {
    id: 'selfHosted',
    label: '自架 LLM 伺服器（預設）',
    apiUrl: '',
    model: '',
    fixedEndpoint: false,
    requiresKey: false,
    keyHint: '伺服器不需要金鑰時可留空',
    // 伺服器每秒約產生 6 個 token，一個請求的長度決定了它佔住伺服器多久：
    // 短段落（標題、清單）最多 12 段、600 字合併；300 字以上的長段落單獨送出。
    // 每個請求約 30 秒內翻完，捲到新畫面時不必等一個很長的請求做完。
    batch: { maxSegments: 12, maxChars: 600, soloChars: 300 },
    firstBatch: { maxSegments: 4, maxChars: 300 }, // 頁面的第一個請求較小：第一段譯文更早出現
    concurrency: 2, // 最多同時 2 個請求，且錯開送出（stagger）
    stagger: true,  // 前一個請求開始回傳譯文後才送下一個：第一段不變慢，換批時不必等伺服器讀提示詞
    stream: true,   // 譯文邊產生邊顯示（長段落也不必等整段寫完）
    flow: { inFlight: 36, readAheadScreens: 3 }, // 讀者閱讀時伺服器繼續翻譯下方 3 個畫面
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
    concurrency: 3,
    stream: false, // 回應很快，整批回傳即可
    flow: { inFlight: 75, readAheadScreens: 1 }, // 3 個請求 × 25 段；預先翻譯較少以節省每分鐘請求數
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
    concurrency: 3,
    stream: false, // 不確定服務是否支援串流
    flow: { inFlight: 36, readAheadScreens: 2 },
  },
};

/** 取得目前設定對應的服務；舊設定沒有 provider 欄位時依網址判斷，尚未設定則為自架伺服器 */
export function getProvider(settings) {
  if (PROVIDERS[settings.provider]) return PROVIDERS[settings.provider];
  if (!settings.apiUrl) return PROVIDERS.selfHosted;
  if (settings.apiUrl.includes('generativelanguage.googleapis.com')) return PROVIDERS.gemini;
  return PROVIDERS.custom;
}
