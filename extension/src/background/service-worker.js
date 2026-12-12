/**
 * BGS 1.3 Background Service Worker
 *
 * - 接收 Content Script 的段落（IIR-003），先查翻譯快取（FNR-011），
 *   其餘段落分批翻譯後逐批回傳（IIR-004）。
 *   Content Script 會隨捲動多次送出段落，所有請求共用同一個同時執行上限。
 * - 右鍵選單翻譯選取的文字（FNR-017）。
 * - 處理設定頁的連線測試（IIR-007）與快取管理（IIR-006）。
 * 所有對外網路請求都只從這裡發出（DIC-004）。
 */
import { MSG, PORT_NAME } from '../shared/messages.js';
import { loadSettings, isConfigured } from '../shared/settings.js';
import { getProvider, concurrencyFor } from '../shared/providers.js';
import { injectContentScript } from '../shared/inject.js';
import { takeBatch, createLimiter, createStaggeredLimiter } from './scheduler.js';
import { translateTexts, listModels, CancelledError } from './llm-client.js';
import { TranslationCache, cacheKey } from './cache.js';
import { looksUntranslated, partialLooksUntranslated } from './quality.js';
import { ParseError } from './response-parser.js';

/**
 * PER-004：同時請求數預設依服務而定（見 shared/providers.js），使用者可在設定頁調整為 1～10。
 * 同一個上限值共用一個排程器，所以多個分頁同時翻譯時也不會超過上限。
 */
const limiters = new Map();
function limiterFor(settings) {
  const concurrency = concurrencyFor(settings); // 使用者在設定頁調整的值，或服務的預設值
  const { stagger = false } = getProvider(settings);
  const key = `${concurrency}:${stagger}`;
  if (!limiters.has(key)) {
    limiters.set(key, stagger ? createStaggeredLimiter(concurrency) : createLimiter(concurrency));
  }
  return limiters.get(key);
}
const cache = new TranslationCache(chrome.storage.local);
const NOT_CONFIGURED = '尚未設定 LLM 服務，請到設定頁設定';

/** 產生中的譯文送給頁面的最短間隔 */
const PARTIAL_INTERVAL_MS = 300;

/** 選取文字翻譯的長度上限 */
const MAX_SELECTION_CHARS = 4000;

// ---------------- 整頁翻譯 ----------------
/** 所有翻譯中的分頁（連線） */
const sessions = new Set();

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;
  // 每個分頁一個連線，連線上有自己的待翻譯佇列；running 為進行中的請求（可以取消）
  const session = {
    port, alive: true, hidden: false, pending: [], running: new Set(),
    scheduled: false, started: false, chain: Promise.resolve(),
  };
  sessions.add(session);
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError; // 頁面進入上一頁快取時會帶錯誤訊息，讀取後 Chrome 才不會記錄為未處理的錯誤
    session.alive = false; // 使用者已還原或關閉分頁：佇列中的段落不再翻譯
    session.pending.length = 0;
    sessions.delete(session);
    for (const r of session.running) r.controller.abort(); // 進行中的請求也停止，不再佔用伺服器
  });
  port.onMessage.addListener((msg) => {
    // 依收到的順序處理（讀設定、查快取都是非同步），段落才會依閱讀順序排進佇列
    if (msg.type === MSG.TRANSLATE_SEGMENTS) {
      if (typeof msg.hidden === 'boolean') session.hidden = msg.hidden;
      session.chain = session.chain.then(() => handleSegments(session, msg)).catch(() => {});
    } else if (msg.type === MSG.PRIORITIZE) {
      // 排在 chain 後面：先前送來、還在查快取的段落進入佇列後才重排
      session.chain = session.chain.then(() => prioritize(session, msg.ids, msg.onScreen, msg.nearby)).catch(() => {});
    } else if (msg.type === MSG.VISIBILITY) {
      session.hidden = Boolean(msg.hidden);
      if (!session.hidden) yieldHiddenTabs(session);
    }
  });
});

function sendTo(session, msg) {
  if (session.alive) session.port.postMessage(msg);
}

/** 提示詞與快取鍵共用的翻譯條件 */
function translationContext(settings, targetLang, pageTitle) {
  return { targetLang, pageTitle, style: settings.style, glossary: settings.glossary, detail: getProvider(settings).prompt ?? 'full' };
}

