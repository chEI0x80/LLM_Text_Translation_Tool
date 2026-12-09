import { describe, it, expect } from 'vitest';
import { PROVIDERS, getProvider } from '../extension/src/shared/providers.js';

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
});
