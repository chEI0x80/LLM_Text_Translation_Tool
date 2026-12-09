/**
 * BGS 1.3 Background Service Worker
 *
 * - 接收 Content Script 的段落（IIR-003），分批翻譯後逐批回傳（IIR-004）。
 * - 處理設定頁的連線測試（IIR-007）。
 * 所有對外網路請求都只從這裡發出（DIC-004）。
 */
import { MSG, PORT_NAME } from '../shared/messages.js';
import { loadSettings, isConfigured } from '../shared/settings.js';
import { makeBatches, runWithConcurrency, MAX_CONCURRENCY } from './scheduler.js';
import { translateTexts, listModels } from './llm-client.js';

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;
  let alive = true;
  port.onDisconnect.addListener(() => { alive = false; });
  port.onMessage.addListener((msg) => {
    if (msg.type === MSG.TRANSLATE_SEGMENTS) {
      handleTranslate(port, msg, () => alive);
    }
  });
});

async function handleTranslate(port, { segments, targetLang, pageTitle }, isAlive) {
  const send = (msg) => { if (isAlive()) port.postMessage(msg); };
  const settings = await loadSettings();

  if (!isConfigured(settings)) {
    send({
      type: MSG.BATCH_RESULT,
      results: segments.map((s) => ({ id: s.id, error: '尚未設定 LLM 服務，請到設定頁設定' })),
    });
    send({ type: MSG.TRANSLATION_DONE });
    return;
  }

  // RLR-002：每一批獨立處理，某一批失敗不影響其他批
  await runWithConcurrency(makeBatches(segments), MAX_CONCURRENCY, async (batch) => {
    if (!isAlive()) return; // 使用者已還原或關閉分頁
    let results;
    try {
      const out = await translateTexts(settings, batch.map((s) => s.text), { targetLang, pageTitle });
      results = batch.map((s, i) => ({ id: s.id, text: out[i] }));
    } catch (e) {
      results = batch.map((s) => ({ id: s.id, error: e.message }));
    }
    send({ type: MSG.BATCH_RESULT, results });
  });
  send({ type: MSG.TRANSLATION_DONE });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== MSG.TEST_CONNECTION) return false;
  testConnection().then(sendResponse);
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
