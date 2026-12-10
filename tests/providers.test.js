import { describe, it, expect } from 'vitest';
import { PROVIDERS, getProvider } from '../extension/src/shared/providers.js';
import { MAX_CONCURRENCY } from '../extension/src/background/scheduler.js';

describe('getProvider（EIR-004）', () => {
  it('依設定中的 provider 取得服務', () => {
    expect(getProvider({ provider: 'selfHosted' })).toBe(PROVIDERS.selfHosted);
  });

  it('舊設定沒有 provider 時，Gemini 網址判斷為 Gemini', () => {
    expect(getProvider({ apiUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' })).toBe(PROVIDERS.gemini);
  });

  it('無法判斷時視為自訂服務', () => {
    expect(getProvider({ apiUrl: 'http://example.com/v1' })).toBe(PROVIDERS.custom);
  });

  it('尚未設定時預設為自架伺服器，且選單第一項為自架伺服器', () => {
    expect(getProvider({})).toBe(PROVIDERS.selfHosted);
    expect(Object.keys(PROVIDERS)[0]).toBe('selfHosted');
  });

  it('Gemini 使用大批次以符合每分鐘請求數限制，自架伺服器使用小批次', () => {
    expect(PROVIDERS.gemini.batch.maxSegments).toBeGreaterThan(PROVIDERS.selfHosted.batch.maxSegments);
  });

  it('自架伺服器最多同時 2 個請求且錯開送出；各服務都不超過 3 個（PER-004）', () => {
    expect(PROVIDERS.selfHosted.concurrency).toBe(2);
    expect(PROVIDERS.selfHosted.stagger).toBe(true);
    for (const p of Object.values(PROVIDERS)) {
      expect(p.concurrency).toBeGreaterThanOrEqual(1);
      expect(p.concurrency).toBeLessThanOrEqual(MAX_CONCURRENCY);
    }
  });
});

describe('三種服務的送出與顯示方式（D24）', () => {
  it('自架伺服器逐字串流；Gemini 整批回傳；自訂服務逐段串流但不顯示寫到一半的段落', () => {
    expect(PROVIDERS.selfHosted).toMatchObject({ stream: true, partial: true, stagger: true });
    expect(PROVIDERS.selfHosted.batch.soloChars).toBeGreaterThan(0);
    expect(PROVIDERS.gemini.stream).toBe(false);
    expect(PROVIDERS.gemini.batch.maxChars).toBeGreaterThan(PROVIDERS.selfHosted.batch.maxChars);
    expect(PROVIDERS.custom).toMatchObject({ stream: true, partial: false });
    expect(PROVIDERS.custom.stagger).toBeFalsy();
    expect(PROVIDERS.selfHosted.prompt).toBe('compact');
    expect(PROVIDERS.gemini.prompt).toBe('full');
  });
});
