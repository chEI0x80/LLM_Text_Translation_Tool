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
export function buildFragment(translated, inlineElements, doc = document, moved = new Map()) {
  const root = doc.createDocumentFragment();
  const stack = [{ n: null, node: root }];
  let last = 0;
  const appendText = (s) => {
    if (s) stack[stack.length - 1].node.appendChild(doc.createTextNode(s));
  };
  /**
   * 優先使用原本的元素（連結、按鈕的事件監聽與狀態都保留，翻譯期間仍可使用）；
   * 同一個佔位符出現第二次時才複製。原本的子節點記錄在 moved，供還原使用。
   */
  const take = (src, deep) => {
    if (moved.has(src)) return src.cloneNode(deep);
    moved.set(src, Array.from(src.childNodes));
    if (!deep) src.replaceChildren();
    return src;
  };
  const fail = () => {
    for (const [el, children] of moved) el.replaceChildren(...children);
    moved.clear();
    return null;
  };

  for (const m of translated.matchAll(TOKEN)) {
    appendText(translated.slice(last, m.index));
    last = m.index + m[0].length;
    const [selfClose, open, close] = [m[1], m[2], m[3]].map((v) => (v === undefined ? null : Number(v)));
    const top = stack[stack.length - 1].node;

    if (selfClose !== null) {
      const src = inlineElements[selfClose];
      if (!src) return fail();
      top.appendChild(take(src, true)); // 不翻譯的元素整個保留
    } else if (open !== null) {
      const src = inlineElements[open];
      if (!src) return fail();
      const el = take(src, false); // 保留標籤與屬性，內容放譯文
      top.appendChild(el);
      stack.push({ n: open, node: el });
    } else {
      if (stack.length === 1 || stack[stack.length - 1].n !== close) return fail();
      stack.pop();
    }
  }
  appendText(translated.slice(last));
  return stack.length === 1 ? root : fail();
}

/** 移除所有佔位符，只留文字（佔位符解析失敗時的備案） */
export function stripPlaceholders(text) {
  return text.replace(TOKEN, '');
}

/** 產生中的譯文轉成純文字：移除佔位符，以及結尾還沒寫完的佔位符（例如「<1」） */
export function partialText(text) {
  return stripPlaceholders(text).replace(/<\/?\d*$/, '');
}

/**
 * 用譯文覆蓋區塊內容。
 * @returns {Map<Element, Node[]>} 被重複使用的行內元素與其原本的子節點（還原時放回）
 */
export function renderTranslation(block, translated, inlineElements) {
  const doc = block.ownerDocument;
  const moved = new Map();
  const fragment = buildFragment(translated, inlineElements, doc, moved)
    ?? doc.createTextNode(stripPlaceholders(translated));
  block.replaceChildren(fragment);
  return moved;
}
