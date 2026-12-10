/**
 * CTS 1.2.3 原文管理器
 *
 * 覆蓋譯文前保存區塊的原始子節點（原本的節點物件本身，連同事件監聽），
 * 還原時原封不動放回去（FNR-005、RLR-004）。
 */

export const STATE_ATTR = 'data-ltt-state';

export const BLOCK_STATE = {
  PENDING: 'pending',       // 已送出翻譯，等待中
  STREAMING: 'streaming',   // 譯文產生中，先顯示目前為止的文字
  TRANSLATED: 'translated', // 已覆蓋譯文
  ERROR: 'error',           // 翻譯失敗，保留原文
};

export class OriginalStore {
  constructor() {
    /** @type {Map<Element, Node[]>} */
    this.originals = new Map();
    /** 譯文中重複使用的行內元素（連結、按鈕）與其原本的子節點 @type {Map<Element, Node[]>} */
    this.inner = new Map();
    /** 表單元素被翻譯的屬性（按鈕標籤、提示文字）@type {Map<Element, {name: string, value: string}>} */
    this.attrs = new Map();
    /** 原文純文字，供原文提示框使用 @type {Map<Element, string>} */
    this.texts = new Map();
    /** 所有被標記過狀態的區塊（含等待中、失敗的） */
    this.marked = new Set();
  }

  mark(block, state) {
    block.setAttribute(STATE_ATTR, state);
    this.marked.add(block);
  }

  /**
   * 保存原文後覆蓋：apply 負責寫入譯文，可回傳被移動的行內元素與其原本的子節點（renderTranslation 的回傳值）
   */
  replace(block, apply) {
    this.save(block);
    const moved = apply(block);
    if (moved) {
      for (const [el, children] of moved) if (!this.inner.has(el)) this.inner.set(el, children);
    }
    this.mark(block, BLOCK_STATE.TRANSLATED);
  }

  /**
   * PER-001：譯文還在產生中時，先以純文字顯示目前為止的譯文（保存原文的方式與 replace 相同）。
   * 行內元素（連結）在整段譯文完成、replace() 時才放回。
   */
  preview(block, text) {
    this.save(block);
    block.replaceChildren(block.ownerDocument.createTextNode(text));
    this.mark(block, BLOCK_STATE.STREAMING);
  }

  /** 把單一區塊放回原文（產生中的譯文最後失敗、或要重新送出時），保留狀態標記由呼叫端決定 */
  revert(block) {
    const nodes = this.originals.get(block);
    if (!nodes) return;
    block.replaceChildren(...nodes);
    this.originals.delete(block);
    this.texts.delete(block);
  }

  save(block) {
    if (!this.originals.has(block)) {
      this.originals.set(block, Array.from(block.childNodes));
      this.texts.set(block, block.textContent.replace(/\s+/g, ' ').trim());
    }
  }

  /** 翻譯表單元素的屬性（按鈕標籤、提示文字），保存原本的值 */
  replaceAttr(el, name, value) {
    if (!this.attrs.has(el)) {
      const original = el.getAttribute(name);
      this.attrs.set(el, { name, value: original });
      this.texts.set(el, original.replace(/\s+/g, ' ').trim());
    }
    el.setAttribute(name, value);
    this.mark(el, BLOCK_STATE.TRANSLATED);
  }

  /** 把所有區塊還原成原文，並清除狀態標記 */
  restoreAll() {
    for (const [block, nodes] of this.originals) {
      block.replaceChildren(...nodes);
    }
    for (const [el, nodes] of this.inner) {
      el.replaceChildren(...nodes);
    }
    for (const [el, { name, value }] of this.attrs) {
      el.setAttribute(name, value);
    }
    for (const block of this.marked) {
      block.removeAttribute(STATE_ATTR);
    }
    this.originals.clear();
    this.inner.clear();
    this.attrs.clear();
    this.texts.clear();
    this.marked.clear();
  }

  /** 已翻譯區塊的原文（純文字、合併空白），供原文提示框使用（FNR-013） */
  originalText(block) {
    return this.texts.get(block) ?? null;
  }

  get translatedCount() {
    return this.originals.size + this.attrs.size;
  }
}
