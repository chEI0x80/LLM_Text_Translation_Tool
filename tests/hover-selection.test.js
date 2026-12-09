import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HoverOriginal } from '../extension/src/content/hover-original.js';
import { OriginalStore } from '../extension/src/content/original-store.js';
import { showSelectionTranslation, closeBubble } from '../extension/src/content/selection-bubble.js';
import { MSG } from '../extension/src/shared/messages.js';

const overlay = (kind) => document.querySelector(`[data-ltt-ui="${kind}"]`);
const over = (target, relatedTarget = null) =>
  target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget }));
const out = (target, relatedTarget = null) =>
  target.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget }));

describe('原文提示（FNR-013、UIR-008）', () => {
  let store;
  let hover;
  let block;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<p id="p">Hello <b>big</b>   world</p><p id="other">Other</p>';
    block = document.getElementById('p');
    store = new OriginalStore();
    store.replace(block, (b) => { b.innerHTML = '你好<b>大</b>世界'; });
    hover = new HoverOriginal((b) => store.originalText(b), { delayMs: 500 });
    hover.enable();
  });
  afterEach(() => {
    hover.disable();
    vi.useRealTimers();
  });

  it('保存的原文可取出為純文字（合併空白）', () => {
    expect(store.originalText(block)).toBe('Hello big world');
    expect(store.originalText(document.getElementById('other'))).toBeNull();
  });

  it('滑鼠停留一段時間後顯示原文', () => {
    over(block.querySelector('b'));
    vi.advanceTimersByTime(499);
    expect(overlay('original')).toBeNull();
    vi.advanceTimersByTime(1);
    const host = overlay('original');
    expect(host.style.display).toBe('block');
    expect(host.shadowRoot.textContent).toContain('Hello big world');
  });

  it('滑鼠移開就隱藏；在段落內移動不會隱藏', () => {
    over(block);
    vi.advanceTimersByTime(500);
    out(block, block.querySelector('b'));
    expect(overlay('original').style.display).toBe('block');
    out(block, document.getElementById('other'));
    expect(overlay('original').style.display).toBe('none');
  });

  it('還沒顯示就移開則不顯示；未翻譯的段落不顯示', () => {
    over(block);
    out(block, document.body);
    over(document.getElementById('other'));
    vi.advanceTimersByTime(1000);
    expect(overlay('original')).toBeNull();
  });

  it('停用後移除提示框', () => {
    over(block);
    vi.advanceTimersByTime(500);
    hover.disable();
    expect(overlay('original')).toBeNull();
  });
});

describe('選取文字翻譯（FNR-017）', () => {
  beforeEach(() => {
    document.body.innerHTML = '<p id="p">Select this sentence.</p>';
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('p'));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  afterEach(() => closeBubble());

  const content = () => overlay('selection')?.shadowRoot.querySelector('.content');

  it('送出頁面上選取的文字，先顯示翻譯中，再顯示結果', async () => {
    let resolve;
    const send = vi.fn(() => new Promise((r) => { resolve = r; }));
    const done = showSelectionTranslation({ targetLang: 'ja', text: 'fallback' }, send);
    expect(send).toHaveBeenCalledWith({ type: MSG.TRANSLATE_TEXT, text: 'Select this sentence.', targetLang: 'ja' });
    expect(content().textContent).toBe('翻譯中…');
    resolve({ ok: true, text: 'この文を選択してください。' });
    await done;
    expect(content().textContent).toBe('この文を選択してください。');
    expect(content().className).toContain('result');
  });

  it('翻譯失敗時顯示錯誤訊息', async () => {
    await showSelectionTranslation({ targetLang: 'zh-TW' }, async () => ({ ok: false, error: '尚未設定 LLM 服務' }));
    expect(content().textContent).toBe('尚未設定 LLM 服務');
    expect(content().className).toContain('error');
  });

  it('頁面上取不到選取內容時，使用右鍵選單提供的文字', async () => {
    getSelection().removeAllRanges();
    const send = vi.fn(async () => ({ ok: true, text: '譯文' }));
    await showSelectionTranslation({ targetLang: 'zh-TW', text: 'From menu' }, send);
    expect(send.mock.calls[0][0].text).toBe('From menu');
  });

  it('按 Esc、點擊視窗外或按 × 關閉', async () => {
    const send = async () => ({ ok: true, text: '譯文' });
    await showSelectionTranslation({}, send);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(overlay('selection')).toBeNull();

    await showSelectionTranslation({}, send);
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
    expect(overlay('selection')).toBeNull();

    await showSelectionTranslation({}, send);
    overlay('selection').shadowRoot.querySelector('button').click();
    expect(overlay('selection')).toBeNull();
  });
});
