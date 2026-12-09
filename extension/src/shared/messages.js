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
  TRANSLATE_SEGMENTS: 'ltt/translate-segments',
  BATCH_RESULT: 'ltt/batch-result',
  TRANSLATION_DONE: 'ltt/translation-done',

  // 設定頁 → Background（IIR-007）
  TEST_CONNECTION: 'ltt/test-connection',
};

export const PORT_NAME = 'ltt-translate';

/** Content Script 回報的頁面翻譯狀態（IIR-002） */
export const PAGE_STATE = {
  IDLE: 'idle',
  TRANSLATING: 'translating',
  TRANSLATED: 'translated',
};
