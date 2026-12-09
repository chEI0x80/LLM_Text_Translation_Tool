/**
 * UI 1.1.2 Options 設定頁
 *
 * FNR-009、UIR-005、UIR-006：選擇 LLM 服務、設定 API URL、API Key、模型名稱並測試連線。
 * 選擇 Gemini 時自動帶入網址與模型，使用者只需貼上 API Key。
 * DIC-005：儲存時向使用者要求連線到該 LLM 伺服器的權限。
 */
import { MSG } from '../shared/messages.js';
import { PROVIDERS, getProvider } from '../shared/providers.js';
import { loadSettings, saveSettings, normalizeApiUrl, originPattern } from '../shared/settings.js';

const $ = (id) => document.getElementById(id);
const ui = {
  form: $('form'),
  provider: $('provider'),
  apiUrl: $('api-url'),
  apiKey: $('api-key'),
  keyHint: $('key-hint'),
  model: $('model'),
  modelList: $('model-list'),
  toggleKey: $('toggle-key'),
  test: $('test'),
  result: $('result'),
};

for (const p of Object.values(PROVIDERS)) ui.provider.add(new Option(p.label, p.id));

const settings = await loadSettings();
const provider = getProvider(settings);
ui.provider.value = provider.id;
ui.apiUrl.value = settings.apiUrl || provider.apiUrl;
ui.apiKey.value = settings.apiKey;
ui.model.value = settings.model || provider.model;
ui.keyHint.textContent = provider.keyHint;

ui.provider.addEventListener('change', () => {
  const p = PROVIDERS[ui.provider.value];
  ui.apiUrl.value = p.apiUrl;
  ui.model.value = p.model;
  ui.keyHint.textContent = p.keyHint;
  ui.modelList.replaceChildren();
  ui.result.hidden = true;
});

ui.toggleKey.addEventListener('click', () => {
  const show = ui.apiKey.type === 'password';
  ui.apiKey.type = show ? 'text' : 'password';
  ui.toggleKey.textContent = show ? '隱藏' : '顯示';
});

ui.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await save()) showResult(true, '已儲存');
});

ui.test.addEventListener('click', async () => {
  if (!(await save())) return;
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
    await saveSettings({ model: ui.model.value });
  }
  const found = models.includes(ui.model.value) ? '' : `\n注意：找不到模型「${ui.model.value}」，請確認名稱。`;
  const list = models.length <= 5 ? `：${models.join('、')}` : `（共 ${models.length} 個）`;
  showResult(!found, `連線成功。可用模型${list}${found}`);
});

/** 驗證欄位、要求連線權限並儲存。成功回傳 true。 */
async function save() {
  const apiUrl = normalizeApiUrl(ui.apiUrl.value);
  let pattern;
  try {
    pattern = originPattern(apiUrl);
  } catch {
    showResult(false, 'API URL 格式不正確，例如 http://example.com:8080/v1');
    return false;
  }
  // 必須在按鈕事件中第一個 await 之前呼叫，瀏覽器才會顯示權限詢問
  const granted = await chrome.permissions.request({ origins: [pattern] });
  if (!granted) {
    showResult(false, '需要允許連線到這個伺服器，才能進行翻譯');
    return false;
  }
  ui.apiUrl.value = apiUrl;
  await saveSettings({
    provider: ui.provider.value,
    apiUrl,
    apiKey: ui.apiKey.value.trim(),
    model: ui.model.value.trim(),
  });
  return true;
}

function showResult(ok, message) {
  ui.result.hidden = false;
  ui.result.className = `result ${ok ? 'ok' : 'fail'}`;
  ui.result.textContent = message;
}
