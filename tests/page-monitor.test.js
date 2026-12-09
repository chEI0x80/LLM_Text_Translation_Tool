import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ViewportQueue, sortByDocumentOrder } from '../extension/src/content/page-monitor.js';

/** jsdom 沒有 IntersectionObserver，用可手動觸發的假物件代替 */
class FakeObserver {
  static last;
  constructor(callback, options) {
    this.callback = callback;
    this.options = options;
    this.targets = new Set();
    FakeObserver.last = this;
  }
  observe(el) { this.targets.add(el); }
  unobserve(el) { this.targets.delete(el); }
  disconnect() { this.targets.clear(); }
  /** 模擬元素進入畫面 */
  enter(...els) { this.callback(els.map((target) => ({ target, isIntersecting: true }))); }
}

describe('ViewportQueue（FNR-010）', () => {
  let paras;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    document.body.innerHTML = '<p>A</p><p>B</p><p>C</p><p>D</p>';
    paras = [...document.querySelectorAll('p')];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('監測範圍為畫面上下各延伸一個畫面高度', () => {
    new ViewportQueue(() => {});
    expect(FakeObserver.last.options.rootMargin).toBe('100% 0px 100% 0px');
  });

  it('只送出進入畫面的段落，短時間內進入的段落合併成一次並依文件順序排列', () => {
    const flushed = [];
    const q = new ViewportQueue((blocks) => flushed.push(blocks.map((b) => b.textContent)));
    q.observe(paras);
    FakeObserver.last.enter(paras[1]);
    FakeObserver.last.enter(paras[0]);
    expect(flushed).toEqual([]); // 還在等待合併
    vi.advanceTimersByTime(200);
    expect(flushed).toEqual([['A', 'B']]);
  });

  it('每個段落只送出一次', () => {
    const flushed = [];
    const q = new ViewportQueue((blocks) => flushed.push(...blocks));
    q.observe(paras);
    FakeObserver.last.enter(paras[0]);
    vi.advanceTimersByTime(200);
    expect(FakeObserver.last.targets.has(paras[0])).toBe(false);
    expect(FakeObserver.last.targets.size).toBe(3);
    expect(flushed).toEqual([paras[0]]);
  });

  it('離開畫面的通知不會觸發翻譯', () => {
    const onFlush = vi.fn();
    const q = new ViewportQueue(onFlush);
    q.observe(paras);
    FakeObserver.last.callback([{ target: paras[2], isIntersecting: false }]);
    vi.advanceTimersByTime(200);
    expect(onFlush).not.toHaveBeenCalled();
  });

  it('disconnect 後不再送出（還原原文時）', () => {
    const onFlush = vi.fn();
    const q = new ViewportQueue(onFlush);
    q.observe(paras);
    FakeObserver.last.enter(paras[0]);
    q.disconnect();
    vi.advanceTimersByTime(200);
    expect(onFlush).not.toHaveBeenCalled();
  });
});

describe('sortByDocumentOrder', () => {
  it('依元素在網頁中的先後順序排序', () => {
    document.body.innerHTML = '<p id="a"></p><div><p id="b"></p></div><p id="c"></p>';
    const [a, b, c] = ['a', 'b', 'c'].map((id) => document.getElementById(id));
    expect(sortByDocumentOrder([c, a, b])).toEqual([a, b, c]);
  });
});
