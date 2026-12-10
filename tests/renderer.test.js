import { describe, it, expect } from 'vitest';
import { toSegment } from '../extension/src/content/extractor.js';
import { buildFragment, renderTranslation, stripPlaceholders, partialText } from '../extension/src/content/renderer.js';
import { OriginalStore, STATE_ATTR } from '../extension/src/content/original-store.js';

const block = (html) => {
  document.body.innerHTML = html;
  return document.body.firstElementChild;
};

describe('renderTranslation（FNR-004）', () => {
  it('譯文覆蓋原文，連結保留 href 等屬性', () => {
    const p = block('<p>Click <a href="/signup" class="btn">here</a> to join.</p>');
    const { inlineElements } = toSegment(p);
    renderTranslation(p, '點擊<0>這裡</0>加入。', inlineElements);
    expect(p.innerHTML).toBe('點擊<a href="/signup" class="btn">這裡</a>加入。');
  });

  it('巢狀佔位符還原為巢狀元素', () => {
    const p = block('<p><b>Sign <i>up</i></b> now</p>');
    const { inlineElements } = toSegment(p);
    renderTranslation(p, '立即<0><1>註冊</1></0>', inlineElements);
    expect(p.innerHTML).toBe('立即<b><i>註冊</i></b>');
  });

  it('自閉合佔位符完整保留原元素內容（程式碼不被翻譯）', () => {
    const p = block('<p>Run <code>npm test</code> first.</p>');
    const { inlineElements } = toSegment(p);
    renderTranslation(p, '先執行<0/>。', inlineElements);
    expect(p.innerHTML).toBe('先執行<code>npm test</code>。');
  });

  it('LLM 調換佔位符順序時仍能正確還原', () => {
    const p = block('<p><a href="/a">A</a> and <a href="/b">B</a></p>');
    const { inlineElements } = toSegment(p);
    renderTranslation(p, '<1>乙</1>與<0>甲</0>', inlineElements);
    expect(p.innerHTML).toBe('<a href="/b">乙</a>與<a href="/a">甲</a>');
  });

  it('佔位符不成對時改用純文字，不會產生錯誤結構', () => {
    const p = block('<p>Click <a href="/x">here</a></p>');
    const { inlineElements } = toSegment(p);
    expect(buildFragment('點擊<0>這裡', inlineElements)).toBeNull();
    renderTranslation(p, '點擊<0>這裡', inlineElements);
    expect(p.innerHTML).toBe('點擊這裡');
  });

  it('佔位符編號不存在時改用純文字', () => {
    const p = block('<p>Hello</p>');
    renderTranslation(p, '你好<5/>', []);
    expect(p.textContent).toBe('你好');
  });

  it('stripPlaceholders 移除所有佔位符', () => {
    expect(stripPlaceholders('<0>a</0> b <1/>c')).toBe('a b c');
  });
});

describe('OriginalStore（FNR-005、RLR-004）', () => {
  it('還原後內容與原本完全一致，且是原本的節點（事件監聽保留）', () => {
    const p = block('<p>Click <a href="/x">here</a> now.</p>');
    const originalHtml = p.innerHTML;
    const link = p.querySelector('a');
    let clicked = 0;
    link.addEventListener('click', (e) => { e.preventDefault(); clicked++; });

    const store = new OriginalStore();
    const { inlineElements } = toSegment(p);
    store.replace(p, (b) => renderTranslation(b, '立即點擊<0>這裡</0>。', inlineElements));
    expect(p.getAttribute(STATE_ATTR)).toBe('translated');
    expect(p.textContent).toBe('立即點擊這裡。');

    store.restoreAll();
    expect(p.innerHTML).toBe(originalHtml);
    expect(p.hasAttribute(STATE_ATTR)).toBe(false);
    p.querySelector('a').click();
    expect(p.querySelector('a')).toBe(link);
    expect(clicked).toBe(1);
  });

  it('同一區塊覆蓋兩次，還原時回到最初的原文', () => {
    const p = block('<p>Original</p>');
    const store = new OriginalStore();
    store.replace(p, (b) => { b.textContent = '第一次'; });
    store.replace(p, (b) => { b.textContent = '第二次'; });
    store.restoreAll();
    expect(p.innerHTML).toBe('Original');
  });

  it('還原時清除等待中與失敗的標記', () => {
    const p = block('<p>Text</p>');
    const store = new OriginalStore();
    store.mark(p, 'error');
    store.restoreAll();
    expect(p.hasAttribute(STATE_ATTR)).toBe(false);
  });
});

describe('產生中的譯文（PER-001）', () => {
  it('partialText 移除佔位符與結尾沒寫完的佔位符', () => {
    expect(partialText('立即點擊<0>這裡</0>。')).toBe('立即點擊這裡。');
    expect(partialText('立即點擊<0>這裡<')).toBe('立即點擊這裡');
    expect(partialText('立即點擊<0>這裡</0')).toBe('立即點擊這裡');
    expect(partialText('立即點擊<1')).toBe('立即點擊');
  });

  it('先以純文字顯示，完成後換成含連結的譯文；還原時放回原本的節點', () => {
    const p = block('<p>Click <a href="/x">here</a> now.</p>');
    const originalHtml = p.innerHTML;
    const link = p.querySelector('a');
    const store = new OriginalStore();
    const { inlineElements } = toSegment(p);

    store.preview(p, '立即點擊');
    expect(p.getAttribute(STATE_ATTR)).toBe('streaming');
    expect(p.textContent).toBe('立即點擊');
    expect(store.originalText(p)).toBe('Click here now.');

    store.replace(p, (b) => renderTranslation(b, '立即點擊<0>這裡</0>。', inlineElements));
    expect(p.getAttribute(STATE_ATTR)).toBe('translated');
    expect(p.querySelector('a')).toBe(link);
    expect(p.textContent).toBe('立即點擊這裡。');

    store.restoreAll();
    expect(p.innerHTML).toBe(originalHtml);
    expect(p.querySelector('a')).toBe(link);
  });

  it('產生到一半失敗時 revert 放回原文', () => {
    const p = block('<p>Click <a href="/x">here</a> now.</p>');
    const originalHtml = p.innerHTML;
    const store = new OriginalStore();
    store.preview(p, '立即點');
    store.revert(p);
    expect(p.innerHTML).toBe(originalHtml);
    expect(store.originalText(p)).toBeNull();
    store.revert(p); // 沒有保存原文的區塊不受影響
    expect(p.innerHTML).toBe(originalHtml);
  });
});
