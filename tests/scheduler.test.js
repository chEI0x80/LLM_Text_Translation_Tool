import { describe, it, expect } from 'vitest';
import { makeBatches, takeBatch, createLimiter, createStaggeredLimiter } from '../extension/src/background/scheduler.js';

const segs = (lengths) => lengths.map((len, id) => ({ id, text: 'x'.repeat(len) }));
const ids = (batches) => batches.map((b) => b.map((s) => s.id));

describe('makeBatches（FNR-007）', () => {
  it('依段落數上限分批', () => {
    expect(ids(makeBatches(segs([1, 1, 1, 1, 1]), { maxSegments: 2, maxChars: 100 })))
      .toEqual([[0, 1], [2, 3], [4]]);
  });

  it('依字元數上限分批', () => {
    expect(ids(makeBatches(segs([40, 40, 40]), { maxSegments: 10, maxChars: 100 })))
      .toEqual([[0, 1], [2]]);
  });

  it('單一段落超過字元上限時自成一批', () => {
    expect(ids(makeBatches(segs([10, 500, 10]), { maxSegments: 10, maxChars: 100 })))
      .toEqual([[0], [1], [2]]);
  });

  it('沒有段落時回傳空陣列', () => {
    expect(makeBatches([])).toEqual([]);
  });
});

describe('takeBatch（FNR-007 排隊合併）', () => {
  it('從佇列前端取出不超過上限的段落，其餘留在佇列', () => {
    const queue = segs([30, 30, 30, 30]);
    expect(takeBatch(queue, { maxSegments: 10, maxChars: 70 }).map((s) => s.id)).toEqual([0, 1]);
    expect(queue.map((s) => s.id)).toEqual([2, 3]);
  });

  it('遇到翻譯條件不同的段落就停止', () => {
    const queue = [{ text: 'a', g: 1 }, { text: 'b', g: 1 }, { text: 'c', g: 2 }, { text: 'd', g: 1 }];
    expect(takeBatch(queue, { maxSegments: 10, maxChars: 100 }, (s) => s.g === 1).map((s) => s.text))
      .toEqual(['a', 'b']);
    expect(queue.map((s) => s.text)).toEqual(['c', 'd']);
  });

  it('單一段落超過字元上限時仍取出；佇列為空時回傳空陣列', () => {
    expect(takeBatch(segs([500]), { maxSegments: 10, maxChars: 100 })).toHaveLength(1);
    expect(takeBatch([])).toEqual([]);
  });
});

describe('createLimiter（PER-004）', () => {
  it('同時執行數不超過上限，且每個工作都執行到', async () => {
    const limit = createLimiter(3);
    let running = 0;
    let peak = 0;
    const results = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((n) => limit(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return n * 10;
    })));
    expect(peak).toBe(3);
    expect(results).toEqual([10, 20, 30, 40, 50, 60, 70]);
  });

  it('依送入順序開始執行（先出現在畫面上的段落先翻譯）', async () => {
    const limit = createLimiter(1);
    const order = [];
    await Promise.all(['a', 'b', 'c'].map((x) => limit(async () => { order.push(x); })));
    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('某個工作失敗不影響其他工作', async () => {
    const limit = createLimiter(2);
    const results = await Promise.allSettled([
      limit(async () => { throw new Error('boom'); }),
      limit(async () => 'ok'),
    ]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled']);
  });
});

describe('createStaggeredLimiter（PER-004）', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('前一個工作開始收到譯文（ready）之前不開始下一個；之後最多同時 limit 個', async () => {
    const limit = createStaggeredLimiter(2);
    const started = [];
    const readies = [];
    const finishes = [];
    for (let i = 0; i < 3; i++) {
      limit((ready) => new Promise((resolve) => {
        started.push(i);
        readies[i] = ready;
        finishes[i] = resolve;
      }));
    }
    await tick();
    expect(started).toEqual([0]);
    readies[0]();
    await tick();
    expect(started).toEqual([0, 1]);
    readies[1]();
    await tick();
    expect(started).toEqual([0, 1]); // 已有 2 個在執行
    finishes[0]();
    await tick();
    expect(started).toEqual([0, 1, 2]);
  });

  it('工作沒有呼叫 ready 就結束或失敗時，也會開始下一個', async () => {
    const limit = createStaggeredLimiter(2);
    const order = [];
    await Promise.allSettled([
      limit(async () => { order.push('a'); throw new Error('x'); }),
      limit(async () => { order.push('b'); }),
    ]);
    expect(order).toEqual(['a', 'b']);
  });
});

describe('takeBatch 長段落單獨送出（PER-001）', () => {
  it('達 soloChars 的段落自成一批，前後的短段落照常合併', () => {
    const queue = segs([10, 10, 400, 10, 10]);
    const limits = { maxSegments: 10, maxChars: 600, soloChars: 300 };
    expect(takeBatch(queue, limits).map((s) => s.id)).toEqual([0, 1]);
    expect(takeBatch(queue, limits).map((s) => s.id)).toEqual([2]);
    expect(takeBatch(queue, limits).map((s) => s.id)).toEqual([3, 4]);
  });
});
