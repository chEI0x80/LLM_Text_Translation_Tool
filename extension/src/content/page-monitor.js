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

export function sortByDocumentOrder(elements) {
  return elements.sort((a, b) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}
