/**
 * CTS 1.2.1 文字擷取器
 *
 * - FNR-002：擷取網頁文字，排除程式碼、表單欄位、可編輯區等。
 * - FNR-003：以區塊元素為翻譯單位，段落中的行內元素轉成編號佔位符：
 *     <a href="...">here</a>  →  <0>here</0>
 *     <code>x</code>、<br>    →  <1/>   （整個保留、不翻譯）
 */

/** 整個子樹都不翻譯、也不往下找的元素（FNR-002、SFR-002） */
const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'PRE', 'CODE', 'TEXTAREA', 'INPUT',
  'SELECT', 'OPTION', 'BUTTON', 'SVG', 'MATH', 'CANVAS', 'IFRAME', 'OBJECT',
  'VIDEO', 'AUDIO', 'HEAD', 'TITLE', 'META', 'LINK',
]);

/** 可以出現在翻譯段落中、內容一起翻譯的行內元素 */
const INLINE_TAGS = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'DFN', 'EM', 'FONT', 'I', 'INS', 'DEL',
  'LABEL', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U',
]);

/** 出現在段落中時整個保留、不翻譯的行內元素（以 <n/> 表示） */
const ATOMIC_TAGS = new Set([
  'BR', 'CODE', 'KBD', 'SAMP', 'VAR', 'IMG', 'SVG', 'MATH', 'WBR', 'INPUT', 'BUTTON',
  'SELECT', 'TEXTAREA', 'CANVAS', 'VIDEO', 'AUDIO', 'PICTURE', 'OBJECT',
]);

const tagOf = (el) => el.tagName.toUpperCase();

function isSkipped(el) {
  if (SKIP_TAGS.has(tagOf(el))) return true;
  if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') return true;
  if (el.getAttribute('translate') === 'no' || el.classList.contains('notranslate')) return true;
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
  // 真實瀏覽器才有 checkVisibility；用來排除 display:none 等看不到的元素
  if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) return true;
  return false;
}

/** 元素本身與所有子孫都是行內內容（可以整段當作一個翻譯單位） */
function isInlineContent(el) {
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.COMMENT_NODE) continue;
    if (child.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = tagOf(child);
    if (ATOMIC_TAGS.has(tag)) continue;
    if (!INLINE_TAGS.has(tag) || !isInlineContent(child)) return false;
  }
  return true;
}

/** 是否含有值得翻譯的文字（至少一個字母或文字，不只是數字、符號） */
export function hasTranslatableText(text) {
  return /\p{L}/u.test(text);
}

/**
 * 找出 root 底下所有翻譯單位（區塊元素）。
 * 已經翻譯過的元素（data-ltt-state）會被略過，方便之後重複呼叫。
 * @returns {Element[]}
 */
export function collectBlocks(root) {
  const blocks = [];
  const walk = (el) => {
    if (isSkipped(el) || el.hasAttribute('data-ltt-state')) return;
    const tag = tagOf(el);
    if (!INLINE_TAGS.has(tag) && isInlineContent(el)) {
      if (hasTranslatableText(el.textContent)) blocks.push(el);
      return;
    }
    for (const child of el.children) walk(child);
  };
  walk(root);
  return blocks;
}

/**
 * 把區塊元素轉成「含佔位符的文字」。
 * @returns {{ text: string, inlineElements: Element[] }}
 *   inlineElements[n] 是佔位符 n 對應的原始元素，渲染時用來還原。
 */
export function toSegment(block) {
  const inlineElements = [];
  const serialize = (el) => {
    let out = '';
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        out += child.nodeValue;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const n = inlineElements.push(child) - 1;
        out += ATOMIC_TAGS.has(tagOf(child)) ? `<${n}/>` : `<${n}>${serialize(child)}</${n}>`;
      }
    }
    return out;
  };
  const text = serialize(block).replace(/\s+/g, ' ').trim();
  return { text, inlineElements };
}
