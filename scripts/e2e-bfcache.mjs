/**
 * 端對端測試：翻譯途中按上一頁／下一頁（頁面進入 back/forward cache），回來後應繼續翻譯、沒有失敗段落。
 *
 *   node scripts/e2e-bfcache.mjs
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const env = Object.fromEntries(
  readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/).filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);
const extDir = mkdtempSync(join(tmpdir(), 'ltt-ext-'));
cpSync(join(root, 'extension'), extDir, { recursive: true });
const manifest = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>'];
writeFileSync(join(extDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

const article = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>A</title></head><body>
${Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i + 1}: Researchers keep learning new things about the deep ocean and its currents.</p>`).join('\n')}
<a id="next" href="/other">Next page</a></body></html>`;
const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(req.url.startsWith('/other') ? '<!DOCTYPE html><html><body><p>Other page</p></body></html>' : article);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ltt-profile-')), {
  headless: true,
  channel: 'chromium',
  ignoreDefaultArgs: ['--disable-back-forward-cache'], // Playwright 預設關閉上一頁快取，這裡要打開
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
});
let failed = true;
try {
  const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const apiUrl = env.API_URL.replace(/\/+$/, '');
  const gemini = apiUrl.includes('generativelanguage.googleapis.com');
  await sw.evaluate((s) => chrome.storage.local.set(s), {
    provider: gemini ? 'gemini' : 'selfHosted', apiUrl, apiKey: gemini ? env.APIkey : '', model: env.MODEL, targetLang: 'zh-TW',
  });

  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({ url: u })).at(0).id, url);
  await sw.evaluate(async (id) => {
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['src/content/loader.js'] });
    await chrome.scripting.executeScript({ target: { tabId: id }, func: () => globalThis.__lttReady });
  }, tabId);
  const send = (msg) => sw.evaluate(([id, m]) => chrome.tabs.sendMessage(id, m), [tabId, msg]);

  // 開始翻譯，譯文還沒回來就離開這頁
  await send({ type: 'ltt/translate-page', targetLang: 'zh-TW' });
  await page.waitForTimeout(3000);
  console.log('離開前：', await send({ type: 'ltt/get-status' }));
  await page.evaluate(() => { window.__marker = 'still-here'; });
  await page.click('#next');
  await page.waitForTimeout(3000);
  // 從上一頁快取恢復時不會觸發 load 事件
  await page.goBack({ waitUntil: 'commit' });
  await page.waitForTimeout(1000);
  const fromCache = await page.evaluate(() => window.__marker === 'still-here');
  console.log('從上一頁快取回來：', fromCache);

  let status;
  for (let i = 0; i < 300; i++) {
    await page.waitForTimeout(1000);
    status = await send({ type: 'ltt/get-status' });
    if (status.state !== 'translating') break;
  }
  console.log('回來後：', status);
  console.log('頁面錯誤：', errors);
  failed = !(fromCache && status.state === 'translated' && status.failed === 0 && errors.length === 0);
  console.log(failed ? 'FAIL  回到頁面後沒有完成翻譯' : 'PASS  翻譯途中按上一頁，回來後繼續翻譯且沒有失敗段落');
} finally {
  await context.close();
  server.close();
}
process.exit(failed ? 1 : 0);
