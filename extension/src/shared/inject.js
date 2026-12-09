/**
 * 注入 Content Script（使用者操作時才注入，SFR-003），並等待模組載入完成。
 * Popup 的「翻譯此頁」與 Background 的右鍵選單共用。
 * 受保護的頁面（chrome:// 等）會丟出錯誤。
 */
export async function injectContentScript(tabId, frameId = 0) {
  const target = { tabId, frameIds: [frameId] };
  await chrome.scripting.executeScript({ target, files: ['src/content/loader.js'] });
  await chrome.scripting.executeScript({ target, func: () => globalThis.__lttReady });
}
