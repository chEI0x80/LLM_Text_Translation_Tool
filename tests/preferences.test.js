import { describe, it, expect } from 'vitest';
import { STYLES, getStyle, normalizeGlossary, relevantTerms } from '../extension/src/shared/preferences.js';
import { buildMessages } from '../extension/src/background/llm-client.js';

describe('翻譯風格（FNR-016）', () => {
  it('提供一般、正式、口語三種風格，未知的 id 視為一般', () => {
    expect(STYLES.map((s) => s.id)).toEqual(['general', 'formal', 'casual']);
    expect(getStyle('unknown').id).toBe('general');
  });

  it('正式、口語風格會加入提示詞，一般風格不加', () => {
    const system = (style) => buildMessages(['Hi'], { targetLang: 'zh-TW', style })[0].content;
    expect(system('formal')).toContain('formal');
    expect(system('casual')).toContain('casual');
    expect(system('general')).not.toMatch(/register/);
  });
});

describe('術語表（FNR-015）', () => {
  it('整理術語表：去除空白、略過不完整的列、同一原文只保留最後一筆', () => {
    expect(normalizeGlossary([
      { source: ' API ', target: ' 應用程式介面 ' },
      { source: 'cache', target: '' },
      { source: '', target: '空' },
      { source: 'api', target: 'API 介面' },
    ])).toEqual([{ source: 'api', target: 'API 介面' }]);
  });

  it('只挑出這批文字中出現的詞條（不分大小寫）', () => {
    const glossary = [{ source: 'Service Worker', target: '服務工作執行緒' }, { source: 'cache', target: '快取' }];
    expect(relevantTerms(glossary, ['The service worker runs.'])).toEqual([glossary[0]]);
    expect(relevantTerms([], ['x'])).toEqual([]);
  });

  it('提示詞只附上用得到的詞條，並要求照指定譯詞翻譯', () => {
    const glossary = [{ source: 'extension', target: '擴充功能' }, { source: 'cache', target: '快取' }];
    const system = buildMessages(['Build an extension.'], { targetLang: 'zh-TW', glossary, style: 'formal' })[0].content;
    expect(system).toContain('extension => 擴充功能');
    expect(system).not.toContain('快取');
    expect(system).toMatch(/5\. Use a formal/);
    expect(system).toMatch(/6\. Always translate these terms/);
  });
});
