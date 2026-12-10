import { describe, it, expect, vi, afterEach } from 'vitest';
import { ArrayStreamParser } from '../extension/src/background/response-parser.js';
import { translateTexts } from '../extension/src/background/llm-client.js';

const settings = { apiUrl: 'http://llm.test/v1', apiKey: '', model: 'delta' };

/** 把一段文字切成固定長度的片段，模擬串流時任意斷開的位置 */
const pieces = (s, size) => Array.from({ length: Math.ceil(s.length / size) }, (_, i) => s.slice(i * size, (i + 1) * size));

/** 依序餵入片段，回傳每段被解析出來的 [index, text] */
function feed(chunks) {
  const items = [];
  const parser = new ArrayStreamParser((i, t) => items.push([i, t]));
  for (const c of chunks) parser.push(c);
  return items;
}

/** 模擬 OpenAI 相容 API 的串流回應（Server-Sent Events），內容分成多個 delta 送出 */
function sseReply(content, size = 3) {
  const lines = pieces(content, size)
    .map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`)
    .concat('data: [DONE]\n\n');
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      // 刻意把一行切在中間，確認跨片段的行也能正確組回
      for (const chunk of pieces(lines.join(''), 17)) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('ArrayStreamParser（PER-001）', () => {
  it('每段字串完整後立即回報，不受片段斷開位置影響', () => {
    const content = '["第一段", "含\\"引號\\"與\\\\反斜線", "最後<0>一段</0>"]';
    for (const size of [1, 2, 5, content.length]) {
      expect(feed(pieces(content, size))).toEqual([
        [0, '第一段'], [1, '含"引號"與\\反斜線'], [2, '最後<0>一段</0>'],
      ]);
    }
  });

  it('略過開頭的思考內容與程式碼框', () => {
    const content = '<think>先想想 ["不是答案"]</think>\n```json\n["你好", "世界"]\n```';
    expect(feed(pieces(content, 4))).toEqual([[0, '你好'], [1, '世界']]);
  });

  it('陣列結束後的內容不再解析', () => {
    expect(feed(['["一"] 附註 "二"'])).toEqual([[0, '一']]);
  });
});

describe('translateTexts 串流模式（PER-001）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('送出 stream: true，每段譯文完成就呼叫 onSegment，最後回傳完整譯文', async () => {
    const fetchMock = vi.fn(async () => sseReply('["你好", "世界", "再見"]'));
    vi.stubGlobal('fetch', fetchMock);
    const seen = [];
    const out = await translateTexts(settings, ['Hello', 'World', 'Bye'], {}, {
      stream: true, onSegment: (i, t) => seen.push([i, t]),
    });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).stream).toBe(true);
    expect(seen).toEqual([[0, '你好'], [1, '世界'], [2, '再見']]);
    expect(out).toEqual(['你好', '世界', '再見']);
  });

  it('伺服器不支援串流、回傳一般 JSON 時照常翻譯', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ choices: [{ message: { content: '["你好"]' } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )));
    const onSegment = vi.fn();
    expect(await translateTexts(settings, ['Hello'], {}, { stream: true, onSegment })).toEqual(['你好']);
  });

  it('段落數不符而重試時，已回報的段落不再回報', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(sseReply('["你好"]'))
      .mockResolvedValueOnce(sseReply('["您好", "世界"]'));
    vi.stubGlobal('fetch', fetchMock);
    const seen = [];
    const out = await translateTexts(settings, ['Hello', 'World'], {}, {
      stream: true, onSegment: (i, t) => seen.push([i, t]),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seen).toEqual([[0, '你好'], [1, '世界']]);
    expect(out).toEqual(['您好', '世界']);
  });

  it('沒有 onSegment 時不使用串流', async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ choices: [{ message: { content: '["你好"]' } }] }), { status: 200 },
    ));
    vi.stubGlobal('fetch', fetchMock);
    await translateTexts(settings, ['Hello'], {}, { stream: true });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).stream).toBeUndefined();
  });
});

describe('ArrayStreamParser 產生中的譯文（PER-001）', () => {
  it('字串還沒結束時回報目前為止的文字，結尾沒收完的跳脫字元先略去', () => {
    const partials = [];
    const items = [];
    const parser = new ArrayStreamParser((i, t) => items.push([i, t]), (i, t) => partials.push([i, t]));
    parser.push('["第一');
    parser.push('段\\');
    parser.push('"引號\\u4e');
    parser.push('2d", "第');
    expect(partials).toEqual([[0, '第一'], [0, '第一段'], [0, '第一段"引號'], [1, '第']]);
    expect(items).toEqual([[0, '第一段"引號中']]);
  });
});