async function handleSegments(session, { segments, targetLang, pageTitle }) {
  const send = (msg) => sendTo(session, msg);
  const settings = await loadSettings();

  if (!isConfigured(settings)) {
    send({ type: MSG.BATCH_RESULT, results: segments.map((s) => ({ id: s.id, error: NOT_CONFIGURED })) });
    return;
  }

  const context = translationContext(settings, targetLang, pageTitle);
  const keyOptions = { ...context, apiUrl: settings.apiUrl, model: settings.model };
  const keys = await Promise.all(segments.map((s) => cacheKey(s.text, keyOptions)));
  const hits = await readCache(keys);

  // PER-003：快取命中的段落立刻回傳
  const cached = [];
  const misses = [];
  segments.forEach((s, i) => {
    if (hits[i] !== undefined) cached.push({ id: s.id, text: hits[i] });
    else misses.push({ ...s, key: keys[i] });
  });
  if (cached.length > 0) send({ type: MSG.BATCH_RESULT, results: cached, cached: true });

  if (misses.length === 0) return;
  // 翻譯條件相同的段落才能合併在同一個請求
  const job = {
    settings,
    context,
    provider: getProvider(settings),
    group: JSON.stringify([settings.apiUrl, settings.model, context]),
  };
  for (const s of misses) session.pending.push({ ...s, job });
  pump(session);
  yieldHiddenTabs(session);
}

/**
 * PER-001：使用者捲動後，頁面送來等待中段落的新順序（畫面上的在前、預先翻譯的在後）。
 * 佇列中還沒送出的段落照這個順序重排，新捲到的畫面不必排在先前預先翻譯的段落後面。
 * 不在清單中的段落維持原本的相對順序，排在最後。
 *
 * 優先翻譯使用者正在看的地方（D26）：畫面上（onScreen）有段落還在佇列中，
 * 而某個進行中的請求剩下的段落都不在 nearby（上方一個畫面到下方預先翻譯範圍內）——例如使用者直接跳到頁面中段、
 * 請求翻的是已經遠遠捲過的開頭——就取消那個請求：已顯示的譯文保留，其餘段落放回佇列最後，稍後再翻。
 * 翻的是接下來會讀到、或剛讀過的段落的請求不取消。
 */
function prioritize(session, ids, onScreen, nearby = onScreen) {
  if (Array.isArray(ids) && session.pending.length > 1) {
    const rank = new Map(ids.map((id, i) => [id, i]));
    const order = (s) => rank.get(s.id) ?? Infinity;
    session.pending.sort((a, b) => order(a) - order(b)); // 穩定排序
  }
  if (!Array.isArray(onScreen) || onScreen.length === 0) return;
  const visible = new Set(onScreen);
  if (!session.pending.some((s) => visible.has(s.id))) return;
  const near = new Set(nearby);
  for (const r of session.running) {
    if (!r.remaining().some((id) => near.has(id))) r.controller.abort();
  }
}

/** 還有段落等著送出、而且使用者正在看的其他分頁 */
function visibleTabWaiting(self) {
  for (const s of sessions) {
    if (s !== self && s.alive && !s.hidden && s.scheduled) return true;
  }
  return false;
}

/**
 * 使用者正在看的分頁優先（D26）：它有段落要翻譯時，取消背景分頁進行中的請求
 * （已顯示的譯文保留，其餘放回背景分頁的佇列，等沒有其他工作或切回該分頁時再翻）。
 */
function yieldHiddenTabs(self) {
  if (self.hidden || self.pending.length === 0) return;
  for (const s of sessions) {
    if (s === self || !s.hidden) continue;
    for (const r of s.running) r.controller.abort();
  }
}

/**
 * FNR-007 排隊合併：捲動時頁面每 150 毫秒就可能送來一兩個段落（例如只有一個標題），
 * 如果每次都各自送出請求，伺服器每次都要重新讀一遍提示詞，譯文會一個一個慢慢出現。
 * 所以段落先放進分頁的佇列，等輪到這個分頁送出請求時，才把累積的段落一次取出
 * （不超過該服務的批次上限）；請求進行中新送來的段落會併入下一個請求。
 * 每個分頁同時最多只有一個請求在排隊，多個分頁會輪流送出。
 */
