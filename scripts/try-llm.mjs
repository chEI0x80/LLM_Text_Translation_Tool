/**
 * 用 .env 中的設定，實際呼叫 LLM 伺服器翻譯幾段測試文字。
 * 用來確認提示詞與佔位符在真實模型上的效果。
 *
 *   npm run try-llm
 *
 * .env 格式：
 *   APIkey=...
 *   API_URL=http://host:port/v1
 *   MODEL=模型名稱
 */
import { readFileSync } from 'node:fs';
import { translateTexts, listModels } from '../extension/src/background/llm-client.js';

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
);
const apiUrl = env.API_URL.replace(/\/+$/, '');
// .env 的 APIkey 是 Gemini 金鑰，只在連 Gemini 時送出（組員伺服器不需要金鑰，且走未加密的 HTTP）
const apiKey = apiUrl.includes('generativelanguage.googleapis.com') ? env.APIkey : '';
const settings = { apiUrl, apiKey, model: env.MODEL };

const samples = [
  'Click <0>here</0> to sign up for our <1>free</1> newsletter.',
  'Run <0/> before committing your changes.',
  'The <0>Transformer</0> architecture was introduced in 2017 and has since become the foundation of most <1>large language models</1>.',
  'Posted by <0>admin</0> on <1>March 3, 2026</1>',
  'Privacy Policy',
];

console.log('models:', await listModels(settings));
const t0 = Date.now();
const out = await translateTexts(settings, samples, { targetLang: 'zh-TW', pageTitle: 'Tech Blog' });
console.log(`translated in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
samples.forEach((s, i) => console.log(`\n${s}\n→ ${out[i]}`));
