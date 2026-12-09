/**
 * BGS 1.3.3 回應解析器
 *
 * FNR-008：LLM 應回傳 JSON 字串陣列，但實際上常多包一層 ```json 程式碼框，
 * 或在前面加上思考內容 <think>…</think>。這裡清掉這些多餘內容後再驗證。
 */

export class ParseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ParseError';
  }
}

/**
 * @param {string} content  LLM 回覆的文字
 * @param {number} expectedLength  送出的段落數
 * @returns {string[]}
 */
export function parseTranslationArray(content, expectedLength) {
  let s = String(content ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```[a-zA-Z]*\s*/, '')
    .replace(/\s*```$/, '');

  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start < 0 || end < start) throw new ParseError('LLM 回應中找不到 JSON 陣列');

  let arr;
  try {
    arr = JSON.parse(s.slice(start, end + 1));
  } catch {
    throw new ParseError('LLM 回應的 JSON 格式錯誤');
  }
  if (!Array.isArray(arr) || !arr.every((x) => typeof x === 'string')) {
    throw new ParseError('LLM 回應不是字串陣列');
  }
  if (arr.length !== expectedLength) {
    throw new ParseError(`LLM 回傳段落數不符：預期 ${expectedLength}，收到 ${arr.length}`);
  }
  return arr;
}
