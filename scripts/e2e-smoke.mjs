/**
 * 端對端冒煙測試：在 Playwright 的 Chromium 中載入擴充功能，
 * 用 .env 中的真實 LLM 伺服器翻譯 tests/fixtures/sample.html，再還原。
 *
 *   node scripts/e2e-smoke.mjs
 *
 * 自動化測試無法點擊權限詢問視窗，所以會把擴充功能複製到暫存資料夾，
 * 並在 manifest 中直接加上測試用的 host_permissions。
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, 'test-results');
mkdirSync(outDir, { recursive: true });

const env = Object.fromEntries(
  readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/).filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);

// 1. 準備測試用擴充功能
const extDir = mkdtempSync(join(tmpdir(), 'ltt-ext-'));
cpSync(join(root, 'extension'), extDir, { recursive: true });
const manifest = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>'];
writeFileSync(join(extDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

// 2. 本機網頁伺服器
const html = readFileSync(join(root, 'tests/fixtures/sample.html'));
// 長頁面：120 段，用來驗證只翻譯畫面附近的段落（FNR-010）
const topics = ['climate change', 'protein folding', 'quantum computing', 'ocean currents', 'vaccine research', 'urban planning'];
const longHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Long Article</title></head>
<body style="max-width:720px;margin:auto;font-family:sans-serif;line-height:1.6">
${Array.from({ length: 120 }, (_, i) => `<p id="p${i}">Paragraph ${i + 1}: Recent studies on ${topics[i % topics.length]} have changed how scientists think about the problem.</p>`).join('\n')}
</body></html>`;
const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(req.url.startsWith('/long') ? longHtml : html);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const pageUrl = `http://127.0.0.1:${server.address().port}/`;
const longUrl = `${pageUrl}long`;

// 3. 啟動瀏覽器
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ltt-profile-')), {
  headless: true,
  channel: 'chromium', // 新版無視窗模式才支援擴充功能
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  viewport: { width: 900, height: 1000 },
});
const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures++; };

try {
  const apiUrl = env.API_URL.replace(/\/+$/, '');
  await sw.evaluate((s) => chrome.storage.local.set(s), {
    provider: apiUrl.includes('generativelanguage.googleapis.com') ? 'gemini' : 'selfHosted',
    // .env 的 APIkey 是 Gemini 金鑰，只在連 Gemini 時送出
    apiUrl, apiKey: apiUrl.includes('generativelanguage.googleapis.com') ? env.APIkey : '', model: env.MODEL, targetLang: 'zh-TW',
  });

  const call = (fn, arg) => sw.evaluate(fn, arg);

  /** 開啟網頁並模擬 Popup 的動作：注入 Content Script，回傳控制函式 */
  async function openAndInject(url) {
    const page = await context.newPage();
    await page.goto(url);
    await page.bringToFront();
    const tabId = await call(async (u) => (await chrome.tabs.query({ url: u })).at(0).id, url);
    await call(async (id) => {
      await chrome.scripting.executeScript({ target: { tabId: id }, files: ['src/content/loader.js'] });
      await chrome.scripting.executeScript({ target: { tabId: id }, func: () => globalThis.__lttReady });
    }, tabId);
    const send = (type, extra = {}) => call(([id, msg]) => chrome.tabs.sendMessage(id, msg), [tabId, { type, ...extra }]);
    /** 等到沒有翻譯中的段落（頁面監聽器有 150ms 的合併等待，所以先等一下） */
    const settle = async () => {
      const t0 = Date.now();
      await page.waitForTimeout(500);
      let status = await send('ltt/get-status');
      while (status.state === 'translating') {
        if (Date.now() - t0 > 300_000) throw new Error('翻譯超過 5 分鐘');
        await page.waitForTimeout(300);
        status = await send('ltt/get-status');
      }
      return { status, seconds: ((Date.now() - t0) / 1000).toFixed(1) };
    };
    return { page, send, settle };
  }

  // ---- 測試頁：翻譯品質與結構保留 ----
  const { page, send, settle } = await openAndInject(pageUrl);
  const originalBody = await page.evaluate(() => document.body.innerHTML);
  await send('ltt/translate-page', { targetLang: 'zh-TW' });
  const { status, seconds } = await settle();
  console.log(`測試頁翻譯完成：${seconds} 秒`, status);
  await page.screenshot({ path: join(outDir, 'translated.png'), fullPage: true });

  const after = await page.evaluate(() => ({
    h1: document.querySelector('h1').textContent,
    link: document.getElementById('docs-link')?.outerHTML ?? document.querySelector('a[href*="developer.chrome.com"]')?.outerHTML,
    code: document.querySelector('p code')?.textContent,
    pre: document.getElementById('code-block').textContent,
    textarea: document.getElementById('comment').value,
    translatedCount: document.querySelectorAll('[data-ltt-state="translated"]').length,
  }));
  console.log(after);
  check(status.state === 'translated' && status.failed === 0, 'FNR-001 整頁翻譯完成且沒有失敗段落');
  check(/[一-鿿]/.test(after.h1), 'FNR-004 標題已覆蓋為中文');
  check(after.link?.includes('href="https://developer.chrome.com/docs/extensions"'), 'FNR-004 連結 href 保留');
  check(after.code === 'npm install', 'FNR-003 行內程式碼未被翻譯');
  check(after.pre.includes('console.log("Hello world")'), 'FNR-002 程式碼區塊未被翻譯');
  check(after.textarea === 'Write your comment here', 'SFR-002 表單欄位未被翻譯');

  await send('ltt/restore-page');
  // 截整頁圖時 Chromium 會在 textarea 加上空的 style=""，與本系統無關，比對前移除
  const restoredBody = (await page.evaluate(() => document.body.innerHTML)).replaceAll(' style=""', '');
  if (restoredBody !== originalBody) {
    const i = [...originalBody].findIndex((c, k) => c !== restoredBody[k]);
    console.log('原本：', JSON.stringify(originalBody.slice(i - 60, i + 60)));
    console.log('還原：', JSON.stringify(restoredBody.slice(i - 60, i + 60)));
  }
  check(restoredBody === originalBody, 'FNR-005 還原後內容與原本完全一致');
  await page.click('#like');
  check(await page.evaluate(() => window.likes) === 1, 'RLR-004 還原後按鈕的事件仍有效');

  // ---- 長頁面：只翻譯畫面附近，捲動後再翻（FNR-010） ----
  const long = await openAndInject(longUrl);
  await long.send('ltt/translate-page', { targetLang: 'zh-TW' });
  const first = await long.settle();
  const stateOf = (id) => long.page.evaluate((i) => document.getElementById(i).getAttribute('data-ltt-state'), id);
  console.log(`長頁面第一個畫面：${first.seconds} 秒`, first.status);
  check(first.status.state === 'translated' && first.status.failed === 0, 'FNR-010 畫面附近的段落翻譯完成且沒有失敗');
  check(await stateOf('p0') === 'translated', 'FNR-010 第一段已翻譯');
  check(await stateOf('p119') === null && first.status.done < first.status.total, 'FNR-010 遠離畫面的最後一段尚未翻譯');

  await long.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const second = await long.settle();
  console.log(`捲動到底部後：${second.seconds} 秒`, second.status);
  check(await stateOf('p119') === 'translated', 'FNR-010 捲動到底部後最後一段已翻譯');
  check(second.status.failed === 0, 'FNR-010 捲動後翻譯沒有失敗段落');
  await long.page.screenshot({ path: join(outDir, 'long-bottom.png') });

  // 介面截圖
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 320, height: 300 });
  await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
  await popup.waitForTimeout(500);
  await popup.screenshot({ path: join(outDir, 'popup.png') });
  // ---- 設定頁（UIR-005） ----
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extId}/src/options/options.html`);
  await options.waitForTimeout(500);
  const result = async () => (await options.textContent('#result')).trim();
  const storedKey = () => sw.evaluate(async () => (await chrome.storage.local.get('apiKey')).apiKey);
  await options.screenshot({ path: join(outDir, 'options-current.png') });
  const startProvider = await options.inputValue('#provider');
  const startUrl = await options.inputValue('#api-url');
  const savedKey = await storedKey();
  const FAKE_GEMINI_KEY = 'AQ.fake-gemini-key-for-e2e-test-0123456789';

  await options.selectOption('#provider', 'gemini');
  check(!(await options.isVisible('#api-url')) && await options.isVisible('#api-key'),
    'UIR-005 選 Gemini 時只顯示 API Key，API URL 收進進階設定');
  await options.fill('#api-key', '');
  await options.click('#save');
  check(await result() === '請貼上 API Key' && await storedKey() === savedKey,
    'UIR-005 Gemini 沒填 API Key 時不能儲存');

  // 切換服務時金鑰不會跟著帶過去，切回來時還原（SFR-004）
  await options.fill('#api-key', FAKE_GEMINI_KEY);
  await options.screenshot({ path: join(outDir, 'options-gemini.png') });
  await options.selectOption('#provider', startProvider);
  check(await options.inputValue('#api-key') === '' && await options.inputValue('#api-url') === startUrl,
    'SFR-004 從 Gemini 切到原本的服務時，金鑰欄位不帶入 Gemini 金鑰，網址還原為該服務的設定');
  await options.selectOption('#provider', 'gemini');
  check(await options.inputValue('#api-key') === FAKE_GEMINI_KEY, 'SFR-004 切回 Gemini 時還原剛才輸入的金鑰');

  // 防呆：Gemini 金鑰填到自架伺服器
  await options.selectOption('#provider', 'selfHosted');
  await options.fill('#api-url', 'http://my-server.example:16705/v1');
  await options.fill('#model', 'delta');
  await options.fill('#api-key', FAKE_GEMINI_KEY);
  await options.click('#save');
  check((await result()).includes('Google Gemini 的 API Key') && await storedKey() === savedKey,
    'SFR-004 自架伺服器填入 Gemini 金鑰時擋下，不儲存');
  await options.screenshot({ path: join(outDir, 'options-key-guard.png') });

  // 防呆：Gemini 網址填到自架伺服器
  await options.fill('#api-key', '');
  await options.fill('#api-url', 'https://generativelanguage.googleapis.com/v1beta/openai');
  await options.click('#save');
  check((await result()).includes('改選 Google Gemini'), 'SFR-004 自架伺服器填入 Gemini 網址時提示改選 Gemini');

  await options.selectOption('#provider', 'custom');
  check(await options.isVisible('#api-url') && await options.inputValue('#api-url') === '',
    'UIR-005 選自訂服務時顯示空白的 API URL 欄位');
  await options.click('#save');
  check((await result()).startsWith('請輸入 API URL'), 'UIR-005 沒填 API URL 時不能儲存');
} finally {
  await context.close();
  server.close();
}

console.log(failures === 0 ? '\n全部通過' : `\n${failures} 項失敗`);
process.exit(failures === 0 ? 0 : 1);
