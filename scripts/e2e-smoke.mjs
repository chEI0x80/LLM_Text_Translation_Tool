/**
 * 端對端冒煙測試：在 Playwright 的 Chromium 中載入擴充功能，
 * 用 .env 中的真實 LLM 伺服器翻譯 tests/fixtures/sample.html，再還原。
 *
 *   node scripts/e2e-smoke.mjs
 *   E2E_SKIP_LONG=1 node scripts/e2e-smoke.mjs   # 略過 120 段長頁面（較快）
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
// E2E_EXT_SRC：改用其他版本的擴充功能資料夾（用來比較修改前後）
cpSync(process.env.E2E_EXT_SRC || join(root, 'extension'), extDir, { recursive: true });
const manifest = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>'];
writeFileSync(join(extDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

// 2. 本機網頁伺服器
const html = readFileSync(join(root, 'tests/fixtures/sample.html'));
// 長頁面：120 段，每 4 段前有一個短標題（像一般文章），用來驗證只翻譯畫面附近的段落（FNR-010）
// 與捲動時零碎段落的合併（FNR-007）
const topics = ['climate change', 'protein folding', 'quantum computing', 'ocean currents', 'vaccine research', 'urban planning'];
const longHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Long Article</title></head>
<body style="max-width:720px;margin:auto;font-family:sans-serif;line-height:1.6">
${Array.from({ length: 120 }, (_, i) => `${i % 4 === 0 ? `<h2>Section ${i / 4 + 1}</h2>` : ''}<p id="p${i}">Paragraph ${i + 1}: Recent studies on ${topics[i % topics.length]} have changed how scientists think about the problem.</p>`).join('\n')}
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
  // 記錄 Background 送給 LLM 的文字，用來確認快取命中的段落不再送出
  await call(() => {
    const realFetch = globalThis.fetch;
    globalThis.__lttSent = [];
    globalThis.__lttCancelled = []; // 被取消的請求中的文字（使用者捲到別處、切換分頁，D26）
    globalThis.fetch = (url, init) => {
      let texts = [];
      try { texts = JSON.parse(JSON.parse(init.body).messages[1].content); } catch { /* /models */ }
      if (texts.length > 0) globalThis.__lttSent.push(texts);
      init?.signal?.addEventListener('abort', () => { globalThis.__lttCancelled.push(texts); });
      return realFetch(url, init);
    };
  });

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
      let first = status.done > 0 ? Date.now() : null; // PER-001：第一批譯文出現的時間
      // 相鄰兩次有新譯文出現的最長間隔：代表讀者最久要等多久才看到下一段
      let lastProgress = first;
      let maxGap = 0;
      let done = status.done;
      // 畫面上看得到的譯文（含產生中的）字數：有變化就代表讀者有新東西可看
      const shownChars = () => page.evaluate(() => [...document.querySelectorAll('[data-ltt-state="translated"], [data-ltt-state="streaming"]')]
        .reduce((n, el) => n + el.textContent.length, 0));
      let chars = await shownChars();
      let firstVisible = chars > 0 ? Date.now() : null;
      let lastVisible = firstVisible;
      let maxVisibleGap = 0;
      while (status.state === 'translating') {
        if (Date.now() - t0 > 900_000) throw new Error('翻譯超過 15 分鐘');
        await page.waitForTimeout(300);
        status = await send('ltt/get-status');
        const now = Date.now();
        if (status.done > done) {
          if (first === null) first = now;
          else maxGap = Math.max(maxGap, now - lastProgress);
          lastProgress = now;
          done = status.done;
        }
        const c = await shownChars();
        if (c !== chars) {
          if (firstVisible === null) firstVisible = now;
          else maxVisibleGap = Math.max(maxVisibleGap, now - lastVisible);
          lastVisible = now;
          chars = c;
        }
      }
      const secs = (t) => ((t - t0) / 1000).toFixed(1);
      return {
        status,
        seconds: secs(Date.now()),
        firstSeconds: first === null ? null : secs(first),
        maxGapSeconds: (maxGap / 1000).toFixed(1),
        firstVisibleSeconds: firstVisible === null ? null : secs(firstVisible),
        maxVisibleGapSeconds: (maxVisibleGap / 1000).toFixed(1),
      };
    };
    return { page, send, settle };
  }

  // ---- 測試頁：翻譯品質與結構保留 ----
  const { page, send, settle } = await openAndInject(pageUrl);
  const originalBody = await page.evaluate(() => document.body.innerHTML);
  await send('ltt/translate-page', { targetLang: 'zh-TW' });
  const { status, seconds, firstSeconds, maxGapSeconds, firstVisibleSeconds, maxVisibleGapSeconds } = await settle();
  console.log(`測試頁翻譯完成：${seconds} 秒（第一段譯文 ${firstSeconds} 秒，之後最長間隔 ${maxGapSeconds} 秒；`
    + `畫面第一次出現譯文 ${firstVisibleSeconds} 秒，畫面沒有變化的最長間隔 ${maxVisibleGapSeconds} 秒）`, status);
  await page.screenshot({ path: join(outDir, 'translated.png'), fullPage: true });

  const after = await page.evaluate(() => ({
    h1: document.querySelector('h1').textContent,
    link: document.getElementById('docs-link')?.outerHTML ?? document.querySelector('a[href*="developer.chrome.com"]')?.outerHTML,
    code: document.querySelector('p code')?.textContent,
    pre: document.getElementById('code-block').textContent,
    textarea: document.getElementById('comment').value,
    like: document.getElementById('like').textContent,
    mixed: document.getElementById('mixed').textContent,
    placeholder: document.getElementById('q').getAttribute('placeholder'),
    query: document.getElementById('q').value,
    submit: document.getElementById('go').value,
    translatedCount: document.querySelectorAll('[data-ltt-state="translated"]').length,
    // 譯文與原文相同的段落（LLM 沒有翻譯）不會寫入快取
    untranslated: [...document.querySelectorAll('[data-ltt-state="translated"]')]
      // 表單元素翻譯的是屬性（按鈕標籤、提示文字），不是 textContent
      .map((el) => (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'
        ? (el.tagName === 'INPUT' && el.type !== 'text' && el.type !== 'search' ? el.value : el.placeholder)
        : el.textContent).trim())
      .filter((t) => !/[一-鿿]/.test(t)),
  }));
  console.log(after);
  check(status.state === 'translated' && status.failed === 0, 'FNR-001 整頁翻譯完成且沒有失敗段落');
  check(/[一-鿿]/.test(after.h1), 'FNR-004 標題已覆蓋為中文');
  check(after.link?.includes('href="https://developer.chrome.com/docs/extensions"'), 'FNR-004 連結 href 保留');
  check(after.code === 'npm install', 'FNR-003 行內程式碼未被翻譯');
  check(after.pre.includes('console.log("Hello world")'), 'FNR-002 程式碼區塊未被翻譯');
  check(after.textarea === 'Write your comment here' && after.query === '', 'SFR-002 表單欄位內容未被翻譯');
  const han = /[一-鿿]/;
  check(han.test(after.like) && han.test(after.submit), 'FNR-002 按鈕文字與送出按鈕標籤已翻譯');
  check(han.test(after.placeholder), 'FNR-002 輸入框提示文字已翻譯');
  check(!/Need more help|Thanks for reading/.test(after.mixed), 'FNR-002 散落在區塊之間的文字已翻譯');
  check(after.untranslated.length === 0, `FNR-008 沒有整句留下英文的段落（${after.untranslated.length} 段）`);
  await page.click('#like');
  check(await page.evaluate(() => window.likes) === 1, 'RLR-004 翻譯期間段落中的按鈕仍可使用');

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
  check(await page.evaluate(() => window.likes) === 2, 'RLR-004 還原後按鈕的事件仍有效');

  // ---- 翻譯快取：再翻一次（FNR-011、PER-003） ----
  // 上次譯文與原文相同的段落不會快取（可能是 LLM 沒有翻譯），會重新送出；其餘段落應直接使用快取
  const sentBefore = await call(() => globalThis.__lttSent.length);
  await send('ltt/translate-page', { targetLang: 'zh-TW' });
  await page.waitForTimeout(500);
  const halfSecond = await send('ltt/get-status');
  const { status: cachedStatus } = await settle();
  const sentAgain = (await call((n) => globalThis.__lttSent.slice(n), sentBefore)).flat()
    .map((t) => t.replace(/<\/?\d+\/?>/g, '').trim());
  console.log(`使用快取再次翻譯：0.5 秒時已顯示 ${halfSecond.done} / ${halfSecond.total} 段；重新送出的段落：`, sentAgain);
  check(cachedStatus.state === 'translated' && cachedStatus.failed === 0
    && sentAgain.length < cachedStatus.total && sentAgain.every((t) => after.untranslated.includes(t)),
    `FNR-011 再次翻譯時使用快取，只重新送出上次未翻譯的段落（${sentAgain.length} 段）`);
  check(halfSecond.done >= halfSecond.total - sentAgain.length,
    `PER-003 快取命中的段落 0.5 秒內全部顯示（${halfSecond.done} 段）`);

  // ---- 動態載入的內容（FNR-012、STR-004） ----
  await page.click('#load-more');
  await page.waitForTimeout(800); // 偵測新內容有 400 ms 的合併等待
  await settle();
  const loadedState = await page.evaluate(() => {
    const p = document.querySelector('.loaded-comment');
    return { state: p.getAttribute('data-ltt-state'), text: p.textContent };
  });
  console.log('動態載入的段落：', loadedState);
  check(loadedState.state === 'translated' && /[一-鿿]/.test(loadedState.text), 'FNR-012 翻譯模式中動態載入的段落自動翻譯');

  // ---- 滑鼠停留顯示原文（FNR-013） ----
  await page.hover('h1');
  await page.waitForTimeout(900);
  const tip = await page.evaluate(() => {
    const host = document.querySelector('[data-ltt-ui="original"]');
    return host && host.style.display !== 'none' ? host.shadowRoot.textContent : null;
  });
  await page.screenshot({ path: join(outDir, 'hover-original.png') });
  check(tip?.includes('Getting Started with Browser Extensions'), 'FNR-013 滑鼠停在譯文上時顯示原文');
  await page.mouse.move(5, 990);

  // ---- 選取文字翻譯（FNR-017）：右鍵選單無法自動點選，改由 Background 送出選單點選後的訊息 ----
  await send('ltt/restore-page');
  await page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('ul li'));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await send('ltt/show-selection', { targetLang: 'zh-TW', text: '' });
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-ltt-ui="selection"]')?.shadowRoot.querySelector('.content');
    return c && !c.classList.contains('loading');
  }, null, { timeout: 120_000 });
  const bubble = await page.evaluate(() => {
    const c = document.querySelector('[data-ltt-ui="selection"]').shadowRoot.querySelector('.content');
    return { kind: c.className, text: c.textContent };
  });
  console.log('選取文字翻譯：', bubble);
  await page.screenshot({ path: join(outDir, 'selection.png') });
  check(bubble.kind.includes('result') && /[一-鿿]/.test(bubble.text), 'FNR-017 選取文字後顯示翻譯結果');
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => !document.querySelector('[data-ltt-ui="selection"]')), 'FNR-017 按 Esc 關閉翻譯結果');

  // ---- 長頁面：只翻譯畫面附近，捲動後再翻（FNR-010） ----
  if (!process.env.E2E_SKIP_LONG) {
  const long = await openAndInject(longUrl);
  const longStart = await call(() => globalThis.__lttSent.length);
  await long.send('ltt/translate-page', { targetLang: 'zh-TW' });
  const first = await long.settle();
  const stateOf = (id) => long.page.evaluate((i) => document.getElementById(i).getAttribute('data-ltt-state'), id);
  const firstSizes = await call(() => globalThis.__lttSent.map((texts) => texts.length));
  console.log(`長頁面第一個畫面：${first.seconds} 秒（第一段譯文 ${first.firstSeconds} 秒，之後最長間隔 ${first.maxGapSeconds} 秒；`
    + `畫面第一次出現譯文 ${first.firstVisibleSeconds} 秒，畫面沒有變化的最長間隔 ${first.maxVisibleGapSeconds} 秒）；`
    + `至此所有 LLM 請求的段落數：${firstSizes.join(', ')}`, first.status);
  check(first.status.state === 'translated' && first.status.failed === 0, 'FNR-010 畫面附近的段落翻譯完成且沒有失敗');
  check(await stateOf('p0') === 'translated', 'FNR-010 第一段已翻譯');
  check(await stateOf('p119') === null && first.status.done < first.status.total, 'FNR-010 遠離畫面的最後一段尚未翻譯');

  // 像讀者一樣逐步往下捲動，捲動途中會陸續有零碎段落（例如只有一個標題）進入畫面
  const sentBefore = await call(() => globalThis.__lttSent.length);
  await long.page.evaluate(async () => {
    while (window.scrollY + window.innerHeight < document.body.scrollHeight - 2) {
      window.scrollBy(0, 150);
      await new Promise((r) => setTimeout(r, 250));
    }
  });
  const second = await long.settle();
  const sizes = await call((n) => globalThis.__lttSent.slice(n).map((texts) => texts.length), sentBefore);
  console.log(`捲動到底部後：${second.seconds} 秒；捲動期間 ${sizes.length} 個 LLM 請求，每個請求的段落數：${sizes.join(', ')}`, second.status);
  // 段落只有在請求被取消（例如使用者已經遠遠捲過）後才會重送，其他情況重複送出代表伺服器做了白工
  const longRequests = await call((n) => globalThis.__lttSent.slice(n), longStart);
  const cancelled = await call(() => globalThis.__lttCancelled);
  const cancelledTexts = new Set(cancelled.flat());
  const seenTexts = new Set();
  const resent = [];
  const scrollStart = sentBefore - longStart;
  const firstTime = []; // 捲動期間第一次送出的段落數（取消後重送的零碎段落不算）
  longRequests.forEach((texts, i) => {
    const fresh = texts.filter((t) => !seenTexts.has(t));
    resent.push(...texts.filter((t) => seenTexts.has(t)));
    if (i >= scrollStart && fresh.length > 0) firstTime.push(fresh.length);
    texts.forEach((t) => seenTexts.add(t));
  });
  console.log(`長頁面共送出 ${longRequests.flat().length} 段；取消的請求 ${cancelled.length} 個，取消後重送 ${resent.length} 段`);
  check(resent.every((t) => cancelledTexts.has(t)), 'PER-001 除了被取消的請求，沒有段落被重複送出翻譯');
  // 開始捲動時與捲到底時，伺服器閒置，最先與最後進入畫面的零碎段落會立即送出（等著合併只會讓讀者多等）
  check(sizes.length > 0 && firstTime.filter((n) => n <= 2).length <= 2,
    'FNR-007 捲動時陸續進入畫面的段落合併送出（只有一兩段的請求最多 2 個：開始與結束時）');
  check(await stateOf('p119') === 'translated', 'FNR-010 捲動到底部後最後一段已翻譯');
  check(second.status.failed === 0, 'FNR-010 捲動後翻譯沒有失敗段落');
  await long.page.screenshot({ path: join(outDir, 'long-bottom.png') });
  }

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

  const providerValues = await options.$$eval('#provider option', (os) => os.map((o) => o.value));
  check(providerValues.join(',') === 'selfHosted,gemini', `D27 服務選單只有自架伺服器／OpenAI 相容 API 與 Gemini 兩項（${providerValues}）`);
  await options.fill('#api-url', '');
  await options.click('#save');
  check((await result()).startsWith('請輸入 API URL'), 'UIR-005 沒填 API URL 時不能儲存');

  // ---- 翻譯偏好（UIR-010、UIR-011）：變更後自動儲存 ----
  const stored = (key) => sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);

  // 同時送出的請求數拉桿（PER-004）
  const setRange = (v) => options.$eval('#concurrency', (el, val) => {
    el.value = String(val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
  const range = await options.$eval('#concurrency', (el) => [el.min, el.max].join('-'));
  await setRange(5);
  await options.waitForTimeout(300);
  check(range === '1-10' && await stored('concurrency') === 5 && (await options.textContent('#concurrency-value')).trim() === '5',
    'PER-004 拉桿範圍 1～10，調整後自動儲存並顯示目前數值');
  await options.click('#concurrency-reset');
  await options.waitForTimeout(300);
  check(await stored('concurrency') == null, 'PER-004 「使用服務的預設值」清除自訂的同時請求數');
  await options.selectOption('#style', 'formal');
  await options.waitForTimeout(300);
  check(await stored('style') === 'formal', 'UIR-011 選擇翻譯風格後自動儲存');
  await options.selectOption('#style', 'general');
  await options.click('#add-term');
  await options.fill('#glossary-rows tr:last-child .term-source', 'browser extensions');
  await options.fill('#glossary-rows tr:last-child .term-target', '瀏覽器外掛');
  await options.waitForTimeout(800);
  const glossary = await stored('glossary');
  check(glossary?.length === 1 && glossary[0].target === '瀏覽器外掛', 'UIR-010 術語表新增詞彙後自動儲存');
  await options.screenshot({ path: join(outDir, 'options-preferences.png'), fullPage: true });

  // 術語表套用到翻譯（FNR-015）：含這個詞的段落快取鍵不同，會重新翻譯
  await send('ltt/translate-page', { targetLang: 'zh-TW' });
  await settle();
  const h1WithGlossary = await page.evaluate(() => document.querySelector('h1').textContent);
  console.log('套用術語表後的標題：', h1WithGlossary);
  check(h1WithGlossary.includes('瀏覽器外掛'), 'FNR-015 翻譯時使用術語表指定的譯詞');

  // 翻譯快取管理（IIR-006）
  await options.reload();
  await options.waitForTimeout(500);
  const cacheText = await options.textContent('#cache-info');
  await options.click('#clear-cache');
  await options.waitForTimeout(300);
  check(/已保存 [1-9]\d* 段譯文/.test(cacheText) && (await options.textContent('#cache-info')) === '已保存 0 段譯文',
    `IIR-006 設定頁顯示快取筆數（${cacheText}）並可清除`);
} finally {
  await context.close();
  server.close();
}

console.log(failures === 0 ? '\n全部通過' : `\n${failures} 項失敗`);
process.exit(failures === 0 ? 0 : 1);
