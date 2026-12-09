/**
 * UI 1.1.1 Popup 彈出視窗
 *
 * UIR-001～004：翻譯、還原、目標語言、狀態與進度。
 * FNR-006：記住上次選擇的目標語言。
 */
import { MSG, PAGE_STATE } from '../shared/messages.js';
import { LANGUAGES } from '../shared/languages.js';
import { loadSettings, saveSettings, isConfigured } from '../shared/settings.js';

const $ = (id) => document.getElementById(id);
const ui = {
  lang: $('target-lang'),
  translate: $('translate'),
  restore: $('restore'),
  status: $('status'),
  progress: $('progress'),
  error: $('error'),
  notice: $('setup-notice'),
};

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const settings = await loadSettings();

for (const { code, label } of LANGUAGES) ui.lang.add(new Option(label, code));
ui.lang.value = settings.targetLang;
ui.lang.addEventListener('change', () => saveSettings({ targetLang: ui.lang.value }));

const openOptions = () => chrome.runtime.openOptionsPage();
$('open-options').addEventListener('click', openOptions);
$('setup-button').addEventListener('click', openOptions);

if (!isConfigured(settings)) {
  ui.notice.hidden = false;
  ui.translate.disabled = true;
}

ui.translate.addEventListener('click', async () => {
  showError(null);
  try {
    await ensureInjected();
  } catch {
    showError('這個頁面無法翻譯（瀏覽器內建頁面或受保護的頁面）');
    return;
  }
  render(await send({ type: MSG.TRANSLATE_PAGE, targetLang: ui.lang.value }));
});

ui.restore.addEventListener('click', async () => {
  render(await send({ type: MSG.RESTORE_PAGE }));
});

/** 注入 Content Script（使用者按下翻譯時才注入，SFR-003），並等待模組載入完成 */
async function ensureInjected() {
  const target = { tabId: tab.id };
  await chrome.scripting.executeScript({ target, files: ['src/content/loader.js'] });
  await chrome.scripting.executeScript({ target, func: () => globalThis.__lttReady });
}

async function send(msg) {
  try {
    return await chrome.tabs.sendMessage(tab.id, msg);
  } catch {
    return null; // 頁面尚未注入 Content Script，視為未翻譯
  }
}

function render(status) {
  const state = status?.state ?? PAGE_STATE.IDLE;
  const configured = ui.notice.hidden;
  ui.translate.disabled = !configured || state === PAGE_STATE.TRANSLATING;
  ui.restore.disabled = state === PAGE_STATE.IDLE;
  ui.progress.hidden = state !== PAGE_STATE.TRANSLATING;

  if (state === PAGE_STATE.TRANSLATING) {
    const finished = status.done + status.failed;
    const requested = finished + status.pending;
    ui.status.textContent = `翻譯中… ${finished} / ${requested} 段`;
    ui.progress.max = requested;
    ui.progress.value = finished;
  } else if (state === PAGE_STATE.TRANSLATED) {
    const failed = status.failed ? `，${status.failed} 段失敗` : '';
    const rest = status.total - status.done - status.failed;
    const later = rest > 0 ? `\n其餘 ${rest} 段會在捲動到時自動翻譯` : '';
    ui.status.textContent = `已翻譯 ${status.done} 段${failed}${later}`;
  } else {
    ui.status.textContent = '尚未翻譯';
  }
  showError(status?.error ?? null);
}

function showError(message) {
  ui.error.hidden = !message;
  ui.error.textContent = message ?? '';
}

// Popup 開著時持續更新狀態（捲動頁面時會有新的段落開始翻譯）
render(await send({ type: MSG.GET_STATUS }));
setInterval(async () => render(await send({ type: MSG.GET_STATUS })), 700);
