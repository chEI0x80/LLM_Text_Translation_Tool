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

/**
 * 逐步解析串流中的 JSON 字串陣列：每收到一段完整的字串就呼叫 onItem(index, text)，
 * 讓譯文不必等整批完成就能顯示（PER-001）。
 * 開頭的 <think>…</think> 與 ```json 程式碼框會被略過；整批完成後仍以 parseTranslationArray 驗證。
 */
export class ArrayStreamParser {
  constructor(onItem) {
    this.onItem = onItem;
    this.buf = '';
    this.pos = -1; // 尚未找到陣列開頭
    this.index = 0;
    this.strStart = -1; // 目前字串的起點；-1 表示不在字串中
    this.escape = false;
    this.done = false;
  }

  push(chunk) {
    this.buf += chunk;
    if (this.pos < 0 && !this.findStart()) return;
    for (; this.pos < this.buf.length && !this.done; this.pos++) {
      const c = this.buf[this.pos];
      if (this.strStart >= 0) {
        if (this.escape) this.escape = false;
        else if (c === '\\') this.escape = true;
        else if (c === '"') this.endString();
      } else if (c === '"') {
        this.strStart = this.pos;
      } else if (c === ']') {
        this.done = true;
      }
    }
  }

  /** 找到陣列的 [；思考內容還沒結束時先不解析 */
  findStart() {
    const head = this.buf.trimStart();
    const lower = head.slice(0, 7).toLowerCase();
    if (lower.length < 7 && '<think>'.startsWith(lower) && lower.length > 0) return false;
    let from = 0;
    if (lower === '<think>') {
      const end = this.buf.toLowerCase().indexOf('</think>');
      if (end < 0) return false;
      from = end + '</think>'.length;
    }
    const start = this.buf.indexOf('[', from);
    if (start < 0) return false;
    this.pos = start + 1;
    return true;
  }

  endString() {
    let text = null;
    try {
      text = JSON.parse(this.buf.slice(this.strStart, this.pos + 1));
    } catch {
      // 格式錯誤的字串不顯示，整批完成後由 parseTranslationArray 判斷
    }
    if (typeof text === 'string') this.onItem(this.index, text);
    this.index++;
    this.strStart = -1;
  }
}
