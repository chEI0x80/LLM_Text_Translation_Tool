/**
 * BGS 1.3.4 翻譯快取
 *
 * FNR-011：以「原文＋目標語言＋模型」為鍵保存譯文，重複的內容直接使用快取，不再送出請求。
 * IIR-006：存放於瀏覽器本機的 chrome.storage.local。
 * PER-003：快取命中的段落不經過 LLM，可立即顯示。
 *
 * 鍵也包含 LLM 服務網址、翻譯風格與這段文字用到的術語，
 * 所以換服務、換風格或修改相關術語後會重新翻譯。
 * 超過上限時刪除最久沒用到的譯文（LRU）。
 */
import { relevantTerms } from '../shared/preferences.js';

export const CACHE_STORAGE_KEY = 'translationCache';
export const MAX_ENTRIES = 3000;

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
  constructor(storage, { maxEntries = MAX_ENTRIES, saveDelayMs = 500 } = {}) {
    this.storage = storage;
    this.maxEntries = maxEntries;
    this.saveDelayMs = saveDelayMs;
    /** @type {Map<string, string> | null} 依最近使用順序排列，最舊的在前面 */
    this.entries = null;
    this.loading = null;
    this.saveTimer = null;
  }

  async load() {
    if (this.entries) return this.entries;
    this.loading ??= this.storage.get(CACHE_STORAGE_KEY).then((data) => {
      this.entries = new Map(Array.isArray(data?.[CACHE_STORAGE_KEY]) ? data[CACHE_STORAGE_KEY] : []);
      return this.entries;
    }, (e) => {
      this.loading = null; // 讀取失敗時下次再試
      throw e;
    });
    return this.loading;
  }

  /** @returns {Promise<(string | undefined)[]>} 與 keys 一一對應，沒有快取的為 undefined */
  async getMany(keys) {
    const entries = await this.load();
    let touched = false;
    const out = keys.map((k) => {
      const v = entries.get(k);
      if (v !== undefined) {
        entries.delete(k); // 移到最後面（最近使用）
        entries.set(k, v);
        touched = true;
      }
      return v;
    });
    if (touched) this.scheduleSave();
    return out;
  }

  /** @param {[string, string][]} pairs */
  async setMany(pairs) {
    if (pairs.length === 0) return;
    const entries = await this.load();
    for (const [k, v] of pairs) {
      entries.delete(k);
      entries.set(k, v);
    }
    while (entries.size > this.maxEntries) {
      entries.delete(entries.keys().next().value);
    }
    this.scheduleSave();
  }

  async size() {
    return (await this.load()).size;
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
    if (this.entries) await this.storage.set({ [CACHE_STORAGE_KEY]: [...this.entries] });
  }
}
