import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ViewportQueue, sortByDocumentOrder, sortByViewportPriority } from '../extension/src/content/page-monitor.js';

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

/** jsdom 不做版面配置：指定每個元素相對畫面的位置（畫面高度 1000） */
function place(el, top, height = 40) {
  el.getBoundingClientRect = () => ({ top, bottom: top + height, height });
}

describe('預先翻譯與畫面優先順序（PER-001）', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.stubGlobal('innerHeight', 1000);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('takeAhead 只取畫面下方指定距離內、尚未送出的段落，由上到下排列', () => {
    document.body.innerHTML = '<p>above</p><p>near</p><p>far</p><p>hidden</p><p>next</p>';
    const [above, near, far, hidden, next] = document.querySelectorAll('p');
    place(above, -500);
    place(near, 1500);
    place(far, 5000);
    place(hidden, 0, 0);
    place(next, 1200);
    const q = new ViewportQueue(() => {});
    q.observe([above, near, far, hidden, next]);
    expect(q.takeAhead(10, 2)).toEqual([next, near]); // 畫面下方 2 個畫面（到 3000px）以內
    expect(q.takeAhead(10, 2)).toEqual([]);           // 已取出的不再重複
    expect(FakeObserver.last.targets.has(near)).toBe(false);
  });

  it('takeAhead 不超過指定數量', () => {
    document.body.innerHTML = '<p>1</p><p>2</p><p>3</p>';
    const ps = [...document.querySelectorAll('p')];
    ps.forEach((p, i) => place(p, 1100 + i * 50));
    const q = new ViewportQueue(() => {});
    q.observe(ps);
    expect(q.takeAhead(2, 1)).toEqual([ps[0], ps[1]]);
  });

  it('已預先送出的段落之後進入畫面時不會再送一次', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<p>1</p>';
    const p = document.querySelector('p');
    place(p, 1100);
    const onFlush = vi.fn();
    const q = new ViewportQueue(onFlush);
    q.observe([p]);
    q.takeAhead(5, 1);
    FakeObserver.last.callback([{ target: p, isIntersecting: true }]);
    vi.advanceTimersByTime(200);
    expect(onFlush).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('sortByViewportPriority：畫面上的最先，其次畫面下方由近到遠，已捲過的最後', () => {
    document.body.innerHTML = '<p>passed</p><p>top</p><p>visible</p><p>below</p><p>farBelow</p>';
    const [passed, top, visible, below, farBelow] = document.querySelectorAll('p');
    place(passed, -900);
    place(top, -20);   // 部分在畫面上
    place(visible, 400);
    place(below, 1300);
    place(farBelow, 2600);
    expect(sortByViewportPriority([farBelow, passed, below, visible, top]))
      .toEqual([top, visible, below, farBelow, passed]);
  });
});
