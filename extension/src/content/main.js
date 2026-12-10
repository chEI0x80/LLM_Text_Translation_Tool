/**
 * CTS 1.2 Content Script 主控程式
 *
 * 接收 Popup 指令（IIR-001、IIR-002）。翻譯模式開啟後，頁面監聽器會在段落接近畫面時
 * 交給這裡（FNR-010），經由 port 送給 Background 翻譯（IIR-003），
 * 收到譯文（IIR-004）後覆蓋原文。
 * 翻譯模式中也會翻譯動態新增的內容（FNR-012），並在滑鼠停留時顯示原文（FNR-013）。
 * 另外負責顯示右鍵選單的選取文字翻譯（FNR-017）。
 */
import { MSG, PORT_NAME, PAGE_STATE } from '../shared/messages.js';
import { collectBlocks, toSegment, unwrapAll, WRAP_ATTR } from './extractor.js';
import { renderTranslation, stripPlaceholders, partialText } from './renderer.js';
import { OriginalStore, BLOCK_STATE } from './original-store.js';
import { ViewportQueue, DomWatcher, sortByViewportPriority } from './page-monitor.js';
import { loadSettings } from '../shared/settings.js';
import { getProvider, DEFAULT_FLOW } from '../shared/providers.js';
import { HoverOriginal } from './hover-original.js';
import { showSelectionTranslation } from './selection-bubble.js';
import { isOverlayNode } from './overlay.js';

const KEEPALIVE_MS = 20_000;
/** 捲動停止多久後重排翻譯順序 */
const PRIORITY_DELAY_MS = 250;
let priorityTimer = null;

const store = new OriginalStore();
let active = false;       // 是否處於翻譯模式
let targetLang = null;
let monitor = null;
let watcher = null;
let hover = null;
/** 已交給頁面監聽器的段落，避免動態內容偵測時重複加入 */
let seen = new WeakSet();
let port = null;
let keepAlive = null;
let nextId = 0;
/** 已送出、等待譯文的段落 @type {Map<number, { block: Element, inlineElements: Element[] }>} */
const inFlight = new Map();
/** 已進入畫面範圍、但等待中的段落太多而暫緩送出的段落 @type {Element[]} */
let waiting = [];
/** 送出節奏（依服務而定，見 shared/providers.js） */
let flow = DEFAULT_FLOW;
let counts = { total: 0, done: 0, failed: 0 };
let lastError = null;

injectStyle();

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg?.type) {
    case MSG.TRANSLATE_PAGE:
      translatePage(msg.targetLang, msg);
      break;
    case MSG.RESTORE_PAGE:
      restorePage();
      break;
    case MSG.GET_STATUS:
      break;
    case MSG.SHOW_SELECTION:
      showSelectionTranslation(msg);
      break;
    default:
      return false;
  }
  sendResponse(getStatus());
  return false;
});

function getStatus() {
  let state = PAGE_STATE.IDLE;
  const pending = inFlight.size + waiting.length;
  if (active) state = pending > 0 ? PAGE_STATE.TRANSLATING : PAGE_STATE.TRANSLATED;
  return { state, ...counts, pending, error: lastError, targetLang };
}

/** FNR-001：開啟整頁翻譯模式 */
function translatePage(lang, { showOriginalOnHover = true } = {}) {
  if (active) {
    if (lang === targetLang) return;
    restorePage(); // 換語言重翻
  }
  lastError = null;
  const blocks = collectBlocks(document.body);
  if (blocks.length === 0) {
    lastError = '這個頁面沒有找到可翻譯的文字';
    return;
  }
  active = true;
  targetLang = lang;
  counts = { total: blocks.length, done: 0, failed: 0 };
  monitor = new ViewportQueue(onNearViewport);
  watchBlocks(blocks);
  loadSettings().then((s) => { flow = getProvider(s).flow; fill(); }).catch(() => {});
  watcher = new DomWatcher(onDomChange, isOwnNode);
  watcher.observe(document.body);
  window.addEventListener('scroll', onScroll, { passive: true, capture: true });
  if (showOriginalOnHover) {
    hover = new HoverOriginal((block) => store.originalText(block));
    hover.enable();
  }
}

function watchBlocks(blocks) {
  for (const b of blocks) seen.add(b);
  monitor.observe(blocks);
}

