/**
 * BGS 1.3.4 翻譯快取
 *
 * FNR-011：以「原文＋目標語言＋模型」為鍵保存譯文，重複的內容直接使用快取，不再送出請求。
 * IIR-006：存放於瀏覽器本機的 chrome.storage.local。
 * PER-003：快取命中的段落不經過 LLM，可立即顯示。
 *
 * 鍵也包含 LLM 服務網址、翻譯風格與這段文字用到的術語，
 * 所以換服務、換風格或修改相關術語後會重新翻譯。
 * 兩種清理方式同時使用：
 * - 超過 3,000 筆時刪除最久沒用到的譯文（LRU）。
 * - 超過 30 天沒有用到的譯文，在下次讀寫快取時刪除。
 * storage 中的格式為 [[鍵, 譯文, 最後使用時間], ...]，依最後使用時間由舊到新排列。
 */
import { relevantTerms } from '../shared/preferences.js';

export const CACHE_STORAGE_KEY = 'translationCache';
export const MAX_ENTRIES = 3000;
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 天

/** 產生快取鍵（SHA-256） */
export async function cacheKey(text, { apiUrl, model, targetLang, style, glossary }) {
  const terms = relevantTerms(glossary, [text]).map((t) => [t.source, t.target]);
  const raw = JSON.stringify([apiUrl ?? '', model ?? '', targetLang ?? '', style ?? 'general', terms, text]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest.slice(0, 16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class TranslationCache {
  /**
   * @param {{get: Function, set: Function, remove: Function}} storage  chrome.storage.local 或測試用的替代品
   */
  constructor(storage, { maxEntries = MAX_ENTRIES, maxAgeMs = MAX_AGE_MS, saveDelayMs = 500, now = Date.now } = {}) {
    this.storage = storage;
    this.maxEntries = maxEntries;
    this.maxAgeMs = maxAgeMs;
    this.saveDelayMs = saveDelayMs;
    this.now = now;
    /** @type {Map<string, {text: string, usedAt: number}> | null} 依最近使用順序排列，最舊的在前面 */
    this.entries = null;
    this.loading = null;
    this.saveTimer = null;
  }

  async load() {
    if (this.entries) return this.entries;
    this.loading ??= this.storage.get(CACHE_STORAGE_KEY).then((data) => {
      const stored = Array.isArray(data?.[CACHE_STORAGE_KEY]) ? data[CACHE_STORAGE_KEY] : [];
      const loadedAt = this.now();
      // 舊版沒有記錄使用時間：視為現在才用過，30 天後才會過期
      this.entries = new Map(stored.map(([k, text, usedAt]) => [k, { text, usedAt: usedAt ?? loadedAt }]));
      return this.entries;
    }, (e) => {
      this.loading = null; // 讀取失敗時下次再試
      throw e;
    });
    return this.loading;
  }

  /**
   * 刪除超過 maxAgeMs 沒有用到的譯文。entries 依最後使用時間由舊到新排列，所以從前面刪到第一筆未過期的為止。
   * @returns {boolean} 是否有刪除
   */
  pruneExpired(entries) {
    const limit = this.now() - this.maxAgeMs;
    let removed = false;
    for (const [k, { usedAt }] of entries) {
      if (usedAt >= limit) break;
      entries.delete(k);
      removed = true;
    }
    return removed;
  }

  /** @returns {Promise<(string | undefined)[]>} 與 keys 一一對應，沒有快取的為 undefined */
  async getMany(keys) {
    const entries = await this.load();
    let touched = this.pruneExpired(entries);
    const usedAt = this.now();
    const out = keys.map((k) => {
      const entry = entries.get(k);
      if (entry === undefined) return undefined;
      entries.delete(k); // 移到最後面（最近使用）
      entries.set(k, { text: entry.text, usedAt });
      touched = true;
      return entry.text;
    });
    if (touched) this.scheduleSave();
    return out;
  }

  /** @param {[string, string][]} pairs */
  async setMany(pairs) {
    if (pairs.length === 0) return;
    const entries = await this.load();
    this.pruneExpired(entries);
    const usedAt = this.now();
    for (const [k, text] of pairs) {
      entries.delete(k);
      entries.set(k, { text, usedAt });
    }
    while (entries.size > this.maxEntries) {
      entries.delete(entries.keys().next().value);
    }
    this.scheduleSave();
  }

  async size() {
    const entries = await this.load();
    if (this.pruneExpired(entries)) this.scheduleSave();
    return entries.size;
  }

  async clear() {
    await this.load();
    this.entries.clear();
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    await this.storage.remove(CACHE_STORAGE_KEY);
  }

  /** 短時間內的多次寫入合併成一次 */
  scheduleSave() {
    if (this.saveTimer !== null) return;
    // 保存失敗（例如超過儲存空間）時只是下次重新翻譯，不影響翻譯結果
    this.saveTimer = setTimeout(() => this.flush().catch(() => {}), this.saveDelayMs);
  }

  async flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.entries) return;
    const data = [...this.entries].map(([k, { text, usedAt }]) => [k, text, usedAt]);
    await this.storage.set({ [CACHE_STORAGE_KEY]: data });
  }
}
