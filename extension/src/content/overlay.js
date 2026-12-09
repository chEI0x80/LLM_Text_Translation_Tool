/**
 * 浮動介面元件（原文提示框、選取文字翻譯結果）共用的容器。
 *
 * 內容放在 Shadow DOM 中：網頁的 CSS 不會影響它，
 * 文字擷取器也看不到裡面的文字，不會把它當成要翻譯的段落。
 */
export const OVERLAY_ATTR = 'data-ltt-ui';

const BASE_CSS = `
  :host { all: initial; }
  .box {
    font: 14px/1.6 "Microsoft JhengHei", system-ui, sans-serif;
    color: #1f2328;
    background: #fff;
    border: 1px solid #d0d7de;
    border-radius: 8px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, .18);
    padding: 8px 12px;
    white-space: pre-wrap;
    word-break: break-word;
    box-sizing: border-box;
  }
`;

/**
 * 建立一個浮動容器並加到頁面上。
 * @param {string} kind  用途名稱，寫在 data-ltt-ui 屬性上
 * @param {string} css   額外的樣式
 * @returns {{ host: HTMLElement, root: ShadowRoot }}
 */
export function createOverlay(kind, css = '') {
  const host = document.createElement('div');
  host.setAttribute(OVERLAY_ATTR, kind);
  host.setAttribute('translate', 'no');
  host.style.cssText = 'position:absolute;top:0;left:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = BASE_CSS + css;
  root.append(style);
  document.documentElement.append(host);
  return { host, root };
}

/** 是否為本系統加到頁面上的浮動元件（或其內部） */
export function isOverlayNode(node) {
  const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  return Boolean(el?.closest?.(`[${OVERLAY_ATTR}]`));
}
