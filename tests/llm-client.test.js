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

  it('翻成繁體中文時要求使用台灣用語', () => {
    const [system] = buildMessages(['Mitochondria'], { targetLang: 'zh-TW' });
    expect(system.content).toContain('Taiwan');
    expect(system.content).toContain('粒線體');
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
