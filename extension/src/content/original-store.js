/**
 * CTS 1.2.3 原文管理器
 *
 * 覆蓋譯文前保存區塊的原始子節點（原本的節點物件本身，連同事件監聽），
 * 還原時原封不動放回去（FNR-005、RLR-004）。
 */

export const STATE_ATTR = 'data-ltt-state';

export const BLOCK_STATE = {
  PENDING: 'pending',       // 已送出翻譯，等待中
  TRANSLATED: 'translated', // 已覆蓋譯文
  ERROR: 'error',           // 翻譯失敗，保留原文
};

export class OriginalStore {
  constructor() {
    /** @type {Map<Element, Node[]>} */
    this.originals = new Map();
    /** 所有被標記過狀態的區塊（含等待中、失敗的） */
    this.marked = new Set();
  }

  mark(block, state) {
    block.setAttribute(STATE_ATTR, state);
    this.marked.add(block);
  }

  /** 保存原文後覆蓋：apply 負責寫入譯文 */
  replace(block, apply) {
    if (!this.originals.has(block)) {
      this.originals.set(block, Array.from(block.childNodes));
    }
    apply(block);
    this.mark(block, BLOCK_STATE.TRANSLATED);
  }

  /** 把所有區塊還原成原文，並清除狀態標記 */
  restoreAll() {
    for (const [block, nodes] of this.originals) {
      block.replaceChildren(...nodes);
    }
    for (const block of this.marked) {
      block.removeAttribute(STATE_ATTR);
    }
    this.originals.clear();
    this.marked.clear();
  }

  /** 已翻譯區塊的原文（純文字、合併空白），供原文提示框使用（FNR-013） */
  originalText(block) {
    const nodes = this.originals.get(block);
    if (!nodes) return null;
    return nodes.map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
  }

  get translatedCount() {
    return this.originals.size;
  }
}
