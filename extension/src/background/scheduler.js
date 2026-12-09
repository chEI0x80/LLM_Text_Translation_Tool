/**
 * BGS 1.3.1 翻譯排程器
 *
 * FNR-007：把段落合併成批次，每批不超過段落數與字元數上限（上限依服務而定，見 shared/providers.js）。
 * PER-004：同時進行的 LLM 請求數有上限（上限依服務而定，最多 MAX_CONCURRENCY）。
 */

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

/**
 * 從佇列前端取出一批段落（會修改 queue），規則與 makeBatches 相同。
 * 只取連續且 belongs() 為真的段落（例如翻譯條件相同），遇到不同條件的段落就停止。
 * @template {{text: string}} T
 * @param {T[]} queue
 * @param {(item: T) => boolean} [belongs]
 * @returns {T[]}
 */
export function takeBatch(queue, { maxSegments, maxChars } = DEFAULT_BATCH, belongs = () => true) {
  const batch = [];
  let chars = 0;
  while (queue.length > 0 && belongs(queue[0])) {
    const len = queue[0].text.length;
    if (batch.length > 0 && (batch.length >= maxSegments || chars + len > maxChars)) break;
    batch.push(queue.shift()); // 單段超過上限時自成一批
    chars += len;
  }
  return batch;
}

/**
 * 建立限制同時執行數的排程器。工作依送入順序（先進先出）執行，
 * 所以畫面上先出現的段落會先翻譯。
 * @returns {(task: () => Promise<any>) => Promise<any>}
 */
export function createLimiter(limit) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= limit || queue.length === 0) return;
    active++;
    const { task, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(task)
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };
  return (task) => new Promise((resolve, reject) => {
    queue.push({ task, resolve, reject });
    next();
  });
}
