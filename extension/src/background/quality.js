/**
 * BGS 1.3.5 譯文品質檢查
 *
 * LLM 偶爾會把整句英文原樣回傳（例如頁尾的版權聲明），畫面上就會留下沒翻譯的原文。
 * 這裡判斷譯文是否「看起來沒有翻譯」，由 Background 收集後以更明確的指示重新翻譯一次。
 */

/** 目標語言為中文、日文時，譯文應含有的文字 */
const CJK = /[぀-ヿ㐀-鿿豈-﫿]/;

/** 至少兩個英文單字：單一單字多半是品牌、產品或人名，原樣保留是合理的 */
const MULTI_WORD = /[A-Za-z]{2,}[^A-Za-z]+[A-Za-z]{2,}/;

const normalize = (s) => s.replace(/<\/?\d+\/?>/g, '').replace(/\s+/g, ' ').trim();

/**
 * @param {string} source  原文（含佔位符）
 * @param {string} translated  LLM 回傳的譯文
 * @param {string} targetLang  目標語言代碼
 */
export function looksUntranslated(source, translated, targetLang) {
  if (targetLang === 'en') return false;
  const src = normalize(source);
  if (!MULTI_WORD.test(src) || CJK.test(src)) return false;
  const out = normalize(translated);
  if (targetLang.startsWith('zh') || targetLang === 'ja') return !CJK.test(out);
  return out === src;
}

/**
 * 還在產生中的譯文是否可以先顯示：看起來像在照抄原文時先不顯示
 * （例如中文譯文還沒出現任何中文字），避免畫面先出現原文、之後才換成譯文。
 */
export function partialLooksUntranslated(source, partial, targetLang) {
  if (targetLang === 'en') return false;
  const src = normalize(source);
  if (CJK.test(src)) return false;
  const out = normalize(partial);
  if (targetLang.startsWith('zh') || targetLang === 'ja') return !CJK.test(out);
  return src.startsWith(out);
}

const PLACEHOLDER = /<(\d+)\/>|<(\d+)>|<\/(\d+)>/g;

/**
 * 移除原文中沒有的佔位符：實測 Gemini 偶爾會把普通的詞包成 <0>軟體</0>，
 * 這樣原文的連結會套到錯的字上，或因佔位符不成對而整段改用純文字、連結消失。
 */
export function dropUnknownPlaceholders(source, translated) {
  const known = new Set([...source.matchAll(PLACEHOLDER)].map((m) => m[1] ?? m[2] ?? m[3]));
  return translated.replace(PLACEHOLDER, (tag, a, b, c) => (known.has(a ?? b ?? c) ? tag : ''));
}
