import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildMessages, translateTexts, listModels, LlmError } from '../extension/src/background/llm-client.js';

const settings = { apiUrl: 'http://llm.test/v1', apiKey: 'secret', model: 'delta' };

/** 模擬 OpenAI 相容 API 的回應 */
const chatReply = (content) => new Response(
  JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }),
  { status: 200, headers: { 'Content-Type': 'application/json' } },
);

afterEach(() => vi.unstubAllGlobals());

describe('buildMessages', () => {
  it('提示詞包含目標語言、段落數與頁面標題，使用者訊息為 JSON 陣列', () => {
    const [system, user] = buildMessages(['Hello', 'World'], { targetLang: 'ja', pageTitle: 'Docs' });
    expect(system.content).toContain('Japanese');
    expect(system.content).toContain('exactly 2 items');
    expect(system.content).toContain('"Docs"');
    expect(JSON.parse(user.content)).toEqual(['Hello', 'World']);
  });

  it('翻成繁體中文時要求使用台灣用語與全形標點', () => {
    const [system] = buildMessages(['Mitochondria'], { targetLang: 'zh-TW' });
    expect(system.content).toContain('Taiwan');
    expect(system.content).toContain('線粒體→粒線體');
    expect(system.content).toContain('研究顯示');
    expect(system.content).toContain('「」');
  });

  it('每個語言都有自己的翻譯要求：英文依英文語序重組句子', () => {
    const system = (targetLang) => buildMessages(['x'], { targetLang })[0].content;
    expect(system('en')).toContain('natural English word order');
    expect(system('ja')).toContain('、。「」');
    expect(system('zh-CN')).toContain('Mainland');
  });

  it('不可自行加入原文沒有的佔位符；每次不同的段落數放在提示詞最後', () => {
    const [system] = buildMessages(['a', 'b', 'c'], { targetLang: 'zh-TW', pageTitle: 'T' });
    expect(system.content).toContain('never add tags to a string that has none');
    expect(system.content.trim().split('\n').at(-1)).toContain('exactly 3 items');
    // 不同段落數的請求，提示詞開頭（規則、語言要求、風格）完全相同
    const other = buildMessages(['a'], { targetLang: 'zh-TW', pageTitle: 'T' })[0].content;
    const prefix = system.content.slice(0, system.content.indexOf('Context:'));
    expect(other.startsWith(prefix)).toBe(true);
  });
});

describe('translateTexts（EIR-001、FNR-008、RLR-003）', () => {
  it('以 Bearer Token 呼叫 /chat/completions 並回傳譯文', async () => {
    const fetchMock = vi.fn().mockResolvedValue(chatReply('```json\n["你好"]\n```'));
    vi.stubGlobal('fetch', fetchMock);

    expect(await translateTexts(settings, ['Hello'], { targetLang: 'zh-TW' })).toEqual(['你好']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://llm.test/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer secret');
    expect(JSON.parse(init.body).model).toBe('delta');
  });

  it('回應格式錯誤時重試，重試成功則回傳結果', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(chatReply('["只有一段"]'))
      .mockResolvedValueOnce(chatReply('["甲", "乙"]'));
    vi.stubGlobal('fetch', fetchMock);

    expect(await translateTexts(settings, ['A', 'B'])).toEqual(['甲', '乙']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('重試次數用完後丟出最後的錯誤', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => chatReply('not json'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateTexts(settings, ['A'], {}, { retries: 2 })).rejects.toThrow('找不到 JSON 陣列');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('API Key 錯誤（401）不重試', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('unauthorized', { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateTexts(settings, ['A'])).rejects.toThrow('API Key');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('伺服器逾時時丟出逾時錯誤（RLR-001）', async () => {
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })));

    await expect(translateTexts(settings, ['A'], {}, { timeoutMs: 20, retries: 0 }))
      .rejects.toThrow('未回應');
  });

  it('被限制請求次數（429）時，依錯誤訊息指定的秒數等待後重試，不計入一般重試次數', async () => {
    const limited = () => new Response(
      '{"error":{"code":429,"message":"Quota exceeded ... Please retry in 0.01s."}}', { status: 429 });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(limited())
      .mockResolvedValueOnce(limited())
      .mockResolvedValueOnce(chatReply('["好"]'));
    vi.stubGlobal('fetch', fetchMock);

    // retries: 0 仍能成功，代表等待重試不佔用一般重試次數
    expect(await translateTexts(settings, ['A'], {}, { retries: 0 })).toEqual(['好']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('429 等待次數用完後回報請求次數限制的錯誤', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('retry in 0.01s', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateTexts(settings, ['A'], {}, { rateLimitWaits: 2 })).rejects.toThrow('請求次數超過限制');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('每日額度用完（PerDay）時不等待，直接回報', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      '{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","message":"retry in 3600s"}', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateTexts(settings, ['A'])).rejects.toThrow('今日的用量上限');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('要求等待的時間過長時不等待，直接回報', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('', { status: 429, headers: { 'Retry-After': '600' } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateTexts(settings, ['A'])).rejects.toThrow('請求次數超過限制');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('無法連線時丟出 LlmError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(translateTexts(settings, ['A'], {}, { retries: 0 })).rejects.toBeInstanceOf(LlmError);
  });
});

describe('listModels（EIR-002）', () => {
  it('回傳模型 id 列表', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'delta' }, { id: 'gamma' }] }), { status: 200 }),
    ));
    expect(await listModels(settings)).toEqual(['delta', 'gamma']);
  });

  it('API URL 錯誤（404）時提示檢查網址', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    await expect(listModels(settings)).rejects.toThrow('API URL');
  });
});

describe('提示詞完整版與精簡版（D25）', () => {
  it('精簡版只放語言要求的重點，規則與佔位符要求相同；沒有精簡版的語言使用完整版', () => {
    const system = (targetLang, detail) => buildMessages(['x'], { targetLang, detail })[0].content;
    const full = system('zh-TW', 'full');
    const compact = system('zh-TW', 'compact');
    expect(full).toContain('線粒體→粒線體');
    expect(compact).not.toContain('線粒體→粒線體');
    expect(compact).toContain('Taiwanese terms');
    expect(compact).toContain('never add tags');
    expect(compact.length).toBeLessThan(full.length);
    expect(system('zh-CN', 'compact')).toBe(system('zh-CN', 'full'));
  });
});
