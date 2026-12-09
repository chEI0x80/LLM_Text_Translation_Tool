/**
 * CTS 1.2.6 選取文字翻譯
 *
 * FNR-017：使用者選取文字後按右鍵選單「用 LLM 翻譯選取的文字」，
 * 在選取處下方顯示浮動視窗，內容依序為「翻譯中…」與翻譯結果（或錯誤訊息）。
 * 按 ×、Esc 或點擊視窗外即關閉。
 */
import { MSG } from '../shared/messages.js';
import { createOverlay } from './overlay.js';

const WIDTH = 380;

let current = null;

/**
 * @param {{ text?: string, targetLang?: string }} request  text 為右鍵選單提供的選取文字（備用）
 * @param {(msg: object) => Promise<object>} sendMessage  送訊息給 Background（測試時可替換）
 */
export async function showSelectionTranslation(request, sendMessage = (m) => chrome.runtime.sendMessage(m)) {
  closeBubble();
  const selection = window.getSelection();
  // 優先使用頁面上的選取內容（保留換行），右鍵選單的文字當作備用
  const text = (selection?.toString() || request.text || '').trim();
  const rect = selectionRect(selection);
  const bubble = openBubble(rect);
  current = bubble;
  bubble.setText('翻譯中…', 'loading');

  let res;
  try {
    res = await sendMessage({ type: MSG.TRANSLATE_TEXT, text, targetLang: request.targetLang });
  } catch {
    res = { ok: false, error: '無法連線到背景翻譯服務' };
  }
  if (current !== bubble) return; // 使用者已關閉或開了新的翻譯
  if (res?.ok) bubble.setText(res.text, 'result');
  else bubble.setText(res?.error ?? '翻譯失敗', 'error');
}

export function closeBubble() {
  current?.close();
  current = null;
}

function selectionRect(selection) {
  try {
    if (selection && selection.rangeCount > 0) {
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      if (rect.width || rect.height) return rect;
    }
  } catch {
    // 取不到位置時用下面的預設位置
  }
  // 取不到位置（例如輸入框內的選取）：顯示在畫面上方中央
  const left = (document.documentElement.clientWidth - WIDTH) / 2;
  return { left, right: left + WIDTH, top: 40, bottom: 40 };
}

function openBubble(rect) {
  const { host, root } = createOverlay('selection', `
    .box { width: ${WIDTH}px; max-width: calc(100vw - 16px); padding: 0; }
    header { display: flex; align-items: center; justify-content: space-between;
             padding: 4px 6px 4px 12px; border-bottom: 1px solid #eaeef2;
             font-size: 12px; color: #57606a; }
    button { all: unset; cursor: pointer; padding: 0 6px; font-size: 18px; line-height: 1; color: #57606a; }
    button:hover { color: #1f2328; }
    .content { padding: 8px 12px 10px; max-height: 320px; overflow: auto; }
    .loading { color: #888; }
    .error { color: #b42318; }
  `);
  const box = document.createElement('div');
  box.className = 'box';
  box.setAttribute('role', 'dialog');
  const header = document.createElement('header');
  header.textContent = 'LLM 翻譯';
  const close = document.createElement('button');
  close.type = 'button';
  close.title = '關閉';
  close.textContent = '×';
  header.append(close);
  const content = document.createElement('div');
  content.className = 'content';
  box.append(header, content);
  root.append(box);

  const viewport = document.documentElement.clientWidth;
  const left = Math.max(8, Math.min(rect.left, viewport - WIDTH - 8));
  host.style.left = `${left + window.scrollX}px`;
  host.style.top = `${rect.bottom + 8 + window.scrollY}px`;

  const onKey = (e) => { if (e.key === 'Escape') closeBubble(); };
  const onDown = (e) => { if (!e.composedPath().includes(host)) closeBubble(); };
  close.addEventListener('click', () => closeBubble());
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('mousedown', onDown, true);

  return {
    host,
    setText(text, kind) {
      content.className = `content ${kind}`;
      content.textContent = text;
    },
    close() {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown, true);
      host.remove();
    },
  };
}
