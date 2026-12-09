/** 目標語言清單（UIR-003）。promptName 為提示詞中給 LLM 看的語言名稱。 */
export const LANGUAGES = [
  {
    code: 'zh-TW',
    label: '繁體中文',
    // 明確要求台灣用語，避免出現「線粒體」（台灣用「粒線體」）這類大陸用詞
    promptName: 'Traditional Chinese as used in Taiwan (use Taiwanese terminology, e.g. 粒線體, 軟體, 網路, 資訊)',
  },
  { code: 'zh-CN', label: '简体中文', promptName: 'Simplified Chinese' },
  { code: 'en', label: 'English', promptName: 'English' },
  { code: 'ja', label: '日本語', promptName: 'Japanese' },
];

export function getLanguage(code) {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}
