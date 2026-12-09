/**
 * CTS 1.2.1 文字擷取器
 *
 * - FNR-002：擷取網頁文字，排除程式碼、表單欄位、可編輯區等。
 * - FNR-003：以區塊元素為翻譯單位，段落中的行內元素轉成編號佔位符：
 *     <a href="...">here</a>  →  <0>here</0>
 *     <code>x</code>、<br>    →  <1/>   （整個保留、不翻譯）
 */

/**
 * 整個子樹都不翻譯、也不往下找的元素（FNR-002、SFR-002）。
 * 按鈕與下拉選單的文字要翻譯（看不懂才需要翻譯）；表單欄位只翻譯按鈕標籤與提示文字（attributeName），
 * 使用者輸入的內容一律不讀取。
 */
const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'PRE', 'CODE', 'TEXTAREA', 'INPUT',
  'SVG', 'MATH', 'CANVAS', 'IFRAME', 'OBJECT', 'VIDEO', 'AUDIO', 'HEAD', 'TITLE', 'META', 'LINK',
]);

/** 可以出現在翻譯段落中、內容一起翻譯的行內元素 */
const INLINE_TAGS = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'BUTTON', 'CITE', 'DFN', 'EM', 'FONT', 'I', 'INS', 'DEL',
  'LABEL', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U',
]);

/** 出現在段落中時整個保留、不翻譯的行內元素（以 <n/> 表示） */
const ATOMIC_TAGS = new Set([
  'BR', 'CODE', 'KBD', 'SAMP', 'VAR', 'IMG', 'SVG', 'MATH', 'WBR', 'INPUT',
  'SELECT', 'TEXTAREA', 'CANVAS', 'VIDEO', 'AUDIO', 'PICTURE', 'OBJECT',
]);

/** 散落在區塊之間的文字，包進這個標記的 <span> 後才能當作翻譯單位；還原時拆掉（unwrapAll） */
export const WRAP_ATTR = 'data-ltt-wrap';

const tagOf = (el) => el.tagName.toUpperCase();

/**
 * 表單元素中要翻譯的屬性：按鈕標籤（type=button/submit/reset 的 value）與輸入框的提示文字（placeholder）。
 * 文字欄位的 value 是使用者輸入的內容，不讀取（SFR-002）。
 * @returns {'value' | 'placeholder' | null}
 */
export function attributeName(el) {
  const tag = tagOf(el);
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (['button', 'submit', 'reset'].includes(type)) return el.hasAttribute('value') ? 'value' : null;
    if (type === 'password' || type === 'hidden') return null;
  } else if (tag !== 'TEXTAREA') {
    return null;
  }
  return el.hasAttribute('placeholder') ? 'placeholder' : null;
}

function isHidden(el) {
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
  // 真實瀏覽器才有 checkVisibility；用來排除 display:none 等看不到的元素
  if (typeof el.checkVisibility !== 'function' || el.checkVisibility()) return false;
  // display:contents 的元素本身沒有外框，checkVisibility 一律回傳 false，但子元素看得到（例如 BBC 的新聞區塊）
  return el.ownerDocument.defaultView.getComputedStyle(el).display !== 'contents';
}

function isSkipped(el) {
  if (SKIP_TAGS.has(tagOf(el))) return true;
  if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') return true;
  if (el.getAttribute('translate') === 'no' || el.classList.contains('notranslate')) return true;
  return isHidden(el);
}

/** 是否為不需要往下找、本身也不翻譯的元素（尚未翻譯的區塊除外） */
function isDone(el) {
  return el.hasAttribute('data-ltt-state');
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

/** 會被翻譯的文字：不含整個保留的元素（程式碼、表單欄位等）的內容 */
function ownText(el) {
  let out = '';
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) out += child.nodeValue;
    else if (child.nodeType === Node.ELEMENT_NODE && !ATOMIC_TAGS.has(tagOf(child))) out += ownText(child);
  }
  return out;
}

/**
 * 找出 root 底下所有翻譯單位（區塊元素）。
 * 已經翻譯過的元素（data-ltt-state）會被略過，方便之後重複呼叫。
 * @returns {Element[]}
 */
