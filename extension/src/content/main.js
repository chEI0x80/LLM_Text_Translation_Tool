/**
 * CTS 1.2 Content Script 主控程式
 *
 * 接收 Popup 指令（IIR-001、IIR-002）。翻譯模式開啟後，頁面監聽器會在段落接近畫面時
 * 交給這裡（FNR-010），經由 port 送給 Background 翻譯（IIR-003），
 * 收到譯文（IIR-004）後覆蓋原文。
 */
import { MSG, PORT_NAME, PAGE_STATE } from '../shared/messages.js';
import { collectBlocks, toSegment } from './extractor.js';
import { renderTranslation } from './renderer.js';
import { OriginalStore, BLOCK_STATE } from './original-store.js';
import { ViewportQueue } from './page-monitor.js';

const KEEPALIVE_MS = 20_000;

const store = new OriginalStore();
let active = false;       // 是否處於翻譯模式
let targetLang = null;
let monitor = null;
let port = null;
let keepAlive = null;
let nextId = 0;
/** 已送出、等待譯文的段落 @type {Map<number, { block: Element, inlineElements: Element[] }>} */
const inFlight = new Map();
let counts = { total: 0, done: 0, failed: 0 };
let lastError = null;

injectStyle();

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg?.type) {
    case MSG.TRANSLATE_PAGE:
      translatePage(msg.targetLang);
      break;
    case MSG.RESTORE_PAGE:
      restorePage();
      break;
    case MSG.GET_STATUS:
      break;
    default:
      return false;
  }
  sendResponse(getStatus());
  return false;
});

function getStatus() {
  let state = PAGE_STATE.IDLE;
  if (active) state = inFlight.size > 0 ? PAGE_STATE.TRANSLATING : PAGE_STATE.TRANSLATED;
  return { state, ...counts, pending: inFlight.size, error: lastError, targetLang };
}

/** FNR-001：開啟整頁翻譯模式 */
function translatePage(lang) {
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
  monitor = new ViewportQueue(requestTranslation);
  monitor.observe(blocks);
}

/** 頁面監聽器送來的段落：轉成佔位符文字後送給 Background */
function requestTranslation(blocks) {
  if (!active) return;
  const segments = blocks.map((block) => {
    const id = nextId++;
    const { text, inlineElements } = toSegment(block);
    inFlight.set(id, { block, inlineElements });
    store.mark(block, BLOCK_STATE.PENDING);
    return { id, text };
  });
  ensurePort().postMessage({
    type: MSG.TRANSLATE_SEGMENTS,
    segments,
    targetLang,
    pageTitle: document.title,
  });
  startKeepAlive();
}

function ensurePort() {
  if (!port) {
    port = chrome.runtime.connect({ name: PORT_NAME });
    port.onMessage.addListener(onPortMessage);
    port.onDisconnect.addListener(() => {
      // Background 被瀏覽器關閉或重新啟動：等待中的段落視為失敗，之後的段落會重新連線
      port = null;
      failInFlight('與背景翻譯服務的連線中斷');
    });
  }
  return port;
}

function onPortMessage(msg) {
  if (msg.type !== MSG.BATCH_RESULT) return;
  for (const r of msg.results) {
    const entry = inFlight.get(r.id);
    if (!entry) continue;
    inFlight.delete(r.id);
    if (typeof r.text === 'string') {
      store.replace(entry.block, (b) => renderTranslation(b, r.text, entry.inlineElements));
      counts.done++;
    } else {
      // FNR-008、RLR-001：失敗的段落保留原文並標示
      store.mark(entry.block, BLOCK_STATE.ERROR);
      counts.failed++;
      lastError = r.error ?? '翻譯失敗';
    }
  }
  if (inFlight.size === 0) stopKeepAlive();
}

function failInFlight(message) {
  for (const { block } of inFlight.values()) {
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
  if (port) {
    const p = port;
    port = null;
    p.disconnect(); // 自己呼叫 disconnect 不會觸發本端的 onDisconnect
  }
  stopKeepAlive();
  inFlight.clear();
  store.restoreAll();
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
    [data-ltt-state="error"] { outline: 1px dashed #d33; outline-offset: 2px; }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}
