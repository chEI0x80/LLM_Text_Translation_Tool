/**
 * 翻譯偏好：翻譯風格（FNR-016）與術語表（FNR-015）。
 * 設定頁編輯、Background 組合提示詞時共用。
 */

/** 翻譯風格（UIR-011）。prompt 為加入提示詞的說明，一般風格不另外指定 */
export const STYLES = [
  { id: 'general', label: '一般', prompt: '' },
  { id: 'formal', label: '正式', prompt: 'Use a formal, polite and professional register.' },
  { id: 'casual', label: '口語', prompt: 'Use a casual, conversational register, as if talking to a friend.' },
];

export function getStyle(id) {
  return STYLES.find((s) => s.id === id) ?? STYLES[0];
}

/** 術語表上限，避免提示詞過長 */
export const MAX_GLOSSARY_ENTRIES = 200;

/**
 * 整理術語表：去除前後空白、略過不完整的列、同一原文只保留最後一筆。
 * @param {{source: string, target: string}[]} entries
 */
export function normalizeGlossary(entries) {
  const map = new Map();
  for (const e of entries ?? []) {
    const source = (e?.source ?? '').trim();
    const target = (e?.target ?? '').trim();
    if (!source || !target) continue;
    map.delete(source.toLowerCase()); // 讓後面的同名詞條排到最後
    map.set(source.toLowerCase(), { source, target });
  }
  return [...map.values()].slice(0, MAX_GLOSSARY_ENTRIES);
}

/**
 * 只挑出出現在這批文字中的詞條（不分大小寫），提示詞只附上用得到的部分。
 * @param {{source: string, target: string}[]} glossary
 * @param {string[]} texts
 */
export function relevantTerms(glossary, texts) {
  if (!glossary?.length) return [];
  const haystack = texts.join('\n').toLowerCase();
  return glossary.filter((e) => haystack.includes(e.source.toLowerCase()));
}