export function collectBlocks(root) {
  const blocks = [];
  /** 表單元素的按鈕標籤與提示文字（以元素本身作為翻譯單位） */
  const addAttributeUnit = (el) => {
    const attr = attributeName(el);
    if (attr && !isDone(el) && !isHidden(el) && hasTranslatableText(el.getAttribute(attr))) blocks.push(el);
  };
  /** 下拉選單的每個選項各自翻譯 */
  const addOptions = (select) => {
    if (isSkipped(select)) return;
    for (const option of select.querySelectorAll('option')) {
      if (!isDone(option) && hasTranslatableText(option.textContent)) blocks.push(option);
    }
  };
  /** 區塊內的表單元素：按鈕標籤、提示文字、下拉選單選項 */
  const addFormUnitsIn = (el) => {
    for (const field of el.querySelectorAll('input, textarea, select')) {
      if (tagOf(field) === 'SELECT') addOptions(field);
      else addAttributeUnit(field);
    }
  };
  /** 整個保留的元素：表單元素另外處理 */
  const addAtomic = (el) => {
    if (tagOf(el) === 'SELECT') addOptions(el);
    else addAttributeUnit(el);
  };

  /**
   * 容器中同時有區塊與散落的文字、行內元素時（例如 <div>說明 <a>連結</a><div>…</div></div>），
   * 把連續的文字與行內元素視為一段：只有元素時各自翻譯，有散落文字時包成一個 <span> 再翻譯。
   */
  const flushRun = (run) => {
    if (run.length === 0) return;
    const looseText = run.some((n) => n.nodeType === Node.TEXT_NODE && hasTranslatableText(n.nodeValue));
    if (!looseText) {
      for (const n of run) {
        if (n.nodeType !== Node.ELEMENT_NODE) continue;
        if (ATOMIC_TAGS.has(tagOf(n))) addAtomic(n);
        else if (!isSkipped(n) && !isDone(n) && hasTranslatableText(ownText(n))) {
          blocks.push(n);
          addFormUnitsIn(n);
        }
      }
      return;
    }
    const wrapper = run[0].ownerDocument.createElement('span');
    wrapper.setAttribute(WRAP_ATTR, '');
    run[0].before(wrapper);
    wrapper.append(...run);
    blocks.push(wrapper);
    addFormUnitsIn(wrapper);
  };

  const walk = (el) => {
    if (attributeName(el)) {
      addAttributeUnit(el);
      return;
    }
    if (isSkipped(el) || isDone(el)) return;
    if (tagOf(el) === 'SELECT') {
      addOptions(el);
      return;
    }
    if (!INLINE_TAGS.has(tagOf(el)) && isInlineContent(el)) {
      if (hasTranslatableText(ownText(el))) blocks.push(el);
      addFormUnitsIn(el);
      return;
    }
    let run = [];
    for (const child of [...el.childNodes]) {
      const inRun = child.nodeType === Node.TEXT_NODE
        || (child.nodeType === Node.ELEMENT_NODE && !isDone(child) && (
          ATOMIC_TAGS.has(tagOf(child)) || (INLINE_TAGS.has(tagOf(child)) && isInlineContent(child))));
      if (inRun) {
        run.push(child);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        flushRun(run);
        run = [];
        walk(child);
      }
    }
    flushRun(run);
  };
  walk(root);
  return blocks;
}

/** 還原時拆掉 collectBlocks 包上的 <span>，網頁結構回到原本的樣子 */
export function unwrapAll(root) {
  for (const wrapper of root.querySelectorAll(`[${WRAP_ATTR}]`)) {
    wrapper.replaceWith(...wrapper.childNodes);
  }
}

/**
 * 把區塊元素轉成「含佔位符的文字」。
 * @returns {{ text: string, inlineElements: Element[], attr?: string }}
 *   inlineElements[n] 是佔位符 n 對應的原始元素，渲染時用來還原；
 *   表單元素則回傳要翻譯的屬性名稱 attr。
 */
export function toSegment(block) {
  const attr = attributeName(block);
  if (attr) return { text: block.getAttribute(attr).replace(/\s+/g, ' ').trim(), inlineElements: [], attr };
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
