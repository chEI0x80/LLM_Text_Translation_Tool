/**
 * CTS 1.2.2 譯文渲染器
 *
 * FNR-004：把含佔位符的譯文轉回 DOM 並覆蓋原文，
 * 佔位符還原成原本的行內元素（複製其屬性，所以連結仍可點擊）。
 */

const TOKEN = /<(\d+)\/>|<(\d+)>|<\/(\d+)>/g;

/**
 * 把譯文解析成 DocumentFragment。
 * 佔位符不成對或編號不存在時回傳 null，由呼叫端改用純文字。
 * @param {string} translated
 * @param {Element[]} inlineElements  toSegment() 產生的對照表
 * @param {Document} doc
 */
export function buildFragment(translated, inlineElements, doc = document) {
  const root = doc.createDocumentFragment();
  const stack = [{ n: null, node: root }];
  let last = 0;
  const appendText = (s) => {
    if (s) stack[stack.length - 1].node.appendChild(doc.createTextNode(s));
  };

  for (const m of translated.matchAll(TOKEN)) {
    appendText(translated.slice(last, m.index));
    last = m.index + m[0].length;
    const [selfClose, open, close] = [m[1], m[2], m[3]].map((v) => (v === undefined ? null : Number(v)));
    const top = stack[stack.length - 1].node;

    if (selfClose !== null) {
      const src = inlineElements[selfClose];
      if (!src) return null;
      top.appendChild(src.cloneNode(true)); // 不翻譯的元素整個複製
    } else if (open !== null) {
      const src = inlineElements[open];
      if (!src) return null;
      const el = src.cloneNode(false); // 只複製標籤與屬性，內容放譯文
      top.appendChild(el);
      stack.push({ n: open, node: el });
    } else {
      if (stack.length === 1 || stack[stack.length - 1].n !== close) return null;
      stack.pop();
    }
  }
  appendText(translated.slice(last));
  return stack.length === 1 ? root : null;
}

/** 移除所有佔位符，只留文字（佔位符解析失敗時的備案） */
export function stripPlaceholders(text) {
  return text.replace(TOKEN, '');
}

/** 用譯文覆蓋區塊內容 */
export function renderTranslation(block, translated, inlineElements) {
  const doc = block.ownerDocument;
  const fragment = buildFragment(translated, inlineElements, doc)
    ?? doc.createTextNode(stripPlaceholders(translated));
  block.replaceChildren(fragment);
}
