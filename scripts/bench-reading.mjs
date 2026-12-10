/**
 * 模擬閱讀的速度測試：在 Chromium 中載入擴充功能翻譯網頁，模擬使用者一個畫面一個畫面往下讀：
 * 等畫面上的內文段落全部翻好，讀 READ_SECONDS 秒後往下捲一個畫面。
 * 記錄每個畫面「捲到後要等多久才全部翻好」，這就是讀者實際感受到的等待時間。
 *
 *   node scripts/bench-reading.mjs <網址|long> [擴充功能資料夾]
 *   環境變數：SCREENS（畫面數，預設 8）、READ_SECONDS（每個畫面閱讀秒數，預設 30）、
 *   PROVIDER=gemini（改用 Gemini 與 .env 的 APIkey，預設為 .env 的 API_URL）、
 *   JUMP=0.6（開始翻譯 5 秒後直接跳到頁面 60% 的位置，模擬使用者不看開頭的內容）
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
const SCREENS = Number(process.env.SCREENS ?? 8);
const READ_MS = Number(process.env.READ_SECONDS ?? 30) * 1000;
const MAX_WAIT_MS = 240_000;

const extDir = mkdtempSync(join(tmpdir(), 'ltt-ext-'));
cpSync(process.argv[3] ?? join(root, 'extension'), extDir, { recursive: true });
const manifest = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>'];
writeFileSync(join(extDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

// long：與端對端測試相同的 120 段長頁面
const topics = ['climate change', 'protein folding', 'quantum computing', 'ocean currents', 'vaccine research', 'urban planning'];
const longHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Long Article</title></head>
<body style="max-width:720px;margin:auto;font-family:sans-serif;line-height:1.6">
${Array.from({ length: 120 }, (_, i) => `${i % 4 === 0 ? `<h2>Section ${i / 4 + 1}</h2>` : ''}<p id="p${i}">Paragraph ${i + 1}: Recent studies on ${topics[i % topics.length]} have changed how scientists think about the problem.</p>`).join('\n')}
</body></html>`;
const server = createServer((_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(longHtml);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const target = process.argv[2] === 'long' ? `http://127.0.0.1:${server.address().port}/` : process.argv[2];

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ltt-profile-')), {
  headless: true,
  channel: 'chromium',
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  viewport: { width: 1200, height: 900 },
  locale: 'en-US',
});
try {
  const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const useGemini = process.env.PROVIDER === 'gemini';
  const apiUrl = useGemini ? 'https://generativelanguage.googleapis.com/v1beta/openai' : env.API_URL.replace(/\/+$/, '');
  const gemini = apiUrl.includes('generativelanguage');
  await sw.evaluate((s) => chrome.storage.local.set(s), {
    provider: gemini ? 'gemini' : 'selfHosted', apiUrl, apiKey: gemini ? env.APIkey : '', model: useGemini ? 'gemini-3.5-flash-lite' : env.MODEL, targetLang: 'zh-TW',
  });
  // 記錄每個 LLM 請求的段落數
  await sw.evaluate(() => {
    const realFetch = globalThis.fetch;
    globalThis.__sizes = [];
    globalThis.fetch = (url, init) => {
      try { globalThis.__sizes.push(JSON.parse(JSON.parse(init.body).messages[1].content).length); } catch { /* 其他請求 */ }
      return realFetch(url, init);
    };
  });

  const page = await context.newPage();
  await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForTimeout(3000);
  const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, page.url());
  await sw.evaluate(async (id) => {
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['src/content/loader.js'] });
    await chrome.scripting.executeScript({ target: { tabId: id }, func: () => globalThis.__lttReady });
  }, tabId);

  // 畫面上「內文段落」中還沒翻好的數量（段落、標題、清單項目，有 20 個字元以上的英文）
  const untranslatedInView = () => page.evaluate(() => {
    const h = window.innerHeight;
    let n = 0;
    for (const el of document.querySelectorAll('#mw-content-text p, body > p, body > h2')) {
      const r = el.getBoundingClientRect();
      if (r.height === 0 || r.bottom <= 0 || r.top >= h) continue;
      if (!/[A-Za-z]{3,}(?:\W+[A-Za-z]{3,}){3}/.test(el.textContent)) continue; // 至少 4 個英文單字
      if (el.closest('[data-ltt-state="translated"]') || el.querySelector('[data-ltt-state="translated"]')) continue;
      if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) continue;
      n++;
    }
    return n;
  });

  // 畫面上看得到的譯文（含產生中的）字數：有變化就代表讀者有新東西可看
  const shownInView = () => page.evaluate(() => {
    const h = window.innerHeight;
    let n = 0;
    for (const el of document.querySelectorAll('[data-ltt-state="translated"], [data-ltt-state="streaming"]')) {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 0 && r.top < h) n += el.textContent.length;
    }
    return n;
  });

  const t0 = Date.now();
  await sw.evaluate(([id]) => chrome.tabs.sendMessage(id, { type: 'ltt/translate-page', targetLang: 'zh-TW' }), [tabId]);
  if (process.env.JUMP) {
    await page.waitForTimeout(5000);
    await page.evaluate((f) => window.scrollTo(0, document.body.scrollHeight * f), Number(process.env.JUMP));
  }
  const waits = [];
  let worstGap = 0;
  let worstVisibleGap = 0;
  for (let s = 0; s < SCREENS; s++) {
    const arrived = Date.now();
    let left = await untranslatedInView();
    // 畫面上有段落還沒翻好時，記錄新譯文出現的間隔（讀者看完已翻好的部分後要等多久）
    let lastProgress = arrived;
    let firstShown = null;
    let chars = await shownInView();
    let lastVisible = arrived;
    let firstVisible = null;
    while (left > 0 && Date.now() - arrived < MAX_WAIT_MS) {
      await page.waitForTimeout(250);
      const c = await shownInView();
      if (c !== chars) {
        const t = Date.now();
        if (firstVisible === null) firstVisible = (t - arrived) / 1000;
        else worstVisibleGap = Math.max(worstVisibleGap, (t - lastVisible) / 1000);
        lastVisible = t;
        chars = c;
      }
      const now = await untranslatedInView();
      if (now < left) {
        const t = Date.now();
        if (firstShown === null) firstShown = (t - arrived) / 1000;
        else worstGap = Math.max(worstGap, (t - lastProgress) / 1000);
        lastProgress = t;
      }
      left = now;
    }
    const wait = (Date.now() - arrived) / 1000;
    waits.push(wait);
    const first = (firstShown === null ? '' : `，第一段 ${firstShown.toFixed(1)} 秒`)
      + (firstVisible === null ? '' : `，畫面第一次有變化 ${firstVisible.toFixed(1)} 秒`);
    console.log(`畫面 ${s + 1}：等待 ${wait.toFixed(1)} 秒${first}${left > 0 ? `（逾時，仍有 ${left} 段）` : ''}（開始後 ${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
    if (s === SCREENS - 1) break;
    await page.waitForTimeout(READ_MS);
    await page.evaluate(() => window.scrollBy(0, window.innerHeight * 0.9));
  }
  const sizes = await sw.evaluate(() => globalThis.__sizes);
  const total = waits.reduce((a, b) => a + b, 0);
  console.log(`總等待 ${total.toFixed(1)} 秒；第一個畫面 ${waits[0].toFixed(1)} 秒；之後平均 ${(waits.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, waits.length - 1)).toFixed(1)} 秒、最長 ${Math.max(...waits.slice(1)).toFixed(1)} 秒；畫面上新譯文出現的最長間隔 ${worstGap.toFixed(1)} 秒`);
  console.log(`等待中的畫面：畫面上譯文沒有任何變化的最長間隔 ${worstVisibleGap.toFixed(1)} 秒`);
  console.log(`LLM 請求 ${sizes.length} 個，段落數：${sizes.join(', ')}`);
} finally {
  await context.close();
  server.close();
}
