/**
 * CTS 1.2.4 頁面監聽器
 *
 * FNR-010：只翻譯在畫面上、或即將捲動到的段落。
 * 用 IntersectionObserver 偵測段落進入「畫面上下各延伸一個畫面高度」的範圍，
 * 短時間內進入的段落集中成一次送出，減少請求次數。
 */
export class ViewportQueue {
  /**
   * @param {(blocks: Element[]) => void} onFlush  收到一批要翻譯的段落（依文件順序）
   */
  constructor(onFlush, { rootMargin = '100% 0px 100% 0px', delayMs = 150 } = {}) {
    this.onFlush = onFlush;
    this.delayMs = delayMs;
    this.queued = new Set();
    this.timer = null;
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        this.observer.unobserve(entry.target); // 每個段落只送一次
        this.queued.add(entry.target);
      }
      this.schedule();
    }, { rootMargin });
  }

  observe(blocks) {
    for (const block of blocks) this.observer.observe(block);
  }

  schedule() {
    if (this.timer !== null || this.queued.size === 0) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const blocks = sortByDocumentOrder([...this.queued]);
      this.queued.clear();
      this.onFlush(blocks);
    }, this.delayMs);
  }

  disconnect() {
    this.observer.disconnect();
    clearTimeout(this.timer);
    this.timer = null;
    this.queued.clear();
  }
}

/**
 * FNR-012：翻譯模式中監測頁面動態新增的內容（例如「載入更多」、無限捲動）。
 * 有新元素加入時（短時間內的變動合併成一次）呼叫 onChange，由主控重新找出新的段落。
 * 本系統自己造成的變動（覆蓋譯文、浮動提示框）不算。
 */
export class DomWatcher {
  /**
   * @param {() => void} onChange
   * @param {(node: Node) => boolean} isOwnNode  是否為本系統造成的變動
   */
  constructor(onChange, isOwnNode, { delayMs = 400 } = {}) {
    this.onChange = onChange;
    this.isOwnNode = isOwnNode;
    this.delayMs = delayMs;
    this.timer = null;
    this.observer = new MutationObserver((records) => {
      if (records.some((r) => this.isRelevant(r))) this.schedule();
    });
  }

  observe(root = document.body) {
    this.observer.observe(root, { childList: true, subtree: true });
  }

  isRelevant(record) {
    if (this.isOwnNode(record.target)) return false;
    for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE && !this.isOwnNode(node)) return true;
      if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) return true;
    }
    return false;
  }

  schedule() {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.onChange();
    }, this.delayMs);
  }

  disconnect() {
    this.observer.disconnect();
    clearTimeout(this.timer);
    this.timer = null;
  }
}

export function sortByDocumentOrder(elements) {
  return elements.sort((a, b) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}
