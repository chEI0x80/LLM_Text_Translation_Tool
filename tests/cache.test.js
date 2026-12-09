import { describe, it, expect, vi, afterEach } from 'vitest';
import { TranslationCache, cacheKey, CACHE_STORAGE_KEY, MAX_AGE_MS } from '../extension/src/background/cache.js';

/** 模擬 chrome.storage.local */
function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    get: vi.fn(async (key) => (key in data ? { [key]: data[key] } : {})),
    set: vi.fn(async (obj) => { Object.assign(data, structuredClone(obj)); }),
    remove: vi.fn(async (key) => { delete data[key]; }),
  };
}

const base = { apiUrl: 'http://llm/v1', model: 'm1', targetLang: 'zh-TW', style: 'general', glossary: [] };

describe('cacheKey（FNR-011）', () => {
  it('相同條件產生相同的鍵', async () => {
    expect(await cacheKey('Hello', base)).toBe(await cacheKey('Hello', { ...base }));
  });

  it('原文、目標語言、模型、服務、翻譯風格不同時，鍵不同', async () => {
    const k = await cacheKey('Hello', base);
    const variants = [
      cacheKey('Hello!', base),
      cacheKey('Hello', { ...base, targetLang: 'ja' }),
      cacheKey('Hello', { ...base, model: 'm2' }),
      cacheKey('Hello', { ...base, apiUrl: 'http://other/v1' }),
      cacheKey('Hello', { ...base, style: 'formal' }),
    ];
    for (const v of await Promise.all(variants)) expect(v).not.toBe(k);
  });

  it('只有這段文字用到的術語會影響鍵', async () => {
    const k = await cacheKey('Hello world', base);
    const unrelated = await cacheKey('Hello world', { ...base, glossary: [{ source: 'cache', target: '快取' }] });
    const related = await cacheKey('Hello world', { ...base, glossary: [{ source: 'World', target: '世界' }] });
    expect(unrelated).toBe(k);
    expect(related).not.toBe(k);
  });
});

describe('TranslationCache（FNR-011、IIR-006）', () => {
  afterEach(() => vi.useRealTimers());

  it('寫入後可讀出，沒有的鍵回傳 undefined', async () => {
    const cache = new TranslationCache(fakeStorage());
    await cache.setMany([['a', '甲'], ['b', '乙']]);
    expect(await cache.getMany(['a', 'x', 'b'])).toEqual(['甲', undefined, '乙']);
    expect(await cache.size()).toBe(2);
  });

  it('保存到 storage，重新建立後仍可讀出（瀏覽器重新啟動）', async () => {
    vi.useFakeTimers();
    const storage = fakeStorage();
    const cache = new TranslationCache(storage, { saveDelayMs: 100 });
    await cache.setMany([['a', '甲']]);
    await cache.setMany([['b', '乙']]);
    await vi.advanceTimersByTimeAsync(100);
    expect(storage.set).toHaveBeenCalledTimes(1); // 多次寫入合併成一次
    const reloaded = new TranslationCache(storage);
    expect(await reloaded.getMany(['a', 'b'])).toEqual(['甲', '乙']);
  });

  it('超過上限時刪除最久沒用到的譯文', async () => {
    const cache = new TranslationCache(fakeStorage(), { maxEntries: 2 });
    await cache.setMany([['a', '甲'], ['b', '乙']]);
    await cache.getMany(['a']); // a 剛被使用，b 變成最舊的
    await cache.setMany([['c', '丙']]);
    expect(await cache.getMany(['a', 'b', 'c'])).toEqual(['甲', undefined, '丙']);
  });

  it('清除快取', async () => {
    const storage = fakeStorage({ [CACHE_STORAGE_KEY]: [['a', '甲']] });
    const cache = new TranslationCache(storage);
    expect(await cache.size()).toBe(1);
    await cache.clear();
    expect(await cache.size()).toBe(0);
    expect(storage.data[CACHE_STORAGE_KEY]).toBeUndefined();
  });

  it('同時多次讀取只載入一次', async () => {
    const storage = fakeStorage();
    const cache = new TranslationCache(storage);
    await Promise.all([cache.getMany(['a']), cache.getMany(['b']), cache.size()]);
    expect(storage.get).toHaveBeenCalledTimes(1);
  });
});

describe('30 天未使用的譯文自動刪除（IIR-006）', () => {
  const DAY = 24 * 60 * 60 * 1000;

  it('超過 30 天沒有讀取的譯文，在下次讀寫快取時刪除；期間讀取過的會延長', async () => {
    let now = 0;
    const storage = fakeStorage();
    const cache = new TranslationCache(storage, { now: () => now });
    await cache.setMany([['old', '舊'], ['used', '常用']]);
    now = 20 * DAY;
    expect(await cache.getMany(['used'])).toEqual(['常用']); // 第 20 天讀過：重新計算 30 天
    now = 31 * DAY;
    expect(await cache.getMany(['old', 'used'])).toEqual([undefined, '常用']);
    expect(await cache.size()).toBe(1);
  });

  it('保存使用時間，重新載入後照樣判斷是否過期', async () => {
    let now = 1000;
    const storage = fakeStorage();
    const first = new TranslationCache(storage, { now: () => now });
    await first.setMany([['k', '譯文']]);
    await first.flush();
    expect(storage.data[CACHE_STORAGE_KEY]).toEqual([['k', '譯文', 1000]]);
    now = 1000 + MAX_AGE_MS + 1;
    const second = new TranslationCache(storage, { now: () => now });
    expect(await second.size()).toBe(0);
  });

  it('舊版沒有使用時間的資料視為剛使用過，30 天後才過期', async () => {
    let now = 5 * DAY;
    const storage = fakeStorage({ [CACHE_STORAGE_KEY]: [['k', '譯文']] });
    const cache = new TranslationCache(storage, { now: () => now });
    expect(await cache.getMany(['k'])).toEqual(['譯文']);
    now += MAX_AGE_MS + 1;
    expect(await cache.size()).toBe(0);
  });

  it('同時保留筆數上限：超過上限時刪除最久沒用到的', async () => {
    const cache = new TranslationCache(fakeStorage(), { maxEntries: 2, now: () => 0 });
    await cache.setMany([['a', '1'], ['b', '2'], ['c', '3']]);
    expect(await cache.getMany(['a', 'b', 'c'])).toEqual([undefined, '2', '3']);
  });
});