/** FNR-012：頁面新增內容後，找出新的段落交給頁面監聽器 */
function onDomChange() {
  if (!active) return;
  const blocks = collectBlocks(document.body).filter((b) => !seen.has(b));
  if (blocks.length === 0) return;
  counts.total += blocks.length;
  watchBlocks(blocks);
}

/** 本系統自己造成的 DOM 變動：覆蓋譯文（在已標記的區塊內）與浮動元件 */
function isOwnNode(node) {
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  return Boolean(el?.closest(`[data-ltt-state], [${WRAP_ATTR}]`)) || isOverlayNode(node);
}

/** 頁面監聽器送來接近畫面的段落：先排入等待清單，再依目前的空位送出 */
function onNearViewport(blocks) {
  waiting.push(...blocks);
  fill();
}

/**
 * PER-001 送出節奏：
 * 1. 接近畫面的段落一律立刻送出（畫面上的最優先，已捲過去的最後），並通知 Background
 *    依畫面位置重排佇列，新捲到的畫面不會排在先前預先翻譯的段落後面；
 * 2. 等待譯文的段落少於 flow.inFlight 段時，預先送出畫面下方 flow.readAheadScreens 個畫面內的段落，
 *    讀者閱讀時伺服器也持續翻譯。預先翻譯有上限，所以不會佔滿佇列。
 */
function fill() {
  if (!active) return;
  if (waiting.length > 0) {
    const near = sortByViewportPriority(waiting);
    waiting = [];
    requestTranslation(near);
    sendPriority();
  }
  const room = flow.inFlight - inFlight.size;
  const ahead = room > 0 ? monitor.takeAhead(room, flow.readAheadScreens) : [];
  if (ahead.length > 0) requestTranslation(ahead);
}

/**
 * 依目前的畫面位置，把所有等待譯文的段落排序後告訴 Background（PER-001），
 * 並附上畫面上的段落（onScreen）與附近的段落（nearby：上方一個畫面到下方預先翻譯範圍內）：
 * 畫面上有段落在等時，Background 會取消剩下的段落都不在 nearby 的請求（例如已經遠遠捲過的開頭），先翻畫面上的（D26）。
 * 往下閱讀時，進行中的請求翻的是接下來會讀到、或剛讀過的段落，不會被取消。
 */
function sendPriority() {
  clearTimeout(priorityTimer);
  priorityTimer = null;
  if (!active || !port || inFlight.size < 2) return;
  const idsOf = new Map();
  for (const [id, { block }] of inFlight) {
    if (!idsOf.has(block)) idsOf.set(block, []);
    idsOf.get(block).push(id);
  }
  const blocks = sortByViewportPriority([...idsOf.keys()]);
  const height = window.innerHeight;
  const within = (above, below) => (block) => {
    const { top, bottom } = block.getBoundingClientRect();
    return bottom > -height * above && top < height * below;
  };
  const onScreen = blocks.filter(within(0, 1));
  const nearby = blocks.filter(within(1, 1 + flow.readAheadScreens));
  port.postMessage({
    type: MSG.PRIORITIZE,
    ids: blocks.flatMap((block) => idsOf.get(block)),
    onScreen: onScreen.flatMap((block) => idsOf.get(block)),
    nearby: nearby.flatMap((block) => idsOf.get(block)),
  });
}

/** 捲動停下來後重排一次 */
function onScroll() {
  if (inFlight.size < 2) return;
  clearTimeout(priorityTimer);
  priorityTimer = setTimeout(sendPriority, PRIORITY_DELAY_MS);
}

/** 轉成佔位符文字後送給 Background */
function requestTranslation(blocks) {
  if (!active) return;
  const segments = blocks.map((block) => {
    const id = nextId++;
    const { text, inlineElements, attr } = toSegment(block);
    inFlight.set(id, { block, inlineElements, attr });
    store.mark(block, BLOCK_STATE.PENDING);
    return { id, text };
  });
  ensurePort().postMessage({
    type: MSG.TRANSLATE_SEGMENTS,
    segments,
    targetLang,
    pageTitle: document.title,
    hidden: document.hidden, // 背景分頁的段落排在使用者正在看的分頁後面（D26）
  });
  startKeepAlive();
}

function ensurePort() {
  if (!port) {
    port = chrome.runtime.connect({ name: PORT_NAME });
    port.onMessage.addListener(onPortMessage);
    port.onDisconnect.addListener(() => {
      // 讀取 lastError，否則 Chrome 會在擴充功能頁記錄「Unchecked runtime.lastError」
      void chrome.runtime.lastError;
      port = null;
      // Background 被瀏覽器關閉或重新啟動：等待中的段落視為失敗，之後的段落會重新連線
      failInFlight('與背景翻譯服務的連線中斷');
    });
  }
  return port;
}

