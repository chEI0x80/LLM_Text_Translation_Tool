/**
 * 除錯用：在 Chromium 中載入擴充功能，翻譯指定網址（捲動整頁），
 * 統計「標記為已翻譯，但內容仍是原文」的段落，並列出例子。
 *
 *   node scripts/debug-page.mjs <網址>
 *   node scripts/debug-page.mjs nature        （自動挑一篇 Nature 文章）
 */
import { chromium } from 'playwright';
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

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ltt-profile-')), {
  headless: true,
  channel: 'chromium',
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  viewport: { width: 1200, height: 900 },
  locale: 'en-US',
});
const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
const apiUrl = env.API_URL.replace(/\/+$/, '');
await sw.evaluate((s) => chrome.storage.local.set(s), {
  provider: apiUrl.includes('generativelanguage') ? 'gemini' : 'selfHosted',
  // .env 的 APIkey 是 Gemini 金鑰，只在連 Gemini 時送出
  apiUrl, apiKey: apiUrl.includes('generativelanguage') ? env.APIkey : '', model: env.MODEL, targetLang: 'zh-TW',
});

const page = await context.newPage();
let url = process.argv[2] ?? 'nature';
if (url === 'nature') {
  await page.goto('https://www.nature.com/nature/research-articles', { waitUntil: 'domcontentloaded' });
  url = await page.evaluate(() => document.querySelector('a[href*="/articles/s"]')?.href);
}
console.log('URL:', url);
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
await page.waitForTimeout(3000);

// 翻譯前記錄每個區塊的原文
const call = (fn, arg) => sw.evaluate(fn, arg);
const tabId = await call(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, page.url());
await call(async (id) => {
  await chrome.scripting.executeScript({ target: { tabId: id }, files: ['src/content/loader.js'] });
  await chrome.scripting.executeScript({ target: { tabId: id }, func: () => globalThis.__lttReady });
}, tabId);
await page.evaluate(() => {
  let i = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length === 0 || el.matches('p,li,h1,h2,h3,h4,td,th,a,span,div')) {
      el.dataset.dbgId = i++;
      el.dataset.dbgText = el.textContent.replace(/\s+/g, ' ').trim();
    }
  }
});
const send = (type, extra = {}) => call(([id, m]) => chrome.tabs.sendMessage(id, m), [tabId, { type, ...extra }]);
await send('ltt/translate-page', { targetLang: 'zh-TW' });

const settle = async () => {
  await page.waitForTimeout(600);
  let s = await send('ltt/get-status');
  while (s.state === 'translating') { await page.waitForTimeout(500); s = await send('ltt/get-status'); }
  return s;
};
const t0 = Date.now();
let status = await settle();
// 捲動整頁
const height = await page.evaluate(() => document.body.scrollHeight);
for (let y = 0; y < height; y += 800) {
  await page.evaluate((yy) => window.scrollTo(0, yy), y);
  status = await settle();
}
console.log(`完成 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`, status);

const report = await page.evaluate(() => {
  const blocks = [...document.querySelectorAll('[data-ltt-state="translated"]')];
  const han = /[一-鿿]/;
  const unchanged = blocks.filter((b) => !han.test(b.textContent) && /[a-z]{3}/i.test(b.textContent));
  return {
    translated: blocks.length,
    stillEnglish: unchanged.length,
    errors: document.querySelectorAll('[data-ltt-state="error"]').length,
    examples: unchanged.slice(0, 12).map((b) => `<${b.tagName}> ${b.textContent.trim().slice(0, 110)}`),
    goodExamples: blocks.filter((b) => han.test(b.textContent)).slice(0, 5).map((b) => b.textContent.trim().slice(0, 80)),
  };
});
console.log(JSON.stringify(report, null, 2));
await page.screenshot({ path: join(root, 'test-results', 'debug-page.png') });
await context.close();
