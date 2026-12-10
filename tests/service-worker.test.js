import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { MSG, PORT_NAME } from '../extension/src/shared/messages.js';

/** 模擬 Background 用到的 chrome API，記下註冊的事件處理函式 */
function fakeChrome(settings) {
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const data = { ...settings };
  return {
    listeners,
    data,
    runtime: { onConnect: on('connect'), onMessage: on('message'), onInstalled: on('installed') },
    contextMenus: { onClicked: on('menu'), create: vi.fn(), removeAll: vi.fn(async () => {}) },
    scripting: { executeScript: vi.fn(async () => []) },
    tabs: { sendMessage: vi.fn(async () => {}) },
    storage: {
      local: {
        get: vi.fn(async (keys) => {
          const list = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, data[k]]));
        }),
        set: vi.fn(async (obj) => Object.assign(data, obj)),
        remove: vi.fn(async (k) => { delete data[k]; }),
      },
    },
  };
}

/** 模擬 LLM：把每段文字加上「譯:」前綴 */
function llmReply(init) {
  const texts = JSON.parse(JSON.parse(init.body).messages[1].content);
  const content = JSON.stringify(texts.map((t) => `譯:${t}`));
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}
const llmFetch = vi.fn(async (_url, init) => llmReply(init));

/** 模擬 Content Script 的 port，收集 Background 回傳的訊息 */
function connectPort(chromeMock) {
  const received = [];
  const port = {
    name: PORT_NAME,
    onDisconnect: { addListener: (fn) => { port.disconnect = fn; } },
    onMessage: { addListener: (fn) => { port.deliver = fn; } },
    postMessage: (m) => received.push(m),
  };
  chromeMock.listeners.connect(port);
  return { port, received };
}

const until = async (check) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 5));
};

