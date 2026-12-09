/**
 * API Key 防呆（SFR-004）
 *
 * Google（Gemini）金鑰若送到其他伺服器，等於把金鑰交給對方；
 * 自架伺服器又常走未加密的 HTTP，網路上的人也看得到。
 * 這裡提供判斷函式，設定頁與 LLM 用戶端都用它來把關。
 */

/** Google API 金鑰的格式：舊格式 AIza…，AI Studio 新格式 AQ.… */
export function looksLikeGoogleKey(key) {
  return /^(AIza|AQ\.)/.test(key.trim());
}

export function isGoogleApiUrl(url) {
  try {
    return new URL(url).hostname.endsWith('googleapis.com');
  } catch {
    return false;
  }
}

/** 這把金鑰可以送到這個網址嗎？只有 Google 金鑰送到非 Google 網址時不行 */
export function isKeyAllowedFor(key, url) {
  return !key || !looksLikeGoogleKey(key) || isGoogleApiUrl(url);
}
