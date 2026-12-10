/**
 * 目標語言清單（UIR-003）。
 * - promptName：提示詞中給 LLM 看的語言名稱。
 * - guide：這個語言的翻譯要求（用語、標點、語序），Gemini 與自訂服務使用（完整版提示詞）。
 *   實測 Gemini 會用大陸用語（線粒體、研究表明），所以繁體中文明確列出台灣用語的對照；
 *   翻成英文時要求依英文的語序重組句子，而不是逐字對應原文。
 * - brief：精簡版，自架伺服器使用。自架伺服器讀提示詞每秒只有約 60 個 token，完整版會讓第一段譯文
 *   慢 3～7 秒；而它原本就會使用台灣用語，所以只保留重點。
 */
export const LANGUAGES = [
  {
    code: 'zh-TW',
    label: '繁體中文',
    promptName: 'Traditional Chinese as used in Taiwan',
    guide: [
      'Write the way Taiwanese websites and media write, never Mainland Chinese usage.',
      'Use Taiwanese terms instead of Mainland ones (Mainland → Taiwan): 軟件→軟體, 網絡→網路, 信息→資訊/訊息, '
        + '程序 (computer program)→程式, 服務器→伺服器, 數據→資料/數據, 數據庫→資料庫, 文件 (computer file)→檔案, 視頻→影片, '
        + '質量 (quality)→品質, 默認→預設, 界面→介面, 登錄→登入, 用戶→使用者, 屏幕→螢幕, 鼠標→滑鼠, 打印→列印, 內存→記憶體, '
        + '項目 (project)→專案, 博客→部落格, 短信→簡訊, 激光→雷射, 線粒體→粒線體, 悉尼→雪梨, 新西蘭→紐西蘭.',
      'Use Taiwanese phrasing: 研究顯示 (not 研究表明), 透過 for "by means of" (not 通過).',
      'Use full-width punctuation ，。、；：？！ and 「」 for quotations.',
    ],
    brief: [
      'Use Taiwanese terms and phrasing, never Mainland usage (e.g. 軟體, 網路, 資訊, 影片, 粒線體, 研究顯示).',
      'Use full-width punctuation and 「」 for quotations.',
    ],
  },
  {
    code: 'zh-CN',
    label: '简体中文',
    promptName: 'Simplified Chinese as used in Mainland China',
    guide: [
      'Use standard Mainland Chinese terminology (软件, 网络, 信息, 视频, 用户).',
      'Use full-width punctuation ，。、；：？！ and “” for quotations.',
    ],
  },
  {
    code: 'en',
    label: 'English',
    promptName: 'English',
    guide: [
      'Write fluent, idiomatic English as a native writer would for this kind of web page.',
      'Restructure sentences into natural English word order and grammar instead of mirroring the source sentence; '
        + 'add articles and plurals where English needs them.',
      'Use American spelling, English punctuation and the established English names of places, people and organizations (e.g. 台北 → Taipei).',
    ],
    brief: ['Write fluent, idiomatic English in natural English word order instead of mirroring the source sentence.'],
  },
  {
    code: 'ja',
    label: '日本語',
    promptName: 'Japanese',
    guide: [
      'Write natural Japanese as used on Japanese websites, not a literal rendering of the source word order.',
      'Use established Japanese terms and katakana loanwords (e.g. ログイン, ダウンロード, 設定), and Japanese punctuation 、。「」.',
    ],
    brief: ['Write natural Japanese, not a literal rendering, with Japanese punctuation 、。「」.'],
  },
];

export function getLanguage(code) {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}
