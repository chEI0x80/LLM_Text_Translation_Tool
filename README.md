# LLM Text Translation Tool

以大型語言模型（LLM）為翻譯核心的 Chrome 擴充功能，將網頁文字直接以譯文覆蓋原文，提供比傳統機器翻譯更貼近上下文的翻譯結果。

> 軟體工程課程期末專案。文件：[需求規格 SRS](docs/SRS_LTT_v1.0.docx)、[系統設計 SDD](docs/SDD_LTT_v1.0.docx)、[測試案例與報告 STD](docs/STD_LTT_v1.0.docx)。

## 功能（v0.2）

- 整頁翻譯，譯文直接覆蓋原文；連結、粗體等格式保留，程式碼與表單欄位不翻譯
- 只翻譯畫面附近的段落，捲動或頁面動態載入新內容時自動翻譯
- 一鍵還原原文；滑鼠停在譯文上時顯示原文
- 選取文字後按右鍵「用 LLM 翻譯選取的文字」，在選取處顯示譯文
- 翻譯快取：翻譯過的內容保存在本機，再次翻譯時立即顯示
- 術語表與翻譯風格（一般／正式／口語）
- 目標語言：繁體中文、簡體中文、英文、日文
- 支援任何 OpenAI 相容 API 的 LLM 服務（本地伺服器或雲端服務）

## 安裝

1. 取得擴充功能：從 [Releases](https://github.com/chEI0x80/LLM_Text_Translation_Tool/releases) 下載 `ltt-extension-v*.zip` 並解壓縮，或 clone 本專案（使用其中的 `extension` 資料夾）。
2. 開啟 Chrome，進入 `chrome://extensions`，打開右上角「開發人員模式」。
3. 點「載入未封裝項目」，選擇解壓縮後的資料夾（或專案中的 `extension` 資料夾）。

## 設定

1. 點擊工具列上的擴充功能圖示，按「設定」。
2. 選擇 LLM 服務：
   - **自架 LLM 伺服器（預設）**：輸入伺服器的 API URL（例如 `http://伺服器位址:埠號/v1`），模型名稱可按「測試連線」自動帶入；伺服器不需要金鑰時 API Key 留空。本專案使用組員架設的伺服器，網址請向組員取得。
   - **Google Gemini（備援）**：網址與模型會自動帶入，只需貼上在 [Google AI Studio](https://aistudio.google.com) 申請的 API Key。
   - **自訂**：其他相容 OpenAI API 的服務。
3. 按「測試連線」。瀏覽器詢問是否允許連線到該伺服器時，請選擇允許。

API Key 只儲存在你自己的瀏覽器中，不會寫進程式碼或上傳。

設定頁下方還有：

- **翻譯偏好**：翻譯風格、是否在滑鼠停留時顯示原文、術語表（例如指定「service worker」一律譯為「服務工作執行緒」）。變更後自動儲存。
- **翻譯快取**：顯示已保存的譯文數量，可清除。更換 LLM 服務、模型、翻譯風格或相關術語後，會自動重新翻譯。

## 使用

開啟要翻譯的網頁，點擊擴充功能圖示，選擇目標語言後按「翻譯此頁」。

- 只會翻譯畫面附近的段落，其餘段落在捲動到時自動翻譯，節省等待時間與 LLM 用量。
- 翻譯中的段落呈半透明，完成後替換為譯文；翻譯失敗的段落保留原文並以紅色虛線標示。
- 按「顯示原文」可還原；只想看某一段的原文時，把滑鼠停在該段上即可。
- 選取文字後按右鍵「用 LLM 翻譯選取的文字」，結果顯示在選取處下方（按 Esc 或點其他地方關閉）。

| 服務 | 速度（實測） |
|---|---|
| 自架伺服器（組員架設，主要服務） | 10 段約 38 秒；14 段的測試頁約 28～42 秒；翻譯過的頁面（快取）0.5 秒內 |
| Gemini `gemini-3.5-flash-lite`（備援） | 8 段約 1.3 秒；191 段約 6 秒 |

本專案選擇以自架伺服器為主要服務：實測翻譯品質較好，也是與市面翻譯工具的差異。速度是目前的主要改進目標。

Gemini 免費方案每分鐘最多 15 個請求，超過時系統會依 Gemini 指定的時間自動等待後重試。

## 專案結構

```
extension/                 擴充功能本體（直接載入 Chrome）
  manifest.json
  src/
    popup/                 UI 1.1.1 彈出視窗
    options/               UI 1.1.2 設定頁
    content/               CTS 1.2 網頁內容處理（擷取、覆蓋、還原）
    background/            BGS 1.3 翻譯服務（排程、LLM 用戶端、回應解析）
    shared/                共用的訊息定義、設定、語言清單、翻譯偏好
tests/                     單元測試（Vitest）
scripts/                   開發用腳本
docs/                      SRS、SDD、STD 文件；docs/src 為產生文件的程式
```

程式中的註解標示對應的 SRS 需求編號（例如 `FNR-004`），方便追溯。

## 開發

```bash
npm install            # 安裝開發工具
npm test               # 執行單元測試
npm run try-llm        # 用 .env 的設定實際呼叫 LLM 翻譯幾段文字
npm run package        # 打包成 dist/ltt-extension-v<版本>.zip（DLR-003）
node scripts/e2e-smoke.mjs   # 在 Chromium 中載入擴充功能，實際翻譯測試頁面並還原
```

`try-llm` 與 `e2e-smoke` 需要在專案根目錄建立 `.env`（已被 `.gitignore` 排除，不會上傳）：

```
APIkey=你的金鑰
API_URL=http://伺服器位址:埠號/v1
MODEL=模型名稱
```

`e2e-smoke` 第一次執行前需先下載瀏覽器：`npx playwright install chromium`。