describe('Background 翻譯快取流程（FNR-011、PER-003）與選取文字翻譯（FNR-017）', () => {
  let chromeMock;
  beforeAll(async () => {
    chromeMock = fakeChrome({ provider: 'selfHosted', apiUrl: 'http://llm.test/v1', model: 'm', apiKey: '' });
    vi.stubGlobal('chrome', chromeMock);
    vi.stubGlobal('fetch', llmFetch);
    await import('../extension/src/background/service-worker.js');
  });
  beforeEach(() => { llmFetch.mockClear(); });
  const llmCalls = () => llmFetch.mock.calls;
  afterAll(() => vi.unstubAllGlobals());

  /** 送出段落，等全部段落都有結果後回傳 BATCH_RESULT 訊息；lastAll 保留所有訊息（含產生中的譯文） */
  let lastAll = [];
  const translate = async (texts) => {
    const { port, received: all } = connectPort(chromeMock);
    lastAll = all;
    const batches = () => all.filter((m) => m.type === MSG.BATCH_RESULT);
    port.deliver({
      type: MSG.TRANSLATE_SEGMENTS,
      segments: texts.map((text, id) => ({ id, text })),
      targetLang: 'zh-TW',
      pageTitle: 'T',
    });
    await until(() => batches().flatMap((m) => m.results).length === texts.length);
    return batches();
  };

  it('第一次翻譯送出請求，第二次相同內容直接使用快取，不再送出請求', async () => {
    const first = await translate(['Hello', 'World']);
    expect(llmCalls()).toHaveLength(1);
    expect(first.flatMap((m) => m.results)).toEqual([{ id: 0, text: '譯:Hello' }, { id: 1, text: '譯:World' }]);

    llmFetch.mockClear();
    const second = await translate(['Hello', 'World']);
    expect(llmCalls()).toHaveLength(0);
    expect(second).toHaveLength(1);
    expect(second[0].cached).toBe(true);
  });

  it('部分命中時只送出沒有快取的段落', async () => {
    const received = await translate(['Hello', 'New text']);
    expect(llmCalls()).toHaveLength(1);
    const sent = JSON.parse(JSON.parse(llmCalls()[0][1].body).messages[1].content);
    expect(sent).toEqual(['New text']);
    expect(received.flatMap((m) => m.results)).toHaveLength(2);
  });

  it('自架伺服器：上一個請求還沒收到譯文前，不送出下一個請求（PER-004）', async () => {
    let active = 0;
    let peak = 0;
    llmFetch.mockImplementation(async (url, init) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return llmReply(init);
    });
    try {
      const texts = Array.from({ length: 20 }, (_, i) => `Sequential ${i}`);
      const received = await translate(texts);
      expect(llmCalls().length).toBeGreaterThan(1);
      expect(peak).toBe(1);
      expect(received.flatMap((m) => m.results)).toHaveLength(20);
    } finally {
      llmFetch.mockImplementation(async (_url, init) => llmReply(init));
    }
  });

  it('自架伺服器使用串流：每段譯文完成就各自送回頁面（PER-001）', async () => {
    llmFetch.mockImplementationOnce(async (_url, init) => {
      expect(JSON.parse(init.body).stream).toBe(true);
      const texts = JSON.parse(JSON.parse(init.body).messages[1].content);
      const content = JSON.stringify(texts.map((t) => `譯:${t}`));
      const sse = [...content].map((ch) => `data: ${JSON.stringify({ choices: [{ delta: { content: ch } }] })}\n\n`).join('');
      return new Response(`${sse}data: [DONE]\n\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });
    const received = await translate(['Stream one', 'Stream two', 'Stream three']);
    expect(received.map((m) => m.results.length)).toEqual([1, 1, 1]);
    expect(received.flatMap((m) => m.results)).toEqual([
      { id: 0, text: '譯:Stream one' }, { id: 1, text: '譯:Stream two' }, { id: 2, text: '譯:Stream three' },
    ]);
    // 第一段還在產生時，就先送出目前為止的譯文
    const partials = lastAll.filter((m) => m.type === MSG.PARTIAL_RESULT);
    expect(partials.length).toBeGreaterThan(0);
    expect(partials[0].id).toBe(0);
    expect('譯:Stream one'.startsWith(partials[0].text)).toBe(true);
    expect(lastAll.indexOf(partials[0])).toBeLessThan(lastAll.findIndex((m) => m.type === MSG.BATCH_RESULT));
  });

  it('產生中的譯文還沒有中文字時（可能在照抄原文）不先顯示', async () => {
    llmFetch.mockImplementationOnce(async () => {
      const content = JSON.stringify(['Copied English text 譯']);
      const sse = [...content].map((ch) => `data: ${JSON.stringify({ choices: [{ delta: { content: ch } }] })}

`).join('');
      return new Response(`${sse}data: [DONE]

`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });
    await translate(['Copied English text here']);
    expect(lastAll.filter((m) => m.type === MSG.PARTIAL_RESULT).every((m) => /譯/.test(m.text))).toBe(true);
  });

  const sentSizes = () => llmCalls().map(([, init]) => JSON.parse(JSON.parse(init.body).messages[1].content).length);

  it('頁面的第一個請求只放 4 段，之後照批次上限合併（PER-001）', async () => {
    const texts = Array.from({ length: 24 }, (_, i) => `First batch ${i}`);
    const received = await translate(texts);
    expect(received.flatMap((m) => m.results)).toHaveLength(24);
    expect(sentSizes()).toEqual([4, 12, 8]);
  });

  it('300 字以上的長段落單獨送出，短段落合併（PER-001）', async () => {
    const long = (n) => `Long paragraph ${n} ${'word '.repeat(70)}`;
    const texts = ['Title A', long(1), 'Item B', 'Item C', long(2), 'Item D'];
    await translate(texts);
    expect(sentSizes()).toEqual([1, 1, 2, 1, 1]);
  });

  it('依頁面送來的新順序重排還沒送出的段落：捲到的畫面優先（PER-001）', async () => {
    let release;
    llmFetch.mockImplementationOnce(async (url, init) => {
      await new Promise((r) => { release = r; }); // 第一個請求先不回覆
      return llmReply(init);
    });
    const { port, received } = connectPort(chromeMock);
    const send = (segments) => port.deliver({ type: MSG.TRANSLATE_SEGMENTS, segments, targetLang: 'zh-TW', pageTitle: 'T' });
    const long = (n) => `Priority paragraph ${n} ${'word '.repeat(70)}`;
    send([{ id: 0, text: long(0) }]);
    await until(() => llmCalls().length === 1);
    send([1, 2, 3].map((id) => ({ id, text: long(id) }))); // 預先翻譯的段落
    send([{ id: 4, text: long(4) }]);                       // 使用者捲到的新畫面
    port.deliver({ type: MSG.PRIORITIZE, ids: [4, 1, 2, 3] });
    await new Promise((r) => setTimeout(r, 30));
    release();
    await until(() => received.flatMap((m) => m.results ?? []).length === 5);
    const order = llmCalls().slice(1).map(([, init]) => JSON.parse(JSON.parse(init.body).messages[1].content)[0]);
    expect(order).toEqual([long(4), long(1), long(2), long(3)]);
  });

  it('請求進行中陸續送來的零碎段落合併成下一個請求（FNR-007）', async () => {
    let release;
    llmFetch.mockImplementationOnce(async (url, init) => {
      await new Promise((r) => { release = r; }); // 第一個請求先不回覆
      return llmReply(init);
    });
    const { port, received } = connectPort(chromeMock);
    const sendOne = (id, text) => port.deliver({
      type: MSG.TRANSLATE_SEGMENTS, segments: [{ id, text }], targetLang: 'zh-TW', pageTitle: 'T',
    });
    sendOne(0, 'Heading A');
    await until(() => llmCalls().length === 1);
    // 第一個請求進行中，捲動又送來三個只有一個標題的訊息
    sendOne(1, 'Heading B');
    sendOne(2, 'Heading C');
    sendOne(3, 'Heading D');
    await new Promise((r) => setTimeout(r, 30));
    expect(llmCalls()).toHaveLength(1);
    release();
    await until(() => received.flatMap((m) => m.results).length === 4);
    expect(llmCalls()).toHaveLength(2);
    expect(JSON.parse(JSON.parse(llmCalls()[1][1].body).messages[1].content))
      .toEqual(['Heading B', 'Heading C', 'Heading D']);
  });

  it('還原或關閉分頁後，佇列中尚未送出的段落不再翻譯', async () => {
    let release;
    llmFetch.mockImplementationOnce(async (url, init) => {
      await new Promise((r) => { release = r; });
      return llmReply(init);
    });
    const { port } = connectPort(chromeMock);
    const sendOne = (id, text) => port.deliver({
      type: MSG.TRANSLATE_SEGMENTS, segments: [{ id, text }], targetLang: 'zh-TW', pageTitle: 'T',
    });
    sendOne(0, 'Closing A');
    await until(() => llmCalls().length === 1);
    sendOne(1, 'Closing B');
    await new Promise((r) => setTimeout(r, 30));
    port.disconnect();
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(llmCalls()).toHaveLength(1);
  });

  it('LLM 把整句原文原樣回傳時，以更明確的指示重新翻譯一次', async () => {
    llmFetch.mockImplementationOnce(async (_url, init) => {
      const texts = JSON.parse(JSON.parse(init.body).messages[1].content);
      const content = JSON.stringify(texts.map((t) => (t.startsWith('Copyright') ? t : `譯:${t}`)));
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    });
    const received = await translate(['Copyright 2026. All rights reserved.', 'Fresh line']);
    expect(llmCalls()).toHaveLength(2);
    const retry = JSON.parse(llmCalls()[1][1].body).messages;
    expect(retry[0].content).toContain('returned untranslated last time');
    expect(JSON.parse(retry[1].content)).toEqual(['Copyright 2026. All rights reserved.']);
    expect(received.flatMap((m) => m.results)).toContainEqual({ id: 0, text: '譯:Copyright 2026. All rights reserved.' });
  });

  it('多次回傳段落數不符時，改為一段一段翻譯（RLR-003）', async () => {
    // 多段的請求一律多回一段（重試也一樣），單段的請求正常
    llmFetch.mockImplementation(async (_url, init) => {
      const texts = JSON.parse(JSON.parse(init.body).messages[1].content);
      if (texts.length === 1) return llmReply(init);
      const content = JSON.stringify([...texts.map((t) => `譯:${t}`), 'extra']);
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    });
    try {
      const received = await translate(['Split one', 'Split two', 'Split three']);
      const results = received.flatMap((m) => m.results);
      expect(results).toEqual(expect.arrayContaining([
        { id: 0, text: '譯:Split one' }, { id: 1, text: '譯:Split two' }, { id: 2, text: '譯:Split three' },
      ]));
      expect(results.some((r) => r.error)).toBe(false);
    } finally {
      llmFetch.mockImplementation(async (_url, init) => llmReply(init));
    }
  });

  it('換翻譯風格後重新翻譯', async () => {
    chromeMock.data.style = 'formal';
    await translate(['Hello']);
    expect(llmCalls()).toHaveLength(1);
    chromeMock.data.style = 'general';
  });

  it('選取文字翻譯：回傳譯文，第二次使用快取', async () => {
    const ask = (msg) => new Promise((resolve) => chromeMock.listeners.message(msg, {}, resolve));
    expect(await ask({ type: MSG.TRANSLATE_TEXT, text: ' Selected text ', targetLang: 'ja' }))
      .toEqual({ ok: true, text: '譯:Selected text' });
    expect(await ask({ type: MSG.TRANSLATE_TEXT, text: 'Selected text', targetLang: 'ja' }))
      .toMatchObject({ ok: true, cached: true });
    expect(llmCalls()).toHaveLength(1);
    expect(await ask({ type: MSG.TRANSLATE_TEXT, text: '   ' })).toMatchObject({ ok: false });
    expect(await ask({ type: MSG.TRANSLATE_TEXT, text: 'x'.repeat(4001) })).toMatchObject({ ok: false });
  });

  it('快取資訊與清除', async () => {
    const ask = (msg) => new Promise((resolve) => chromeMock.listeners.message(msg, {}, resolve));
    expect((await ask({ type: MSG.CACHE_INFO })).entries).toBeGreaterThan(0);
    expect(await ask({ type: MSG.CLEAR_CACHE })).toEqual({ entries: 0 });
    expect((await ask({ type: MSG.CACHE_INFO })).entries).toBe(0);
  });

  /** 模擬一直沒有回應、直到被取消的 LLM 請求；回傳每次呼叫的 signal */
  const hangUntilAborted = () => {
    const signals = [];
    llmFetch.mockImplementationOnce((_url, init) => new Promise((_, reject) => {
      signals.push(init.signal);
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    return signals;
  };
  const sentTexts = (call) => JSON.parse(JSON.parse(call[1].body).messages[1].content);

  it('畫面上有段落在等時，取消只剩畫面外段落的請求，先翻畫面上的（D26）', async () => {
    const signals = hangUntilAborted();
    const { port, received } = connectPort(chromeMock);
    const send = (segments) => port.deliver({ type: MSG.TRANSLATE_SEGMENTS, segments, targetLang: 'zh-TW', pageTitle: 'T' });
    send([{ id: 0, text: 'Top of the page' }]);
    await until(() => llmCalls().length === 1);
    // 使用者直接跳到頁面中段
    send([{ id: 1, text: 'Middle of the page' }]);
    port.deliver({ type: MSG.PRIORITIZE, ids: [1, 0], onScreen: [1], nearby: [1] });
    await until(() => received.flatMap((m) => m.results ?? []).length === 2);
    expect(signals[0].aborted).toBe(true);
    // 畫面上的段落排第一；被取消的段落放回佇列後接在後面（可能合併在同一個請求）
    expect(llmCalls().slice(1).flatMap(sentTexts)).toEqual(['Middle of the page', 'Top of the page']);
    expect(received.flatMap((m) => m.results ?? []).some((r) => r.error)).toBe(false);
  });

  it('進行中的請求翻的是畫面下方馬上要讀到的段落時，不取消', async () => {
    let release;
    llmFetch.mockImplementationOnce(async (_url, init) => {
      await new Promise((r) => { release = r; });
      return llmReply(init);
    });
    const { port, received } = connectPort(chromeMock);
    port.deliver({ type: MSG.TRANSLATE_SEGMENTS, segments: [{ id: 0, text: 'Just below the screen' }], targetLang: 'zh-TW', pageTitle: 'T' });
    await until(() => llmCalls().length === 1);
    port.deliver({ type: MSG.TRANSLATE_SEGMENTS, segments: [{ id: 1, text: 'On the screen now' }], targetLang: 'zh-TW', pageTitle: 'T' });
    port.deliver({ type: MSG.PRIORITIZE, ids: [1, 0], onScreen: [1], nearby: [1, 0] });
    await new Promise((r) => setTimeout(r, 30));
    release();
    await until(() => received.flatMap((m) => m.results ?? []).length === 2);
    expect(llmCalls()).toHaveLength(2);
  });

  it('畫面上的段落都在進行中的請求裡時，不取消', async () => {
    let release;
    llmFetch.mockImplementationOnce(async (_url, init) => {
      await new Promise((r) => { release = r; });
      return llmReply(init);
    });
    const { port, received } = connectPort(chromeMock);
    port.deliver({ type: MSG.TRANSLATE_SEGMENTS, segments: [{ id: 0, text: 'Visible running' }], targetLang: 'zh-TW', pageTitle: 'T' });
    await until(() => llmCalls().length === 1);
    port.deliver({ type: MSG.TRANSLATE_SEGMENTS, segments: [{ id: 1, text: 'Below the screen' }], targetLang: 'zh-TW', pageTitle: 'T' });
    port.deliver({ type: MSG.PRIORITIZE, ids: [0, 1], onScreen: [0] });
    await new Promise((r) => setTimeout(r, 30));
    release();
    await until(() => received.flatMap((m) => m.results ?? []).length === 2);
    expect(llmCalls()).toHaveLength(2);
  });

  it('關閉分頁時取消進行中的請求，不再佔用伺服器', async () => {
    const signals = hangUntilAborted();
    const { port } = connectPort(chromeMock);
    port.deliver({ type: MSG.TRANSLATE_SEGMENTS, segments: [{ id: 0, text: 'Closing tab text' }], targetLang: 'zh-TW', pageTitle: 'T' });
    await until(() => llmCalls().length === 1);
    port.disconnect();
    await until(() => signals[0].aborted);
    expect(signals[0].aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    expect(llmCalls()).toHaveLength(1);
  });

  it('使用者正在看的分頁優先：背景分頁的請求讓出伺服器，之後再繼續（D26）', async () => {
    const signals = hangUntilAborted();
    const background = connectPort(chromeMock);
    background.port.deliver({
      type: MSG.TRANSLATE_SEGMENTS, segments: [{ id: 0, text: 'Background tab text' }], targetLang: 'zh-TW', pageTitle: 'T', hidden: true,
    });
    await until(() => llmCalls().length === 1);
    const front = connectPort(chromeMock);
    front.port.deliver({
      type: MSG.TRANSLATE_SEGMENTS, segments: [{ id: 0, text: 'Front tab text' }], targetLang: 'zh-TW', pageTitle: 'T', hidden: false,
    });
    await until(() => front.received.flatMap((m) => m.results ?? []).length === 1
      && background.received.flatMap((m) => m.results ?? []).length === 1);
    expect(signals[0].aborted).toBe(true);
    expect(llmCalls().slice(1).map(sentTexts)).toEqual([['Front tab text'], ['Background tab text']]);
  });

  it('安裝時建立右鍵選單「用 LLM 翻譯選取的文字」', async () => {
    await chromeMock.listeners.installed();
    expect(chromeMock.contextMenus.create).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'ltt-translate-selection', contexts: ['selection'] }));
  });

  it('點選右鍵選單：注入 Content Script，並請它在選取處顯示翻譯', async () => {
    await chromeMock.listeners.menu({ menuItemId: 'ltt-translate-selection', selectionText: 'Hi', frameId: 0 }, { id: 7 });
    expect(chromeMock.scripting.executeScript).toHaveBeenCalled();
    expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(
      7, expect.objectContaining({ type: MSG.SHOW_SELECTION, text: 'Hi' }), { frameId: 0 });
  });
});

describe('快取讀寫失敗時照常翻譯（RLR-001）', () => {
  it('chrome.storage 讀寫翻譯快取失敗時，視為沒有快取', async () => {
    vi.resetModules();
    const chromeMock = fakeChrome({ provider: 'selfHosted', apiUrl: 'http://llm.test/v1', model: 'm', apiKey: '' });
    const realGet = chromeMock.storage.local.get;
    chromeMock.storage.local.get = vi.fn(async (keys) => {
      if (keys === 'translationCache') throw new Error('storage broken');
      return realGet(keys);
    });
    chromeMock.storage.local.set = vi.fn(async () => { throw new Error('quota exceeded'); });
    vi.stubGlobal('chrome', chromeMock);
    vi.stubGlobal('fetch', llmFetch);
    await import('../extension/src/background/service-worker.js');

    const { port, received } = connectPort(chromeMock);
    port.deliver({ type: MSG.TRANSLATE_SEGMENTS, segments: [{ id: 1, text: 'Hello' }], targetLang: 'zh-TW' });
    await until(() => received.length > 0);
    expect(received[0].results).toEqual([{ id: 1, text: '譯:Hello' }]);
    vi.unstubAllGlobals();
  });
});
