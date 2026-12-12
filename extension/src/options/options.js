/**
 * UI 1.1.2 Options 設定頁
 *
 * FNR-009、UIR-005、UIR-006：選擇 LLM 服務、設定 API Key（及 API URL、模型名稱）並測試連線。
 * - Gemini：網址與模型固定，收進「進階設定」，使用者只需貼上 API Key（必填）。
 * - 自架伺服器／OpenAI 相容 API：API URL 與模型名稱必填，API Key 可留空。
 * - 每個服務分開保存網址、金鑰與模型，切換服務時欄位換成該服務自己的設定。
 * SFR-004：防止把 Gemini 金鑰或網址填到其他服務。
 * DIC-005：儲存時向使用者要求連線到該 LLM 伺服器的權限。
 */
import { MSG } from '../shared/messages.js';
import { PROVIDERS, getProvider } from '../shared/providers.js';
import { loadSettings, saveSettings, normalizeApiUrl, originPattern } from '../shared/settings.js';
import { looksLikeGoogleKey, isGoogleApiUrl } from '../shared/key-guard.js';

const $ = (id) => document.getElementById(id);
const ui = {
  form: $('form'),
  provider: $('provider'),
  keyField: $('key-field'),
  apiKey: $('api-key'),
  keyHint: $('key-hint'),
  endpoint: $('endpoint'),
  apiUrl: $('api-url'),
  model: $('model'),
  modelList: $('model-list'),
  toggleKey: $('toggle-key'),
  test: $('test'),
  result: $('result'),
};

for (const p of Object.values(PROVIDERS)) ui.provider.add(new Option(p.label, p.id));

const settings = await loadSettings();
const initial = getProvider(settings);
/** 各服務的設定（含尚未儲存的輸入），切換服務時用來保存與還原欄位 */
const profiles = structuredClone(settings.profiles ?? {});
// 舊版的「自訂（OpenAI 相容 API）」已併入自架伺服器：沿用目前使用中的網址、金鑰與模型
if (settings.provider === 'custom') {
  profiles.selfHosted = { apiUrl: settings.apiUrl, apiKey: settings.apiKey, model: settings.model };
}
delete profiles.custom;
// 舊版設定沒有 profiles：把目前的設定歸到目前的服務
profiles[initial.id] ??= { apiUrl: settings.apiUrl, apiKey: settings.apiKey, model: settings.model };

let shownProvider = initial;
ui.provider.value = initial.id;
fillFields(initial);

ui.provider.addEventListener('change', () => {
  profiles[shownProvider.id] = readFields(); // 先記住切換前輸入的內容
  shownProvider = currentProvider();
  fillFields(shownProvider);
  ui.modelList.replaceChildren();
  ui.result.hidden = true;
});

/** 以該服務保存的設定填入欄位，沒有保存過則用服務的預設值 */
function fillFields(p) {
  const saved = profiles[p.id] ?? {};
  ui.apiUrl.value = saved.apiUrl || p.apiUrl;
  ui.apiKey.value = saved.apiKey ?? '';
  ui.model.value = saved.model || p.model;
  applyLayout(p);
}

function readFields() {
  return { apiUrl: ui.apiUrl.value.trim(), apiKey: ui.apiKey.value.trim(), model: ui.model.value.trim() };
}

ui.toggleKey.addEventListener('click', () => {
  const show = ui.apiKey.type === 'password';
  ui.apiKey.type = show ? 'text' : 'password';
  ui.toggleKey.textContent = show ? '隱藏' : '顯示';
});

ui.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await save({ requireModel: true })) showResult(true, '已儲存');
});

