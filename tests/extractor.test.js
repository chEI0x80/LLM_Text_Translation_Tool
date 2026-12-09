import { describe, it, expect, beforeEach } from 'vitest';
import { collectBlocks, toSegment } from '../extension/src/content/extractor.js';

const page = (html) => {
  document.body.innerHTML = html;
  return document.body;
};
const texts = (blocks) => blocks.map((b) => b.textContent.trim());

describe('collectBlocks（FNR-002、FNR-003）', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('以區塊元素為翻譯單位：段落、標題、清單項目、表格儲存格', () => {
    const body = page(`
      <h1>Title</h1>
      <p>First paragraph.</p>
      <ul><li>Item one</li><li>Item two</li></ul>
      <table><tr><td>Cell</td></tr></table>`);
    expect(texts(collectBlocks(body))).toEqual(['Title', 'First paragraph.', 'Item one', 'Item two', 'Cell']);
  });

  it('外層 div 包含區塊子元素時，取內層段落而不是整個 div', () => {
    const body = page('<div><p>A paragraph.</p><p>Another one.</p></div>');
    expect(collectBlocks(body).map((b) => b.tagName)).toEqual(['P', 'P']);
  });

  it('含行內元素的段落整段視為一個單位', () => {
    const body = page('<p>Click <a href="#">here</a> to <b>continue</b>.</p>');
    const blocks = collectBlocks(body);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].tagName).toBe('P');
  });

  it('排除 script、style、pre、code、表單欄位與可編輯區（FNR-002、SFR-002）', () => {
    const body = page(`
      <script>var x = "Hello";</script>
      <style>p { color: red }</style>
      <pre>Some code text</pre>
      <code>inline code text</code>
      <textarea>User input text</textarea>
      <div contenteditable="true"><p>Editable text</p></div>
      <p>Keep me</p>`);
    expect(texts(collectBlocks(body))).toEqual(['Keep me']);
  });

  it('排除 translate="no"、.notranslate、hidden 與 aria-hidden 元素', () => {
    const body = page(`
      <p translate="no">Brand</p>
      <p class="notranslate">Brand 2</p>
      <p hidden>Hidden</p>
      <p aria-hidden="true">Decor</p>
      <p>Visible</p>`);
    expect(texts(collectBlocks(body))).toEqual(['Visible']);
  });

  it('只有數字或符號的區塊不翻譯', () => {
    const body = page('<p>12,345</p><p>—</p><p>Total</p>');
    expect(texts(collectBlocks(body))).toEqual(['Total']);
  });

  it('略過已標記翻譯狀態的區塊，避免重複翻譯', () => {
    const body = page('<p data-ltt-state="translated">已翻譯</p><p>New text</p>');
    expect(texts(collectBlocks(body))).toEqual(['New text']);
  });
});

describe('toSegment（FNR-003 佔位符）', () => {
  it('行內元素轉為成對的編號佔位符，巢狀元素依出現順序編號', () => {
    const body = page('<p>Click <a href="/x">here</a> to <b>sign <i>up</i></b> now.</p>');
    const { text, inlineElements } = toSegment(body.firstElementChild);
    expect(text).toBe('Click <0>here</0> to <1>sign <2>up</2></1> now.');
    expect(inlineElements.map((e) => e.tagName)).toEqual(['A', 'B', 'I']);
  });

  it('程式碼與換行等不翻譯的元素轉為自閉合佔位符', () => {
    const body = page('<p>Run <code>npm test</code> first.<br>Then commit.</p>');
    expect(toSegment(body.firstElementChild).text).toBe('Run <0/> first.<1/>Then commit.');
  });

  it('合併連續空白並去除前後空白', () => {
    const body = page('<p>\n   Hello\n\n   world   </p>');
    expect(toSegment(body.firstElementChild).text).toBe('Hello world');
  });
});
