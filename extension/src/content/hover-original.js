/**
 * CTS 1.2.5 原文提示
 *
 * FNR-013、UIR-008：滑鼠停在已翻譯的段落上一段時間後，以浮動提示框顯示原文；
 * 滑鼠移開或捲動頁面時隱藏。提示框不攔截滑鼠（pointer-events: none），不影響點擊連結。
 */
import { STATE_ATTR, BLOCK_STATE } from './original-store.js';
import { createOverlay } from './overlay.js';

const SELECTOR = `[${STATE_ATTR}="${BLOCK_STATE.TRANSLATED}"]`;
const GAP = 6;

export class HoverOriginal {
  /**
   * @param {(block: Element) => string | null} getOriginalText
   */
  constructor(getOriginalText, { delayMs = 500, maxWidth = 480 } = {}) {
    this.getOriginalText = getOriginalText;
    this.delayMs = delayMs;
    this.maxWidth = maxWidth;
    this.current = null;
    this.timer = null;
    this.overlay = null;
    this.onOver = (e) => this.handleOver(e);
    this.onOut = (e) => this.handleOut(e);
    this.onScroll = () => this.hide();
  }

  enable() {
    document.addEventListener('mouseover', this.onOver, true);
    document.addEventListener('mouseout', this.onOut, true);
    window.addEventListener('scroll', this.onScroll, true);
  }

  disable() {
    document.removeEventListener('mouseover', this.onOver, true);
    document.removeEventListener('mouseout', this.onOut, true);
    window.removeEventListener('scroll', this.onScroll, true);
    this.hide();
    this.overlay?.host.remove();
    this.overlay = null;
  }

  handleOver(e) {
    const block = e.target?.closest?.(SELECTOR) ?? null;
    if (block === this.current) return;
    this.hide();
    this.current = block;
    if (block) this.timer = setTimeout(() => this.show(block), this.delayMs);
  }

  handleOut(e) {
    if (!this.current) return;
    const to = e.relatedTarget;
    if (to && this.current.contains(to)) return; // 還在同一個段落內
    this.hide();
  }

  show(block) {
    this.timer = null;
    const text = this.getOriginalText(block);
    if (!text || !block.isConnected) return;
    const { host, box, wrap } = this.ensureOverlay();
    box.textContent = text;
    host.style.display = 'block';

    // 預設顯示在段落上方，上方空間不夠時改到下方
    const rect = block.getBoundingClientRect();
    const width = Math.min(this.maxWidth, document.documentElement.clientWidth - 16);
    wrap.style.maxWidth = `${width}px`;
    const height = wrap.offsetHeight;
    const left = Math.max(8, Math.min(rect.left, document.documentElement.clientWidth - width - 8));
    const top = rect.top - height - GAP >= 0 ? rect.top - height - GAP : rect.bottom + GAP;
    host.style.left = `${left + window.scrollX}px`;
    host.style.top = `${top + window.scrollY}px`;
  }

  hide() {
    clearTimeout(this.timer);
    this.timer = null;
    this.current = null;
    if (this.overlay) this.overlay.host.style.display = 'none';
  }

  ensureOverlay() {
    if (!this.overlay) {
      const { host, root } = createOverlay('original', `
        .box { font-size: 13px; color: #444; background: #fffef5; pointer-events: none; }
        .label { display: block; font-size: 11px; color: #888; margin-bottom: 2px; }
      `);
      host.style.pointerEvents = 'none';
      const wrap = document.createElement('div');
      wrap.className = 'box';
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = '原文';
      const box = document.createElement('div');
      wrap.append(label, box);
      root.append(wrap);
      this.overlay = { host, box, wrap };
    }
    return this.overlay;
  }
}
