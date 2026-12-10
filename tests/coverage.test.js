import { describe, it, expect, beforeEach } from 'vitest';
import { collectBlocks, toSegment, unwrapAll, attributeName } from '../extension/src/content/extractor.js';
import { renderTranslation } from '../extension/src/content/renderer.js';
import { OriginalStore } from '../extension/src/content/original-store.js';
import { looksUntranslated, partialLooksUntranslated, dropUnknownPlaceholders } from '../extension/src/background/quality.js';

const page = (html) => {
  document.body.innerHTML = html;
  return document.body;
};
const texts = (blocks) => blocks.map((b) => (attributeName(b) ? b.getAttribute(attributeName(b)) : b.textContent.trim()));

describe('擷取範圍：散落文字、按鈕與表單提示文字（FNR-002）', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('display:contents 的容器不視為隱藏（真實瀏覽器的 checkVisibility 對它回傳 false）', () => {
    // 模擬瀏覽器：沒有外框的元素（display:none、display:contents）checkVisibility 回傳 false
    Element.prototype.checkVisibility = function () {
      for (let e = this; e; e = e.parentElement) {
        const d = getComputedStyle(e).display;
        if (d === 'none' || (e === this && d === 'contents')) return false;
      }
      return true;
    };
    try {
      const body = page(`
        <section style="display:contents"><a href="/n"><div><h2>Top news headline</h2><p>Story summary</p></div></a></section>
        <div style="display:none"><p>Collapsed menu</p></div>`);
      expect(texts(collectBlocks(body))).toEqual(['Top news headline', 'Story summary']);
    } finally {
      delete Element.prototype.checkVisibility;
    }
  });

  it('區塊之間的連結與 span 也會翻譯（選單、卡片常見的結構）', () => {
    const body = page('<div><a href="/a">Home page</a><span>Latest news</span><div><p>Body text</p></div></div>');
    expect(texts(collectBlocks(body))).toEqual(['Home page', 'Latest news', 'Body text']);
  });

  it('散落在區塊之間的文字包成一段翻譯，還原時拆掉包裝、結構不變', () => {
    const body = page('<div>Intro text <b>bold</b><p>Para</p>Tail words</div>');
    const original = body.innerHTML;
    const blocks = collectBlocks(body);
    expect(texts(blocks)).toEqual(['Intro text bold', 'Para', 'Tail words']);
    expect(blocks[0].hasAttribute('data-ltt-wrap')).toBe(true);
    unwrapAll(body);
    expect(body.innerHTML).toBe(original);
  });

  it('按鈕文字與下拉選單選項要翻譯', () => {
    const body = page(`
      <div><button type="button">Sign in</button><div><p>Text</p></div></div>
      <select><option>First choice</option><option>Second choice</option></select>`);
    expect(texts(collectBlocks(body))).toEqual(['Sign in', 'Text', 'First choice', 'Second choice']);
  });

  it('段落中的按鈕一起翻譯（成對佔位符），不再整個保留原文', () => {
    const body = page('<p>Leave a comment: <button>Like</button></p>');
    const [p] = collectBlocks(body);
    expect(toSegment(p).text).toBe('Leave a comment: <0>Like</0>');
  });

  it('翻譯按鈕標籤與輸入框提示文字，但不讀取使用者輸入的內容（SFR-002）', () => {
    const body = page(`
      <form>
        <input type="submit" value="Send message">
        <input type="text" placeholder="Your name" value="Typed by user">
        <input type="password" placeholder="Password here">
        <textarea placeholder="Write something">User wrote this</textarea>
        <input type="text" value="No placeholder">
      </form>`);
    const blocks = collectBlocks(body);
    expect(texts(blocks)).toEqual(['Send message', 'Your name', 'Write something']);
    expect(blocks.map((b) => toSegment(b).attr)).toEqual(['value', 'placeholder', 'placeholder']);
    expect(toSegment(blocks[1]).text).toBe('Your name');
  });

  it('段落內輸入框的提示文字也會翻譯', () => {
    const body = page('<p>Search: <input placeholder="Type keywords"></p>');
    expect(texts(collectBlocks(body))).toEqual(['Search:', 'Type keywords']);
  });
});

