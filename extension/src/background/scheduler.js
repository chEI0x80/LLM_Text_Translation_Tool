/**
 * BGS 1.3.1 翻譯排程器
 *
 * FNR-007：把段落合併成批次，每批不超過段落數與字元數上限（上限依服務而定，見 shared/providers.js）。
 * PER-004：同時進行的 LLM 請求數有上限（預設依服務而定，使用者可調整為 1～MAX_CONCURRENCY）。
 */

export const DEFAULT_BATCH = { maxSegments: 8, maxChars: 1200 };
export const MAX_CONCURRENCY = 10;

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
 * 從佇列前端取出一批段落（會修改 queue），規則與 makeBatches 相同，另外：
 * 長度達 soloChars 的長段落一律自成一批（PER-001）。長段落的譯文要產生很久，單獨送出時
 * 不會讓同批的短段落（標題、清單）跟著等；LLM 把長段落拆成兩段而造成段落數不符時也只影響這一段。
 * 只取連續且 belongs() 為真的段落（例如翻譯條件相同），遇到不同條件的段落就停止。
 * @template {{text: string}} T
 * @param {T[]} queue
 * @param {{maxSegments: number, maxChars: number, soloChars?: number}} [limits]
 * @param {(item: T) => boolean} [belongs]
 * @returns {T[]}
 */
export function takeBatch(queue, { maxSegments, maxChars, soloChars = Infinity } = DEFAULT_BATCH, belongs = () => true) {
  const batch = [];
  let chars = 0;
  while (queue.length > 0 && belongs(queue[0])) {
    const len = queue[0].text.length;
    const solo = len >= soloChars;
    if (batch.length > 0 && (solo || batch.length >= maxSegments || chars + len > maxChars)) break;
    batch.push(queue.shift()); // 單段超過上限時自成一批
    chars += len;
    if (solo) break;
  }
  return batch;
}

/**
 * 錯開送出的排程器（自架伺服器用）：同時最多 limit 個工作，但前一個工作呼叫 ready()
 * （開始收到譯文）之前，不會開始下一個。
 * 伺服器同時處理兩個請求時整體較快（實測每段 3.9 → 3.2 秒），但同時讀提示詞會讓第一段變慢；
 * 錯開後第一段仍能盡快出現，下一批讀提示詞的時間則與前一批產生譯文的時間重疊。
 * 工作結束（成功或失敗）時也視為 ready。
 * @returns {(task: (ready: () => void) => Promise<any>) => Promise<any>}
 */
export function createStaggeredLimiter(limit) {
  let active = 0;
  let starting = 0; // 已開始、但還沒收到譯文的工作數
  const queue = [];
  const next = () => {
    if (active >= limit || starting > 0 || queue.length === 0) return;
    active++;
    starting++;
    const { task, resolve, reject } = queue.shift();
    let warmed = false;
    const ready = () => {
      if (warmed) return;
      warmed = true;
      starting--;
      next();
    };
    Promise.resolve()
      .then(() => task(ready))
      .then(resolve, reject)
      .finally(() => {
        active--;
        ready();
        next();
      });
  };
  return (task) => new Promise((resolve, reject) => {
    queue.push({ task, resolve, reject });
    next();
  });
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
