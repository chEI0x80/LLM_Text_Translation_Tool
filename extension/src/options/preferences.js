/**
 * UI 1.1.2 設定頁：翻譯偏好與翻譯快取
 *
 * UIR-011、FNR-016：翻譯風格（一般／正式／口語）。
 * UIR-010、FNR-015：術語表編輯（原文詞彙 → 指定譯詞）。
 * FNR-013：是否在滑鼠停留時顯示原文。
 * PER-004：同時送出的請求數（拉桿 1～10；沒調整過時使用服務的預設值）。
 * 這些設定與 LLM 服務無關，變更後自動儲存（IIR-005）。
 * IIR-006：顯示快取筆數、清除快取。
 */
import { MSG } from '../shared/messages.js';
import { loadSettings, saveSettings } from '../shared/settings.js';
import { STYLES, normalizeGlossary } from '../shared/preferences.js';
import { getProvider, concurrencyFor, CONCURRENCY_RANGE } from '../shared/providers.js';

const $ = (id) => document.getElementById(id);
const ui = {
  style: $('style'),
  hover: $('hover-original'),
  rows: $('glossary-rows'),
  addTerm: $('add-term'),
  template: $('term-row'),
  saved: $('pref-saved'),
  cacheInfo: $('cache-info'),
  concurrency: $('concurrency'),
  concurrencyValue: $('concurrency-value'),
  concurrencyHint: $('concurrency-hint'),
  concurrencyReset: $('concurrency-reset'),
  clearCache: $('clear-cache'),
};

for (const s of STYLES) ui.style.add(new Option(s.label, s.id));

const settings = await loadSettings();
ui.style.value = settings.style;
ui.hover.checked = settings.showOriginalOnHover;
for (const term of settings.glossary) addRow(term);

// ---------------- 同時送出的請求數（PER-004） ----------------
let current = settings;
ui.concurrency.min = CONCURRENCY_RANGE.min;
ui.concurrency.max = CONCURRENCY_RANGE.max;
showConcurrency(current);

/** 依目前的設定顯示拉桿位置、數字與說明（服務的預設值會隨選擇的服務改變） */
function showConcurrency(s) {
  const value = concurrencyFor(s);
  const provider = getProvider(s);
  ui.concurrency.value = value;
  paintConcurrency(value);
  const isDefault = s.concurrency == null;
  ui.concurrencyReset.hidden = isDefault;
  ui.concurrencyHint.textContent = `數字越大，同時翻譯的段落越多、整體越快，但伺服器負擔較重，每個請求也可能變慢。`
    + `目前服務的預設值為 ${provider.concurrency}${isDefault ? '（使用中）' : ''}。`
    + (provider.id === 'gemini' ? 'Gemini 免費方案每分鐘最多 15 個請求，調太高容易被暫時限制。' : '');
}

function paintConcurrency(value) {
  ui.concurrencyValue.textContent = value;
  const { min, max } = CONCURRENCY_RANGE;
  ui.concurrency.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`);
}

ui.concurrency.addEventListener('input', () => paintConcurrency(Number(ui.concurrency.value)));
ui.concurrency.addEventListener('change', async () => {
  current = { ...current, concurrency: Number(ui.concurrency.value) };
  await save({ concurrency: current.concurrency });
  showConcurrency(current);
});
ui.concurrencyReset.addEventListener('click', async () => {
  current = { ...current, concurrency: null };
  await save({ concurrency: null });
  showConcurrency(current);
});
// 在上方切換並儲存服務後，更新預設值與說明
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.provider) return;
  current = { ...current, provider: changes.provider.newValue };
  showConcurrency(current);
});

ui.style.addEventListener('change', () => save({ style: ui.style.value }));
ui.hover.addEventListener('change', () => save({ showOriginalOnHover: ui.hover.checked }));
ui.addTerm.addEventListener('click', () => addRow({ source: '', target: '' }).querySelector('input').focus());

function addRow({ source, target }) {
  const row = ui.template.content.firstElementChild.cloneNode(true);
  row.querySelector('.term-source').value = source;
  row.querySelector('.term-target').value = target;
  row.querySelector('.remove-term').addEventListener('click', () => {
    row.remove();
    saveGlossary();
  });
  for (const input of row.querySelectorAll('input')) input.addEventListener('input', scheduleGlossarySave);
  ui.rows.append(row);
  return row;
}

let glossaryTimer = null;
function scheduleGlossarySave() {
  clearTimeout(glossaryTimer);
  glossaryTimer = setTimeout(saveGlossary, 400);
}

function saveGlossary() {
  clearTimeout(glossaryTimer);
  const entries = [...ui.rows.children].map((row) => ({
    source: row.querySelector('.term-source').value,
    target: row.querySelector('.term-target').value,
  }));
  // 只儲存原文與譯詞都填好的列；未填完的列留在畫面上繼續編輯
  return save({ glossary: normalizeGlossary(entries) });
}

let savedTimer = null;
async function save(partial) {
  await saveSettings(partial);
  ui.saved.hidden = false;
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => { ui.saved.hidden = true; }, 1500);
}

// ---------------- 翻譯快取 ----------------
async function refreshCacheInfo() {
  const res = await chrome.runtime.sendMessage({ type: MSG.CACHE_INFO });
  ui.cacheInfo.textContent = `已保存 ${res?.entries ?? 0} 段譯文`;
  ui.clearCache.disabled = !res?.entries;
}

ui.clearCache.addEventListener('click', async () => {
  ui.clearCache.disabled = true;
  await chrome.runtime.sendMessage({ type: MSG.CLEAR_CACHE });
  await refreshCacheInfo();
});

refreshCacheInfo();