function pump(session) {
  if (session.scheduled || session.pending.length === 0) return;
  session.scheduled = true;
  limiterFor(session.pending[0].job.settings)(async (ready = () => {}) => {
    session.scheduled = false;
    if (!session.alive || session.pending.length === 0) return;
    // 背景分頁輪到時，如果使用者正在看的分頁也在等，就讓它先送，自己重新排隊
    if (session.hidden && visibleTabWaiting(session)) {
      pump(session);
      return;
    }
    const { job } = session.pending[0];
    // PER-001：頁面的第一個請求只放少數段落（firstBatch），提示詞短、第一段譯文更早出現
    const limits = session.started || !job.provider.firstBatch
      ? job.provider.batch
      : { ...job.provider.batch, ...job.provider.firstBatch };
    session.started = true;
    const batch = takeBatch(session.pending, limits, (s) => s.job.group === job.group);
    pump(session); // 剩下的段落排入下一輪；等待期間新送來的段落也會一起取出
    await translateBatch(session, batch, job, ready);
  });
}

/** 翻譯一批段落並回傳結果；某一批失敗不影響其他批（RLR-002） */
async function translateBatch(session, batch, { settings, context, provider }, ready = () => {}) {
  const send = (msg) => sendTo(session, msg);
  const untranslated = (i, text) => looksUntranslated(batch[i].text, text, context.targetLang);
  // PER-001：串流模式下每段譯文完成就先送回頁面，不等整批；看起來沒有翻譯的段落先不顯示，稍後重新翻譯
  const shown = new Map();
  const onSegment = (i, text) => {
    ready(); // 已開始收到譯文：錯開送出的排程器可以送出下一個請求
    if (untranslated(i, text)) return;
    shown.set(i, text);
    send({ type: MSG.BATCH_RESULT, results: [{ id: batch[i].id, text }] });
  };
  // 還在產生中的譯文每 PARTIAL_INTERVAL_MS 送一次給頁面，長段落也能邊產生邊顯示
  let lastPartial = 0;
  const onPartial = (i, text) => {
    ready();
    const now = Date.now();
    if (now - lastPartial < PARTIAL_INTERVAL_MS) return;
    if (partialLooksUntranslated(batch[i].text, text, context.targetLang)) return;
    lastPartial = now;
    send({ type: MSG.PARTIAL_RESULT, id: batch[i].id, text });
  };
  // 進行中的請求登記在分頁上，使用者捲到別處或切換分頁時可以取消（D26）
  const controller = new AbortController();
  const running = { controller, remaining: () => batch.filter((_, i) => !shown.has(i)).map((s) => s.id) };
  session.running.add(running);
  let results;
  try {
    const out = await translateTexts(settings, batch.map((s) => s.text), context, {
      stream: provider.stream,
      onSegment,
      onPartial: provider.stream && provider.partial ? onPartial : undefined,
      signal: controller.signal,
    });
    // 已顯示的段落以顯示的譯文為準（重試時新的回應不再覆蓋），快取也存同樣的內容
    const final = out.map((text, i) => (shown.has(i) ? shown.get(i) : text));
    await retryUntranslated(settings, context, batch, final, (i) => !shown.has(i) && untranslated(i, final[i]));
    results = batch.map((s, i) => ({ id: s.id, text: final[i] })).filter((_, i) => !shown.has(i));
    writeCache(cacheablePairs(batch, final));
  } catch (e) {
    const rest = batch.map((_, i) => i).filter((i) => !shown.has(i));
    // 已顯示的段落照樣寫入快取
    const done = batch.map((_, i) => i).filter((i) => shown.has(i));
    writeCache(cacheablePairs(done.map((i) => batch[i]), done.map((i) => shown.get(i))));
    if (e instanceof CancelledError) {
      // 被取消（不是失敗）：還沒顯示的段落放回佇列，頁面上維持等待中
      if (session.alive) {
        session.pending.push(...rest.map((i) => batch[i]));
        pump(session);
      }
      results = [];
    } else {
      results = e instanceof ParseError && rest.length > 1 && session.alive
        ? await translateOneByOne(settings, context, batch, rest)
        : rest.map((i) => ({ id: batch[i].id, error: e.message }));
    }
  } finally {
    session.running.delete(running);
  }
  if (results.length > 0) send({ type: MSG.BATCH_RESULT, results });
}

/**
 * RLR-003：LLM 多次回傳段落數不符（例如把一段拆成兩段）時，整批改為一段一段翻譯，
 * 避免整批留下原文；單段仍失敗時才回報錯誤。
 */
