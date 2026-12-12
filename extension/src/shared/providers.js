/**
 * LLM 服務預設設定（EIR-004）。
 *
 * 本專案以組員自架的 LLM 伺服器為主要翻譯服務（翻譯品質較好，也是與市面工具的差異），
 * Gemini 作為備援。自架伺服器的網址由使用者輸入，不寫進程式碼。
 *
 * 兩種服務的速度與限制差很多，所以送出與顯示的方式不同（D24）：
 *
 * 1. 自架伺服器／OpenAI 相容 API：逐字串流。組員伺服器每秒只產生約 6 個 token，一段長段落要寫 30 秒以上，
 *    所以譯文邊產生邊顯示（partial），讀者一直有新文字可讀：
 *    - 長段落單獨送出、短段落小批合併，第一個請求更小（第一段譯文更早出現）；
 *    - 錯開送出：前一個請求開始產生譯文才送下一個（同時讀提示詞會讓第一段 7 → 15 秒）；
 *    - 捲動時陸續進入畫面的零碎段落排隊合併（見 background/service-worker.js 的 pump()）。
 *    其他 OpenAI 相容的服務（開源模型 API 等）也使用這個模式：服務不支援串流時會回傳一般 JSON，
 *    程式照常整批處理；服務較快時可在設定頁調高同時請求數。
 * 2. Gemini：整批一次回傳。回應很快（25 段約 1～3 秒），但免費方案每分鐘只能送 15 個請求，
 *    所以每批放較多段落，譯文整段一起出現，不需要串流。
 *
 * 提示詞也分兩種（prompt）：Gemini 用完整版（各語言的用語對照、標點、語序要求），
 * 自架伺服器用精簡版，避免讀提示詞拖慢第一段譯文（見 shared/languages.js）。
 *
 * 同時請求數（concurrency）是各服務的預設值；使用者可在設定頁以拉桿調整為 1～10（PER-004）。
 */
/**
 * 網頁端的送出節奏（Content Script 使用）：
 * - inFlight：已送出、等待譯文的段落上限。比一批多一些，伺服器翻完一批時下一批已經在排隊。
 * - readAheadScreens：畫面附近都送完後，預先翻譯畫面下方幾個畫面高度內的段落。
 */
export const DEFAULT_FLOW = { inFlight: 24, readAheadScreens: 2 };

/** 使用者可調整的同時請求數範圍（PER-004） */
export const CONCURRENCY_RANGE = { min: 1, max: 10 };

export const PROVIDERS = {
  selfHosted: {
    id: 'selfHosted',
    label: '自架伺服器／OpenAI 相容 API（預設）',
    apiUrl: '',
    model: '',
    fixedEndpoint: false,
    requiresKey: false,
    keyHint: '伺服器或服務不需要金鑰時可留空',
    // 伺服器每秒約產生 6 個 token，一個請求的長度決定了它佔住伺服器多久：
    // 短段落（標題、清單）最多 12 段、600 字合併；300 字以上的長段落單獨送出。
    // 每個請求約 30 秒內翻完，捲到新畫面時不必等一個很長的請求做完。
    batch: { maxSegments: 12, maxChars: 600, soloChars: 300 },
    firstBatch: { maxSegments: 4, maxChars: 300 }, // 頁面的第一個請求較小：第一段譯文更早出現
    concurrency: 2, // 預設同時 2 個請求，且錯開送出（stagger）
    stagger: true,  // 前一個請求開始回傳譯文後才送下一個：第一段不變慢，換批時不必等伺服器讀提示詞
    stream: true,   // 串流回應；服務不支援串流時自動改為整批處理
    partial: true,  // 寫到一半的段落也先顯示（長段落不必等整段寫完）
    prompt: 'compact', // 精簡版提示詞：讀提示詞較慢（每秒約 60 個 token），且原本就會使用台灣用語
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
    stream: false, // 回應很快，整批一次回傳，譯文整段一起出現
    prompt: 'full', // 完整版提示詞：實測會用大陸用語、自行加入佔位符，需要詳細的要求
    flow: { inFlight: 75, readAheadScreens: 1 }, // 3 個請求 × 25 段；預先翻譯較少以節省每分鐘請求數
  },
};

/**
 * 取得目前設定對應的服務；舊設定沒有 provider 欄位時依網址判斷，尚未設定則為自架伺服器。
 * 舊版的「自訂（OpenAI 相容 API）」已併入自架伺服器，provider 為 custom 的設定視為自架伺服器。
 */
export function getProvider(settings) {
  if (PROVIDERS[settings.provider]) return PROVIDERS[settings.provider];
  if (settings.apiUrl?.includes('generativelanguage.googleapis.com')) return PROVIDERS.gemini;
  return PROVIDERS.selfHosted;
}

/** 實際使用的同時請求數：使用者有調整就用設定值（限制在 1～10），否則用服務的預設值 */
export function concurrencyFor(settings) {
  const n = settings.concurrency == null ? NaN : Number(settings.concurrency); // 沒調整過（null）時用預設值
  if (!Number.isInteger(n)) return getProvider(settings).concurrency;
  return Math.min(CONCURRENCY_RANGE.max, Math.max(CONCURRENCY_RANGE.min, n));
}

/**
 * 網頁端的送出節奏：同時請求數調高時，已送出、等待譯文的段落上限也跟著放大
 * （至少能填滿每個同時進行的請求），否則調高同時請求數也沒有效果。
 */
export function flowFor(settings) {
  const p = getProvider(settings);
  return { ...p.flow, inFlight: Math.max(p.flow.inFlight, concurrencyFor(settings) * p.batch.maxSegments) };
}
