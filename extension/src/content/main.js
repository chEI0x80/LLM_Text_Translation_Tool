/**
 * CTS 1.2 Content Script 主控程式
 *
 * 接收 Popup 指令（IIR-001、IIR-002），擷取文字後經由 port 交給 Background 翻譯
 * （IIR-003），收到譯文（IIR-004）後覆蓋原文。
 */
import { MSG, PORT_NAME, PAGE_STATE } from '../shared/messages.js';
import { collectBlocks, toSegment } from './extractor.js';
import { renderTranslation } from './renderer.js';
import { OriginalStore, BLOCK_STATE } from './original-store.js';

const KEEPALIVE_MS = 20_000;

const store = new OriginalStore();
let state = PAGE_STATE.IDLE;
let progress = { done: 0, failed: 0, total: 0 };
let lastError = null;
let targetLang = null;
let port = null;
let keepAlive = null;
/** @type {Map<number, { block: Element, inlineElements: Element[] }>} */
let pending = new Map();

injectStyle();

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg?.type) {
    case MSG.TRANSLATE_PAGE:
      translatePage(msg.targetLang);
      sendResponse(getStatus());
      return false;
    case MSG.RESTORE_PAGE:
      restorePage();
      sendResponse(getStatus());
      return false;
    case MSG.GET_STATUS:
      sendResponse(getStatus());
      return false;
    default:
      return false;
  }
});

function getStatus() {
  return { state, ...progress, error: lastError, targetLang };
}

/** FNR-001：整頁翻譯 */
function translatePage(lang) {
  if (state === PAGE_STATE.TRANSLATING) return;
  if (state === PAGE_STATE.TRANSLATED) restorePage(); // 換語言重翻

  targetLang = lang;
  lastError = null;
  const blocks = collectBlocks(document.body);
  if (blocks.length === 0) {
    lastError = '這個頁面沒有找到可翻譯的文字';
    return;
  }

  pending = new Map();
  const segments = blocks.map((block, id) => {
    const { text, inlineElements } = toSegment(block);
    pending.set(id, { block, inlineElements });
    store.mark(block, BLOCK_STATE.PENDING);
    return { id, text };
  });
  progress = { done: 0, failed: 0, total: segments.length };
  state = PAGE_STATE.TRANSLATING;

  port = chrome.runtime.connect({ name: PORT_NAME });
  port.onMessage.addListener(onPortMessage);
  port.onDisconnect.addListener(() => finish('與背景翻譯服務的連線中斷'));
  port.postMessage({
    type: MSG.TRANSLATE_SEGMENTS,
    segments,
    targetLang: lang,
    pageTitle: document.title,
  });
  // 定期送訊息，避免 Background service worker 在等待 LLM 回應時被瀏覽器休眠
  keepAlive = setInterval(() => port?.postMessage({ type: 'ping' }), KEEPALIVE_MS);
}

function onPortMessage(msg) {
  if (msg.type === MSG.BATCH_RESULT) {
    for (const r of msg.results) {
      const entry = pending.get(r.id);
      if (!entry) continue;
      pending.delete(r.id);
      if (typeof r.text === 'string') {
        store.replace(entry.block, (b) => renderTranslation(b, r.text, entry.inlineElements));
        progress.done++;
      } else {
        // FNR-008、RLR-001：失敗的段落保留原文並標示
        store.mark(entry.block, BLOCK_STATE.ERROR);
        progress.failed++;
        lastError = r.error ?? '翻譯失敗';
      }
    }
  } else if (msg.type === MSG.TRANSLATION_DONE) {
    finish();
  }
}

function finish(errorIfPending) {
  clearInterval(keepAlive);
  keepAlive = null;
  if (port) {
    port.disconnect(); // 自己呼叫 disconnect 不會觸發本端的 onDisconnect
    port = null;
  }
  if (state !== PAGE_STATE.TRANSLATING) return;
  // 還沒收到結果的段落視為失敗
  for (const { block } of pending.values()) {
    store.mark(block, BLOCK_STATE.ERROR);
    progress.failed++;
    if (errorIfPending) lastError = errorIfPending;
  }
  pending.clear();
  state = progress.done > 0 ? PAGE_STATE.TRANSLATED : PAGE_STATE.IDLE;
  if (state === PAGE_STATE.IDLE) store.restoreAll();
}

/** FNR-005：還原原文 */
function restorePage() {
  state = PAGE_STATE.IDLE; // 先改狀態，finish() 就不會把未完成段落標成失敗
  finish();
  pending.clear();
  store.restoreAll();
  progress = { done: 0, failed: 0, total: 0 };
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
