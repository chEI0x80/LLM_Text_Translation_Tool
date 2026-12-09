import { describe, it, expect, vi, afterEach } from 'vitest';
import { looksLikeGoogleKey, isGoogleApiUrl, isKeyAllowedFor } from '../extension/src/shared/key-guard.js';
import { translateTexts } from '../extension/src/background/llm-client.js';

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const SELF_URL = 'http://my-server.example:16705/v1';

describe('key-guard（SFR-004）', () => {
  it('辨識 Google 金鑰的新舊格式', () => {
    expect(looksLikeGoogleKey('AIzaSyD-fake-key-1234567890')).toBe(true);
    expect(looksLikeGoogleKey('AQ.Ab8RN6fake-new-format-key')).toBe(true);
    expect(looksLikeGoogleKey('sk-proj-abc123')).toBe(false);
    expect(looksLikeGoogleKey('my-server-token')).toBe(false);
  });

  it('辨識 Google API 網址，不被路徑中的字樣騙過', () => {
    expect(isGoogleApiUrl(GEMINI_URL)).toBe(true);
    expect(isGoogleApiUrl(SELF_URL)).toBe(false);
    expect(isGoogleApiUrl('http://evil.example/generativelanguage.googleapis.com')).toBe(false);
    expect(isGoogleApiUrl('不是網址')).toBe(false);
  });

  it('只有 Google 金鑰送到非 Google 網址時不允許', () => {
    expect(isKeyAllowedFor('AQ.fake-key', GEMINI_URL)).toBe(true);
    expect(isKeyAllowedFor('AQ.fake-key', SELF_URL)).toBe(false);
    expect(isKeyAllowedFor('', SELF_URL)).toBe(true);
    expect(isKeyAllowedFor('my-server-token', SELF_URL)).toBe(true);
  });
});

describe('LLM 用戶端把關（SFR-004）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('設定錯誤時拒絕把 Google 金鑰送到其他伺服器，且完全不發出請求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const settings = { apiUrl: SELF_URL, apiKey: 'AQ.fake-gemini-key', model: 'delta' };

    await expect(translateTexts(settings, ['Hello'])).rejects.toThrow('不能送到其他伺服器');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
