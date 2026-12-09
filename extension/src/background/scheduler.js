/**
 * BGS 1.3.1 翻譯排程器
 *
 * FNR-007：把段落合併成批次，每批不超過段落數與字元數上限。
 * PER-004：同時進行的 LLM 請求數有上限。
 */

// 實測本地 LLM：10 段約 38 秒；3 批同時送出比單一大批次快，所以採小批次並行
export const DEFAULT_BATCH = { maxSegments: 8, maxChars: 1200 };
export const MAX_CONCURRENCY = 3;

/**
 * @param {{id: number, text: string}[]} segments
 * @returns {{id: number, text: string}[][]}
 */
export function makeBatches(segments, { maxSegments, maxChars } = DEFAULT_BATCH) {
  const batches = [];
  let current = [];
  let chars = 0;
  for (const seg of segments) {
    const len = seg.text.length;
    if (current.length > 0 && (current.length >= maxSegments || chars + len > maxChars)) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(seg); // 單段超過上限時自成一批
    chars += len;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/** 以最多 limit 個同時執行的方式，依序處理 items */
export async function runWithConcurrency(items, limit, worker) {
  let next = 0;
  const runner = async () => {
    while (next < items.length) {
      const index = next++;
      await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner));
}
