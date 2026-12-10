/**
 * 模組間訊息介面（SRS 2.2.1 內部介面需求）。
 * 所有模組只透過這裡定義的訊息溝通（MTR-001）。
 */
export const MSG = {
  // Popup → Content Script（IIR-001、IIR-002）
  TRANSLATE_PAGE: 'ltt/translate-page',
  RESTORE_PAGE: 'ltt/restore-page',
  GET_STATUS: 'ltt/get-status',

  // Content Script ⇄ Background，透過長連線 port（IIR-003、IIR-004）
  // Content Script 會隨著捲動多次送出 TRANSLATE_SEGMENTS，每一批譯文各回一次 BATCH_RESULT
  TRANSLATE_SEGMENTS: 'ltt/translate-segments',
  BATCH_RESULT: 'ltt/batch-result',
  // Background → Content Script：某段譯文還在產生中，先顯示目前為止的文字 { id, text }
  PARTIAL_RESULT: 'ltt/partial-result',
  // Content Script → Background：捲動後依畫面位置重排等待中的段落 { ids, onScreen }（畫面上的在前）
  PRIORITIZE: 'ltt/prioritize',
  // Content Script → Background：分頁切到背景或回到前景 { hidden }，使用者正在看的分頁優先翻譯
  VISIBILITY: 'ltt/visibility',

  // 設定頁 → Background（IIR-007）
  TEST_CONNECTION: 'ltt/test-connection',
  // 設定頁 → Background：翻譯快取資訊與清除（IIR-006）
  CACHE_INFO: 'ltt/cache-info',
  CLEAR_CACHE: 'ltt/clear-cache',

  // 右鍵選單翻譯選取文字（FNR-017）
  // Background → Content Script：在選取處顯示翻譯結果
  SHOW_SELECTION: 'ltt/show-selection',
  // Content Script → Background：翻譯一段文字，回傳 { ok, text } 或 { ok: false, error }
  TRANSLATE_TEXT: 'ltt/translate-text',
};

export const PORT_NAME = 'ltt-translate';

/** Content Script 回報的頁面翻譯狀態（IIR-002） */
export const PAGE_STATE = {
  IDLE: 'idle',
  TRANSLATING: 'translating',
  TRANSLATED: 'translated',
};