describe('翻譯期間按鈕仍可使用、還原完全一致（FNR-004、RLR-004）', () => {
  it('段落中的按鈕重複使用原本的元素，事件監聽保留；還原後內容與原本相同', () => {
    const p = page('<p>Leave a comment: <button id="like">Like</button></p>').firstElementChild;
    const original = p.innerHTML;
    const button = p.querySelector('button');
    let clicks = 0;
    button.addEventListener('click', () => { clicks++; });
    const store = new OriginalStore();
    const { inlineElements } = toSegment(p);
    store.replace(p, (b) => renderTranslation(b, '留言：<0>讚</0>', inlineElements));
    expect(p.querySelector('button')).toBe(button);
    expect(button.textContent).toBe('讚');
    button.click();
    expect(clicks).toBe(1);
    expect(store.originalText(p)).toBe('Leave a comment: Like');
    store.restoreAll();
    expect(p.innerHTML).toBe(original);
  });

  it('同一個佔位符出現兩次時，第二次使用複製的元素', () => {
    const p = page('<p>Go <a href="/x">here</a></p>').firstElementChild;
    const link = p.querySelector('a');
    const { inlineElements } = toSegment(p);
    renderTranslation(p, '<0>這裡</0>或<0>那裡</0>', inlineElements);
    const links = p.querySelectorAll('a');
    expect(links).toHaveLength(2);
    expect(links[0]).toBe(link);
    expect(links[1].getAttribute('href')).toBe('/x');
  });

  it('佔位符錯誤改用純文字時，原本的元素內容不被清空', () => {
    const p = page('<p>Go <a href="/x">here</a> now</p>').firstElementChild;
    const store = new OriginalStore();
    const { inlineElements } = toSegment(p);
    store.replace(p, (b) => renderTranslation(b, '去<0>這裡</1>', inlineElements));
    expect(p.textContent).toBe('去這裡');
    store.restoreAll();
    expect(p.innerHTML).toBe('Go <a href="/x">here</a> now');
  });

  it('表單屬性的譯文寫回屬性，還原時恢復原值', () => {
    const input = page('<input type="submit" value="Send">').firstElementChild;
    const store = new OriginalStore();
    store.replaceAttr(input, 'value', '送出');
    expect(input.getAttribute('value')).toBe('送出');
    expect(store.originalText(input)).toBe('Send');
    store.restoreAll();
    expect(input.getAttribute('value')).toBe('Send');
    expect(input.hasAttribute('data-ltt-state')).toBe(false);
  });
});

describe('looksUntranslated（譯文品質檢查）', () => {
  it('翻成中文、日文時，多個英文單字的原文沒有任何中日文字就視為沒翻譯', () => {
    expect(looksUntranslated('Copyright 2026. All rights reserved.', 'Copyright 2026. All rights reserved.', 'zh-TW')).toBe(true);
    expect(looksUntranslated('All rights reserved.', '版權所有。', 'zh-TW')).toBe(false);
    expect(looksUntranslated('Read the docs', 'ドキュメントを読む', 'ja')).toBe(false);
  });

  it('單一單字（品牌、人名）、目標語言為英文、原文已是中文時不重新翻譯', () => {
    expect(looksUntranslated('GitHub', 'GitHub', 'zh-TW')).toBe(false);
    expect(looksUntranslated('Hello world', 'Hello world', 'en')).toBe(false);
    expect(looksUntranslated('已經是中文 text here', '已經是中文 text here', 'zh-TW')).toBe(false);
  });

  it('佔位符不影響判斷', () => {
    expect(looksUntranslated('Click <0>here</0> now', 'Click <0>here</0> now', 'zh-CN')).toBe(true);
  });
});

describe('partialLooksUntranslated（產生中的譯文是否先顯示）', () => {
  it('中文、日文譯文出現中日文字後才顯示', () => {
    expect(partialLooksUntranslated('Copyright 2026. All rights', 'Copyright', 'zh-TW')).toBe(true);
    expect(partialLooksUntranslated('Copyright 2026. All rights', '版權', 'zh-TW')).toBe(false);
    expect(partialLooksUntranslated('Wikipedia is a free encyclopedia', 'Wikipedia 是', 'zh-TW')).toBe(false);
  });

  it('其他語言：與原文開頭相同時視為照抄', () => {
    expect(partialLooksUntranslated('Hello world again', 'Hello wor', 'fr')).toBe(true);
    expect(partialLooksUntranslated('Hello world again', 'Bonjour', 'fr')).toBe(false);
    expect(partialLooksUntranslated('Hello world', 'Hello', 'en')).toBe(false);
  });
});

describe('dropUnknownPlaceholders（移除原文沒有的佔位符）', () => {
  it('原文沒有佔位符時全部移除，原文有的保留', () => {
    expect(dropUnknownPlaceholders('Download the software.', '下載<0>軟體</0>。')).toBe('下載軟體。');
    expect(dropUnknownPlaceholders('Run <0/> now.', '立即執行<0/>和<1/>。')).toBe('立即執行<0/>和。');
    expect(dropUnknownPlaceholders('Click <0>here</0>.', '點選<0>這裡</0>。')).toBe('點選<0>這裡</0>。');
  });
});
