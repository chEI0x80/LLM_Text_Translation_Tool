import { describe, it, expect } from 'vitest';
import { PROVIDERS, getProvider, concurrencyFor, flowFor, CONCURRENCY_RANGE } from '../extension/src/shared/providers.js';
import { MAX_CONCURRENCY } from '../extension/src/background/scheduler.js';

describe('getProvider（EIR-004）', () => {
  it('依設定中的 provider 取得服務', () => {
    expect(getProvider({ provider: 'selfHosted' })).toBe(PROVIDERS.selfHosted);
  });

  it('舊設定沒有 provider 時，Gemini 網址判斷為 Gemini', () => {
    expect(getProvider({ apiUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' })).toBe(PROVIDERS.gemini);
  });

  it('只有兩種服務；其他網址與舊的「自訂服務」都視為自架伺服器／OpenAI 相容 API（D27）', () => {
    expect(Object.keys(PROVIDERS)).toEqual(['selfHosted', 'gemini']);
    expect(getProvider({ apiUrl: 'http://example.com/v1' })).toBe(PROVIDERS.selfHosted);
    expect(getProvider({ provider: 'custom', apiUrl: 'http://example.com/v1' })).toBe(PROVIDERS.selfHosted);
  });

  it('尚未設定時預設為自架伺服器，且選單第一項為自架伺服器', () => {
    expect(getProvider({})).toBe(PROVIDERS.selfHosted);
    expect(Object.keys(PROVIDERS)[0]).toBe('selfHosted');
  });

  it('Gemini 使用大批次以符合每分鐘請求數限制，自架伺服器使用小批次', () => {
    expect(PROVIDERS.gemini.batch.maxSegments).toBeGreaterThan(PROVIDERS.selfHosted.batch.maxSegments);
  });

  it('自架伺服器預設同時 2 個請求且錯開送出；各服務預設值都在 1～10 之間（PER-004）', () => {
    expect(PROVIDERS.selfHosted.concurrency).toBe(2);
    expect(PROVIDERS.selfHosted.stagger).toBe(true);
    expect(MAX_CONCURRENCY).toBe(CONCURRENCY_RANGE.max);
    for (const p of Object.values(PROVIDERS)) {
      expect(p.concurrency).toBeGreaterThanOrEqual(CONCURRENCY_RANGE.min);
      expect(p.concurrency).toBeLessThanOrEqual(MAX_CONCURRENCY);
    }
  });
});

describe('使用者可調整的同時請求數（PER-004）', () => {
  it('未設定時使用服務的預設值', () => {
    expect(concurrencyFor({ provider: 'selfHosted', concurrency: null })).toBe(2);
    expect(concurrencyFor({ provider: 'gemini' })).toBe(PROVIDERS.gemini.concurrency);
  });

  it('設定值限制在 1～10', () => {
    expect(concurrencyFor({ concurrency: 5 })).toBe(5);
    expect(concurrencyFor({ concurrency: 0 })).toBe(1);
    expect(concurrencyFor({ concurrency: 15 })).toBe(10);
    expect(concurrencyFor({ concurrency: 'abc' })).toBe(2);
  });

  it('同時請求數調高時，預先送出的段落數也跟著放寬，讓每個請求都有段落可送', () => {
    expect(flowFor({ provider: 'selfHosted' })).toEqual(PROVIDERS.selfHosted.flow);
    const flow = flowFor({ provider: 'selfHosted', concurrency: 10 });
    expect(flow.inFlight).toBe(10 * PROVIDERS.selfHosted.batch.maxSegments);
    expect(flow.readAheadScreens).toBe(PROVIDERS.selfHosted.flow.readAheadScreens);
  });
});

describe('兩種服務的送出與顯示方式（D24）', () => {
  it('自架伺服器逐字串流並顯示產生中的譯文；Gemini 整批回傳', () => {
    expect(PROVIDERS.selfHosted).toMatchObject({ stream: true, partial: true, stagger: true });
    expect(PROVIDERS.selfHosted.batch.soloChars).toBeGreaterThan(0);
    expect(PROVIDERS.gemini.stream).toBe(false);
    expect(PROVIDERS.gemini.batch.maxChars).toBeGreaterThan(PROVIDERS.selfHosted.batch.maxChars);
    expect(PROVIDERS.selfHosted.prompt).toBe('compact');
    expect(PROVIDERS.gemini.prompt).toBe('full');
  });
});
