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
const server = createServer((_req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const pageUrl = `http://127.0.0.1:${server.address().port}/`;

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
  await sw.evaluate((s) => chrome.storage.local.set(s), {
    apiUrl: env.API_URL.replace(/\/+$/, ''), apiKey: env.APIkey, model: env.MODEL, targetLang: 'zh-TW',
  });

  const page = await context.newPage();
  await page.goto(pageUrl);
  const originalBody = await page.evaluate(() => document.body.innerHTML);

  // 模擬 Popup 的動作：注入 Content Script 並送出翻譯指令
  const call = (fn, arg) => sw.evaluate(fn, arg);
  const tabId = await call(async (url) => (await chrome.tabs.query({ url })).at(0).id, pageUrl);
  await call(async (id) => {
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['src/content/loader.js'] });
    await chrome.scripting.executeScript({ target: { tabId: id }, func: () => globalThis.__lttReady });
  }, tabId);
  const getStatus = () => call((id) => chrome.tabs.sendMessage(id, { type: 'ltt/get-status' }), tabId);

  const t0 = Date.now();
  await call((id) => chrome.tabs.sendMessage(id, { type: 'ltt/translate-page', targetLang: 'zh-TW' }), tabId);
  let status = await getStatus();
  while (status.state === 'translating') {
    if (Date.now() - t0 > 300_000) throw new Error('翻譯超過 5 分鐘');
    await page.waitForTimeout(1000);
    status = await getStatus();
  }
  console.log(`翻譯完成：${((Date.now() - t0) / 1000).toFixed(1)} 秒`, status);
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

  await call((id) => chrome.tabs.sendMessage(id, { type: 'ltt/restore-page' }), tabId);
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

  // 介面截圖
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 320, height: 300 });
  await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
  await popup.waitForTimeout(500);
  await popup.screenshot({ path: join(outDir, 'popup.png') });
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extId}/src/options/options.html`);
  await options.waitForTimeout(500);
  await options.screenshot({ path: join(outDir, 'options.png') });
} finally {
  await context.close();
  server.close();
}

console.log(failures === 0 ? '\n全部通過' : `\n${failures} 項失敗`);
process.exit(failures === 0 ? 0 : 1);
