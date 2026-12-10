/**
 * 翻譯偏好：翻譯風格（FNR-016）與術語表（FNR-015）。
 * 設定頁編輯、Background 組合提示詞時共用。
 */

/**
 * 翻譯風格（UIR-011）。prompt 為加入提示詞的說明：default 適用所有語言，
 * 另依目標語言補充該語言表現這種語氣的方式（例如日文的です・ます調、英文是否使用縮寫）。
 */
export const STYLES = [
  {
    id: 'general',
    label: '一般',
    prompt: {
      default: 'Use a neutral, clear register that matches the tone of the original.',
      zh: '使用清楚自然的書面語，像優質新聞或科技網站的寫法，避免翻譯腔（不要濫用「被」「的」「進行」）。',
      ja: 'Use です・ます調 for sentences; keep headings and UI labels as short noun phrases.',
    },
  },
  {
    id: 'formal',
    label: '正式',
    prompt: {
      default: 'Use a formal, polite and professional register.',
      zh: '使用正式、客氣的書面語，稱呼讀者用「您」，不使用口語與網路用語。',
      ja: 'Use polite です・ます調 with appropriate keigo (尊敬語・謙譲語).',
      en: 'Use a formal register: no contractions, no slang, precise vocabulary.',
    },
  },
  {
    id: 'casual',
    label: '口語',
    prompt: {
      default: 'Use a casual, conversational register, as if talking to a friend.',
      zh: '使用輕鬆自然的口語，像跟朋友聊天，稱呼讀者用「你」；但不要加入原文沒有的語氣詞、表情符號或流行語。',
      ja: 'Use casual plain form (普通体), friendly but not slangy.',
      en: 'Use contractions and everyday words, as in a friendly blog post.',
    },
  },
];

export function getStyle(id) {
  return STYLES.find((s) => s.id === id) ?? STYLES[0];
}

/** 某個風格在目標語言下的說明：有該語言（或語系，例如 zh）的補充時附在通用說明後面 */
export function stylePrompt(id, targetLang = '') {
  const { prompt } = getStyle(id);
  const extra = prompt[targetLang] ?? prompt[targetLang.split('-')[0]];
  return extra ? `${prompt.default} ${extra}` : prompt.default;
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
