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
    /** 監測中、尚未送出的段落（預先翻譯時從這裡挑） */
    this.watching = new Set();
    this.timer = null;
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || !this.watching.has(entry.target)) continue;
        this.release(entry.target); // 每個段落只送一次
        this.queued.add(entry.target);
      }
      this.schedule();
    }, { rootMargin });
  }

  observe(blocks) {
    for (const block of blocks) {
      this.watching.add(block);
      this.observer.observe(block);
    }
  }

  release(block) {
    this.watching.delete(block);
    this.observer.unobserve(block);
  }

  /**
   * 預先翻譯（PER-001）：取出畫面下方 screens 個畫面高度內、尚未送出的段落，依由上到下的順序，最多 limit 段。
   * 讀者閱讀時伺服器可以繼續翻譯接下來的內容；只往下取一定距離，不會把長頁面全部翻完。
   */
  takeAhead(limit, screens) {
    if (limit <= 0) return [];
    const bottom = window.innerHeight * (1 + screens);
    const picked = [];
    for (const block of this.watching) {
      const rect = block.getBoundingClientRect();
      // 隱藏的元素高度為 0，不翻譯；已在畫面上方的段落不屬於「接下來」的內容
      if (rect.height === 0 || rect.bottom <= 0 || rect.top >= bottom) continue;
      picked.push({ block, top: rect.top });
    }
    picked.sort((a, b) => a.top - b.top);
    const blocks = picked.slice(0, limit).map((p) => p.block);
    for (const block of blocks) this.release(block);
    return blocks;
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
    this.watching.clear();
  }
}

/**
 * 依與畫面的距離排序：畫面上的段落最優先（由上到下），其次是畫面下方較近的，最後是已捲過去的。
 * 使用者快速捲動時，目前看得到的段落不必排在捲過去的段落後面。
 */
export function sortByViewportPriority(blocks) {
  const ABOVE = 1e9; // 畫面上方的段落一律排在最後
  const rank = (block) => {
    const { top, bottom } = block.getBoundingClientRect();
    if (bottom > 0) return top;  // 畫面上或畫面下方：越上面越先
    return ABOVE - bottom;       // 已捲過：離畫面越近越先
  };
  return blocks
    .map((block) => ({ block, r: rank(block) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.block);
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
