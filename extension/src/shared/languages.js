/** 目標語言清單（UIR-003）。promptName 為提示詞中給 LLM 看的語言名稱。 */
export const LANGUAGES = [
  { code: 'zh-TW', label: '繁體中文', promptName: 'Traditional Chinese (Taiwan)' },
  { code: 'zh-CN', label: '简体中文', promptName: 'Simplified Chinese' },
  { code: 'en', label: 'English', promptName: 'English' },
  { code: 'ja', label: '日本語', promptName: 'Japanese' },
];

export function getLanguage(code) {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}
