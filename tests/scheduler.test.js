import { describe, it, expect } from 'vitest';
import { makeBatches, runWithConcurrency } from '../extension/src/background/scheduler.js';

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

describe('runWithConcurrency（PER-004）', () => {
  it('同時執行數不超過上限，且每個項目都處理到', async () => {
    let running = 0;
    let peak = 0;
    const done = [];
    await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      done.push(item);
      running--;
    });
    expect(peak).toBe(3);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
