import { describe, it, expect } from 'vitest';
import { parseTranslationArray, ParseError } from '../extension/src/background/response-parser.js';

describe('parseTranslationArray（FNR-008）', () => {
  it('解析純 JSON 陣列', () => {
    expect(parseTranslationArray('["你好", "世界"]', 2)).toEqual(['你好', '世界']);
  });

  it('移除 Markdown 程式碼框（實測本地 LLM 會這樣回傳）', () => {
    const content = '```json\n["點擊<0>這裡</0>進行註冊。", "我們每週五發布更新。"]\n```';
    expect(parseTranslationArray(content, 2)).toEqual(['點擊<0>這裡</0>進行註冊。', '我們每週五發布更新。']);
  });

  it('移除 <think> 思考內容', () => {
    expect(parseTranslationArray('<think>Let me [think]</think>\n["好"]', 1)).toEqual(['好']);
  });

  it('陣列前後有說明文字時仍能取出陣列', () => {
    expect(parseTranslationArray('Here is the translation:\n["甲"]\nDone.', 1)).toEqual(['甲']);
  });

  it('段落數不符時丟出 ParseError', () => {
    expect(() => parseTranslationArray('["甲"]', 2)).toThrow(ParseError);
    expect(() => parseTranslationArray('["甲"]', 2)).toThrow('預期 2，收到 1');
  });

  it('找不到陣列、JSON 錯誤、非字串元素時丟出 ParseError', () => {
    expect(() => parseTranslationArray('抱歉，我無法翻譯', 1)).toThrow(ParseError);
    expect(() => parseTranslationArray('["甲", ]', 1)).toThrow(ParseError);
    expect(() => parseTranslationArray('[1, 2]', 2)).toThrow(ParseError);
    expect(() => parseTranslationArray(undefined, 1)).toThrow(ParseError);
  });
});
