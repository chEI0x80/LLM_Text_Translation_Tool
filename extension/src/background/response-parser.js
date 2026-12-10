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
 * 有 onPartial 時，正在產生中的字串每收到新內容也會回報目前為止的文字，
 * 長段落不必等整段寫完，讀者就能看到譯文逐步出現。
 * 開頭的 <think>…</think> 與 ```json 程式碼框會被略過；整批完成後仍以 parseTranslationArray 驗證。
 */
export class ArrayStreamParser {
  /**
   * @param {(index: number, text: string) => void} onItem
   * @param {(index: number, partial: string) => void} [onPartial]
   */
  constructor(onItem, onPartial = null) {
    this.onItem = onItem;
    this.onPartial = onPartial;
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
    if (this.onPartial && this.strStart >= 0 && !this.done) this.reportPartial();
  }

  /** 回報正在產生中的字串；結尾若是還沒收完的跳脫字元（例如 \u4e），先略去那幾個字元 */
  reportPartial() {
    const raw = this.buf.slice(this.strStart + 1, this.pos);
    for (let cut = 0; cut <= 6 && cut <= raw.length; cut++) {
      try {
        const text = JSON.parse(`"${raw.slice(0, raw.length - cut)}"`);
        if (text) this.onPartial(this.index, text);
        return;
      } catch {
        // 再少取一個字元試試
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