ui.test.addEventListener('click', async () => {
  // 測試連線時模型可以先空著，連線成功後自動帶入第一個可用模型
  if (!(await save({ requireModel: false }))) return;
  ui.test.disabled = true;
  showResult(true, '測試中…');
  const res = await chrome.runtime.sendMessage({ type: MSG.TEST_CONNECTION });
  ui.test.disabled = false;
  if (!res?.ok) {
    showResult(false, `連線失敗：${res?.error ?? '未知錯誤'}`);
    return;
  }
  // Gemini 的模型 id 形如 models/gemini-…，去掉前綴方便閱讀
  const models = res.models.map((id) => id.replace(/^models\//, ''));
  ui.modelList.replaceChildren(...models.map((id) => new Option(id, id)));
  if (!ui.model.value && models.length > 0) {
    ui.model.value = models[0];
    profiles[currentProvider().id].model = ui.model.value;
    await saveSettings({ model: ui.model.value, profiles });
  }
  const found = models.includes(ui.model.value) ? '' : `\n注意：找不到模型「${ui.model.value}」，請確認名稱。`;
  const list = models.length <= 5 ? `：${models.join('、')}` : `（共 ${models.length} 個）`;
  showResult(!found, `連線成功。可用模型${list}${found}`);
});

function currentProvider() {
  return PROVIDERS[ui.provider.value];
}

/** 依服務調整版面：固定網址的服務把網址收進進階設定，其他服務展開並放在 API Key 前面 */
function applyLayout(p) {
  ui.keyHint.textContent = p.keyHint;
  ui.endpoint.classList.toggle('required', !p.fixedEndpoint);
  if (p.fixedEndpoint) {
    ui.endpoint.open = false;
    ui.keyField.after(ui.endpoint);
  } else {
    ui.endpoint.open = true;
    ui.keyField.before(ui.endpoint);
  }
}

/** 驗證欄位、要求連線權限並儲存。成功回傳 true。 */
async function save({ requireModel }) {
  const p = currentProvider();
  const apiKey = ui.apiKey.value.trim();
  // 固定網址的服務若進階設定被清空，退回預設值
  const apiUrl = normalizeApiUrl(ui.apiUrl.value) || p.apiUrl;
  const model = ui.model.value.trim() || p.model;

  if (p.requiresKey && !apiKey) {
    showResult(false, '請貼上 API Key');
    ui.apiKey.focus();
    return false;
  }
  if (!apiUrl) {
    showResult(false, '請輸入 API URL，例如 http://伺服器位址:埠號/v1');
    ui.apiUrl.focus();
    return false;
  }
  let pattern;
  try {
    pattern = originPattern(apiUrl);
  } catch {
    showResult(false, 'API URL 格式不正確，例如 http://伺服器位址:埠號/v1');
    ui.endpoint.open = true;
    ui.apiUrl.focus();
    return false;
  }
  if (requireModel && !model) {
    showResult(false, '請輸入模型名稱，或按「測試連線」自動帶入');
    ui.model.focus();
    return false;
  }
  // SFR-004 防呆：Gemini 的金鑰或網址不能用在其他服務
  if (!p.fixedEndpoint && isGoogleApiUrl(apiUrl)) {
    showResult(false, '這是 Google Gemini 的網址，請在「LLM 服務」改選 Google Gemini');
    ui.provider.focus();
    return false;
  }
  if (!p.fixedEndpoint && apiKey && looksLikeGoogleKey(apiKey)) {
    showResult(false, '這看起來是 Google Gemini 的 API Key，不能送到其他伺服器，否則可能外洩。'
      + '\n請清除 API Key，或在「LLM 服務」改選 Google Gemini。');
    ui.apiKey.focus();
    return false;
  }

  // 必須在按鈕事件中第一個 await 之前呼叫，瀏覽器才會顯示權限詢問
  const granted = await chrome.permissions.request({ origins: [pattern] });
  if (!granted) {
    showResult(false, '需要允許連線到這個伺服器，才能進行翻譯');
    return false;
  }
  ui.apiUrl.value = apiUrl;
  ui.model.value = model;
  profiles[p.id] = { apiUrl, apiKey, model };
  await saveSettings({ provider: p.id, apiUrl, apiKey, model, profiles });
  return true;
}

function showResult(ok, message) {
  ui.result.hidden = false;
  ui.result.className = `result ${ok ? 'ok' : 'fail'}`;
  ui.result.textContent = message;
}
