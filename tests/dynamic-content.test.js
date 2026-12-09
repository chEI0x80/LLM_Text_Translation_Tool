import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DomWatcher } from '../extension/src/content/page-monitor.js';
import { createOverlay, isOverlayNode } from '../extension/src/content/overlay.js';
import { collectBlocks } from '../extension/src/content/extractor.js';

const isOwnNode = (node) => {
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  return Boolean(el?.closest('[data-ltt-state]')) || isOverlayNode(node);
};

/** 讓 MutationObserver 的回呼執行（microtask） */
const flushMutations = () => Promise.resolve();

describe('DomWatcher（FNR-012）', () => {
  let changes;
  let watcher;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<main><p data-ltt-state="translated">已翻譯</p></main>';
    changes = 0;
    watcher = new DomWatcher(() => { changes++; }, isOwnNode, { delayMs: 400 });
    watcher.observe(document.body);
  });
  afterEach(() => {
    watcher.disconnect();
    vi.useRealTimers();
  });

  it('頁面新增內容時通知，短時間內的多次變動合併成一次', async () => {
    const main = document.querySelector('main');
    main.insertAdjacentHTML('beforeend', '<p>New comment</p>');
    await flushMutations();
    main.insertAdjacentHTML('beforeend', '<p>Another comment</p>');
    await flushMutations();
    vi.advanceTimersByTime(400);
    expect(changes).toBe(1);
  });

  it('本系統覆蓋譯文、加入浮動元件造成的變動不算', async () => {
    document.querySelector('[data-ltt-state]').replaceChildren(document.createTextNode('新的譯文'));
    createOverlay('original');
    await flushMutations();
    vi.advanceTimersByTime(400);
    expect(changes).toBe(0);
  });

  it('停止監測後不再通知', async () => {
    watcher.disconnect();
    document.body.insertAdjacentHTML('beforeend', '<p>Late</p>');
    await flushMutations();
    vi.advanceTimersByTime(400);
    expect(changes).toBe(0);
  });

  it('浮動元件的文字在 Shadow DOM 中，不會被當成翻譯段落', () => {
    const { root } = createOverlay('selection');
    root.append(Object.assign(document.createElement('p'), { textContent: 'Translated text' }));
    document.body.insertAdjacentHTML('beforeend', '<p>Real paragraph</p>');
    expect(collectBlocks(document.body).map((b) => b.textContent)).toEqual(['Real paragraph']);
  });
});
