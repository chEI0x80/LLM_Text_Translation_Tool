/**
 * Content Script 載入器。
 *
 * chrome.scripting.executeScript 注入的檔案不能是 ES module，
 * 所以這裡用動態 import 載入真正的模組程式（main.js）。
 * Popup 之後會等待 globalThis.__lttReady，確定載入完成才送出指令。
 * 重複注入時不會重複載入。
 */
(() => {
  if (!globalThis.__lttReady) {
    globalThis.__lttReady = import(chrome.runtime.getURL('src/content/main.js')).then(() => true);
  }
})();
