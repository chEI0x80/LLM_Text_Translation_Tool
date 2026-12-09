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
import { getProvider } from '../shared/providers.js';
import { injectContentScript } from '../shared/inject.js';
import { makeBatches, createLimiter } from './scheduler.js';
import { translateTexts, listModels } from './llm-client.js';
import { TranslationCache, cacheKey } from './cache.js';

/**
 * PER-004：同時請求數依服務而定（見 shared/providers.js）。
 * 同一個上限值共用一個排程器，所以多個分頁同時翻譯時也不會超過上限。
 */
const limiters = new Map();
function limiterFor(concurrency) {
  if (!limiters.has(concurrency)) limiters.set(concurrency, createLimiter(concurrency));
  return limiters.get(concurrency);
}
const cache = new TranslationCache(chrome.storage.local);
const NOT_CONFIGURED = '尚未設定 LLM 服務，請到設定頁設定';

/** 選取文字翻譯的長度上限 */
const MAX_SELECTION_CHARS = 4000;

// ---------------- 整頁翻譯 ----------------
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;
  let alive = true;
  port.onDisconnect.addListener(() => { alive = false; });
  port.onMessage.addListener((msg) => {
    if (msg.type === MSG.TRANSLATE_SEGMENTS) {
      handleSegments(port, msg, () => alive);
    }
  });
});

/** 提示詞與快取鍵共用的翻譯條件 */
function translationContext(settings, targetLang, pageTitle) {
  return { targetLang, pageTitle, style: settings.style, glossary: settings.glossary };
}

async function handleSegments(port, { segments, targetLang, pageTitle }, isAlive) {
  const send = (msg) => { if (isAlive()) port.postMessage(msg); };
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

  const provider = getProvider(settings);
  const batches = makeBatches(misses, provider.batch);
  const limit = limiterFor(provider.concurrency);
  // RLR-002：每一批獨立處理，某一批失敗不影響其他批
  await Promise.all(batches.map((batch) => limit(async () => {
    if (!isAlive()) return; // 使用者已還原或關閉分頁
    // PER-001：串流模式下每段譯文完成就先送回頁面，不等整批
    const shown = new Map();
    const onSegment = (i, text) => {
      shown.set(i, text);
      send({ type: MSG.BATCH_RESULT, results: [{ id: batch[i].id, text }] });
    };
    let results;
    try {
      const out = await translateTexts(settings, batch.map((s) => s.text), context,
        { stream: provider.stream, onSegment });
      // 已顯示的段落以顯示的譯文為準（重試時新的回應不再覆蓋），快取也存同樣的內容
      const final = out.map((text, i) => (shown.has(i) ? shown.get(i) : text));
      results = batch.map((s, i) => ({ id: s.id, text: final[i] })).filter((_, i) => !shown.has(i));
      writeCache(cacheablePairs(batch, final));
    } catch (e) {
      results = batch.filter((_, i) => !shown.has(i)).map((s) => ({ id: s.id, error: e.message }));
    }
    if (results.length > 0) send({ type: MSG.BATCH_RESULT, results });
  })));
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
    const [translated] = await limiterFor(getProvider(settings).concurrency)(() => translateTexts(settings, [source], context));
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