async function translateOneByOne(settings, context, batch, indexes) {
  const results = [];
  const pairs = [];
  for (const i of indexes) {
    try {
      const [text] = await translateTexts(settings, [batch[i].text], context, { retries: 1 });
      results.push({ id: batch[i].id, text });
      pairs.push([batch[i], text]);
    } catch (err) {
      results.push({ id: batch[i].id, error: err.message });
    }
  }
  writeCache(cacheablePairs(pairs.map(([s]) => s), pairs.map(([, t]) => t)));
  return results;
}

/**
 * LLM 把整句原文原樣回傳的段落，以「一定要翻譯」的提示詞再翻譯一次（整批合併成一個請求）。
 * 重新翻譯失敗時保留第一次的結果。
 */
async function retryUntranslated(settings, context, batch, final, needsRetry) {
  const indexes = final.map((_, i) => i).filter(needsRetry);
  if (indexes.length === 0) return;
  try {
    const again = await translateTexts(settings, indexes.map((i) => batch[i].text), { ...context, insist: true });
    indexes.forEach((i, k) => { final[i] = again[k]; });
  } catch {
    // 保留第一次的結果
  }
}

/** 快取讀寫失敗時視為沒有快取，翻譯照常進行 */
async function readCache(keys) {
  try {
    return await cache.getMany(keys);
  } catch {
    return keys.map(() => undefined);
  }
}

function writeCache(pairs) {
  cache.setMany(pairs).catch(() => {});
}

/** 譯文與原文完全相同時不快取（可能是 LLM 沒有翻譯），下次會重新翻譯 */
function cacheablePairs(segments, translations) {
  return segments
    .map((s, i) => [s.key, translations[i]])
    .filter(([, t], i) => t.trim() !== segments[i].text.trim());
}

// ---------------- 選取文字翻譯（FNR-017） ----------------
const MENU_ID = 'ltt-translate-selection';

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: MENU_ID, title: '用 LLM 翻譯選取的文字', contexts: ['selection'] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab?.id) return;
  const frameId = info.frameId ?? 0;
  try {
    // 點選右鍵選單時瀏覽器會授予 activeTab 權限，可以注入 Content Script
    await injectContentScript(tab.id, frameId);
  } catch {
    return; // 受保護的頁面（chrome:// 等）無法顯示結果
  }
  const { targetLang } = await loadSettings();
  chrome.tabs.sendMessage(tab.id, { type: MSG.SHOW_SELECTION, targetLang, text: info.selectionText ?? '' }, { frameId })
    .catch(() => {}); // 分頁已關閉等情況，忽略
});

async function translateSelection({ text, targetLang }) {
  const source = (text ?? '').trim();
  if (!source) return { ok: false, error: '沒有選取文字' };
  if (source.length > MAX_SELECTION_CHARS) {
    return { ok: false, error: `選取的文字太長（上限 ${MAX_SELECTION_CHARS} 字），請分段翻譯` };
  }
  const settings = await loadSettings();
  if (!isConfigured(settings)) return { ok: false, error: NOT_CONFIGURED };

  const context = translationContext(settings, targetLang ?? settings.targetLang, '');
  const key = await cacheKey(source, { ...context, apiUrl: settings.apiUrl, model: settings.model });
  const [hit] = await readCache([key]);
  if (hit !== undefined) return { ok: true, text: hit, cached: true };
  try {
    const [translated] = await limiterFor(settings)(() => translateTexts(settings, [source], context));
    writeCache(cacheablePairs([{ key, text: source }], [translated]));
    return { ok: true, text: translated };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ---------------- 單次訊息 ----------------
const handlers = {
  [MSG.TEST_CONNECTION]: () => testConnection(),
  [MSG.TRANSLATE_TEXT]: (msg) => translateSelection(msg),
  [MSG.CACHE_INFO]: async () => ({ entries: await cache.size() }),
  [MSG.CLEAR_CACHE]: async () => {
    await cache.clear();
    return { entries: 0 };
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  handler(msg).then(sendResponse);
  return true; // 非同步回應
});

async function testConnection() {
  const settings = await loadSettings();
  if (!settings.apiUrl) return { ok: false, error: '請先輸入 API URL' };
  try {
    return { ok: true, models: await listModels(settings) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