function onPortMessage(msg) {
  if (msg.type === MSG.PARTIAL_RESULT) {
    // PER-001：譯文還在產生中，先顯示目前為止的文字（表單屬性等整段完成）
    const entry = inFlight.get(msg.id);
    const text = entry && !entry.attr ? partialText(msg.text) : '';
    if (text.trim()) store.preview(entry.block, text);
    return;
  }
  if (msg.type !== MSG.BATCH_RESULT) return;
  for (const r of msg.results) {
    const entry = inFlight.get(r.id);
    if (!entry) continue;
    inFlight.delete(r.id);
    if (typeof r.text === 'string') {
      if (entry.attr) store.replaceAttr(entry.block, entry.attr, stripPlaceholders(r.text));
      else store.replace(entry.block, (b) => renderTranslation(b, r.text, entry.inlineElements));
      counts.done++;
    } else {
      // FNR-008、RLR-001：失敗的段落保留原文並標示（已顯示一部分譯文的段落放回原文）
      store.revert(entry.block);
      store.mark(entry.block, BLOCK_STATE.ERROR);
      counts.failed++;
      lastError = r.error ?? '翻譯失敗';
    }
  }
  if (inFlight.size === 0) stopKeepAlive();
  fill();
}

/**
 * 使用者按上一頁／下一頁時，頁面可能被暫存（back/forward cache）。Chrome 會關閉連線，
 * 但回到頁面時本端收不到斷線事件，等待中的段落會一直等不到譯文。
 * 所以離開時自己先斷線，把等待中的段落放回等待清單；回到這頁時重新連線送出。
 */
window.addEventListener('pagehide', (event) => {
  if (!event.persisted || !port) return;
  const p = port;
  port = null;
  p.disconnect(); // 自己呼叫 disconnect 不會觸發本端的 onDisconnect
  for (const { block } of inFlight.values()) {
    store.revert(block); // 顯示到一半的譯文放回原文，回到頁面時重新翻譯整段
    waiting.push(block);
  }
  inFlight.clear();
  stopKeepAlive();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) fill();
});

/** D26：切到其他分頁時讓出伺服器，切回來時恢復優先並依目前畫面重排 */
document.addEventListener('visibilitychange', () => {
  if (!active || !port) return;
  port.postMessage({ type: MSG.VISIBILITY, hidden: document.hidden });
  if (!document.hidden) sendPriority();
});

function failInFlight(message) {
  for (const { block } of inFlight.values()) {
    store.revert(block);
    store.mark(block, BLOCK_STATE.ERROR);
    counts.failed++;
    lastError = message;
  }
  inFlight.clear();
  stopKeepAlive();
}

/** 等待譯文期間定期送訊息，避免 Background service worker 被瀏覽器休眠 */
function startKeepAlive() {
  keepAlive ??= setInterval(() => port?.postMessage({ type: 'ping' }), KEEPALIVE_MS);
}

function stopKeepAlive() {
  clearInterval(keepAlive);
  keepAlive = null;
}

/** FNR-005：還原原文並結束翻譯模式 */
function restorePage() {
  active = false;
  monitor?.disconnect();
  monitor = null;
  watcher?.disconnect();
  watcher = null;
  hover?.disable();
  hover = null;
  window.removeEventListener('scroll', onScroll, { capture: true });
  clearTimeout(priorityTimer);
  priorityTimer = null;
  seen = new WeakSet();
  if (port) {
    const p = port;
    port = null;
    p.disconnect(); // 自己呼叫 disconnect 不會觸發本端的 onDisconnect
  }
  stopKeepAlive();
  inFlight.clear();
  waiting = [];
  store.restoreAll();
  unwrapAll(document.body); // 拆掉包住散落文字的 <span>
  counts = { total: 0, done: 0, failed: 0 };
  lastError = null;
}

/** 等待中、失敗段落的視覺標示 */
function injectStyle() {
  if (document.getElementById('ltt-style')) return;
  const style = document.createElement('style');
  style.id = 'ltt-style';
  style.textContent = `
    [data-ltt-state="pending"] { opacity: .55; transition: opacity .2s; }
    [data-ltt-state="streaming"] { opacity: .8; }
    [data-ltt-state="error"] { outline: 1px dashed #d33; outline-offset: 2px; }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}
