"""需求追溯資料：設計元件、測試案例，以及每項需求對應的元件、測試與狀態。

SDD（設計文件）與 STD（測試文件）共用這份資料，需求內容則直接從 SRS 讀取，
所以三份文件的編號會一致。新增功能或測試時，請同步更新這裡。
"""
import re
from docx import Document

# ---------------------------------------------------------------------------
# 設計元件（SDD 第 3 章）
# ---------------------------------------------------------------------------
COMPONENTS = [
    # id, 名稱, 原始碼, 職責
    ("UI 1.1.1", "Popup 彈出視窗", "extension/src/popup/",
     "翻譯／還原按鈕、目標語言選單、狀態與進度顯示；按下翻譯時才注入 Content Script。"),
    ("UI 1.1.2", "Options 設定頁", "extension/src/options/",
     "LLM 服務選單、各服務分開保存的網址／金鑰／模型、必填與金鑰防呆檢查、連線測試。"),
    ("CTS 1.2", "Content Script 主控", "extension/src/content/main.js、loader.js",
     "接收 Popup 指令、管理頁面翻譯狀態、透過 port 與 Background 交換段落與譯文。"),
    ("CTS 1.2.1", "文字擷取器", "extension/src/content/extractor.js",
     "找出翻譯單位（區塊元素），排除不翻譯內容，將行內元素轉為編號佔位符。"),
    ("CTS 1.2.2", "譯文渲染器", "extension/src/content/renderer.js",
     "解析譯文中的佔位符並重建 DOM，覆蓋原文；佔位符錯誤時改用純文字。"),
    ("CTS 1.2.3", "原文管理器", "extension/src/content/original-store.js",
     "保存原始節點、標記段落狀態（pending／translated／error）、還原原文。"),
    ("CTS 1.2.4", "頁面監聽器", "extension/src/content/page-monitor.js",
     "以 IntersectionObserver 偵測段落接近畫面（ViewportQueue），並提供預先翻譯與畫面優先排序；以 MutationObserver 偵測動態新增的內容（DomWatcher）。"),
    ("CTS 1.2.5", "原文提示", "extension/src/content/hover-original.js、overlay.js",
     "滑鼠停在已翻譯段落上時，以浮動提示框顯示原文。"),
    ("CTS 1.2.6", "選取文字翻譯", "extension/src/content/selection-bubble.js、overlay.js",
     "右鍵選單翻譯選取文字時，在選取處下方顯示翻譯結果。"),
    ("BGS 1.3", "Background 主控", "extension/src/background/service-worker.js",
     "接收段落、查詢快取、依服務分批、控制同時請求數、逐批回傳譯文；右鍵選單與選取文字翻譯；連線測試與快取管理。"),
    ("BGS 1.3.1", "翻譯排程器", "extension/src/background/scheduler.js",
     "依段落數與字元數上限分批（makeBatches），限制同時執行的請求數（createLimiter）。"),
    ("BGS 1.3.2", "LLM 用戶端", "extension/src/background/llm-client.js",
     "組合提示詞、呼叫 OpenAI 相容 API、逾時／重試／請求次數限制處理、金鑰把關。"),
    ("BGS 1.3.3", "回應解析器", "extension/src/background/response-parser.js",
     "清除程式碼框與思考內容，解析並驗證 JSON 譯文陣列。"),
    ("BGS 1.3.4", "翻譯快取", "extension/src/background/cache.js",
     "以原文＋目標語言＋模型（另含服務網址、翻譯風格、相關術語）的雜湊為鍵，將譯文保存於 chrome.storage.local，超過上限時刪除最久未用的譯文。"),
    ("SHR", "共用模組", "extension/src/shared/",
     "messages.js 訊息定義、settings.js 設定讀寫、providers.js 服務預設、languages.js 語言清單、preferences.js 翻譯風格與術語表、key-guard.js 金鑰防呆、inject.js 注入 Content Script。"),
]

# ---------------------------------------------------------------------------
# 測試案例（STD 第 3 章）
#   kind: U 單元、E 端對端、M 人工、P 效能、Q 品質、I 審查
#   status: 通過／未通過／未達標／待執行／部分執行／未實作
# ---------------------------------------------------------------------------
def tc(id, name, reqs, method, expected, result, status, kind=None):
    return dict(id=id, name=name, reqs=reqs, method=method, expected=expected,
                result=result, status=status, kind=kind or id.split("-")[1][0])


UNIT = "tests/"
TEST_CASES = [
    # ---------------- 單元測試（Vitest，14 個檔案、115 個測試全部通過） ----------------
    tc("TC-U01", "翻譯單位擷取", "FNR-003",
       f"{UNIT}extractor.test.js：段落、標題、清單、表格儲存格；外層 div 含段落時取內層；含行內元素的段落整段為一單位",
       "每個區塊元素各為一個翻譯單位", "3/3 通過", "通過"),
    tc("TC-U02", "排除不翻譯內容", "FNR-002、SFR-002",
       f"{UNIT}extractor.test.js：script、style、pre、code、textarea、contenteditable、translate=\"no\"、hidden、只有數字符號的區塊",
       "這些內容不被擷取", "3/3 通過", "通過"),
    tc("TC-U03", "避免重複翻譯", "FNR-002",
       f"{UNIT}extractor.test.js：已標記 data-ltt-state 的區塊", "略過已處理的區塊", "1/1 通過", "通過"),
    tc("TC-U04", "佔位符轉換", "FNR-003",
       f"{UNIT}extractor.test.js：<p>Click <a>here</a> to <b>sign <i>up</i></b></p>；含 <code>、<br>；多餘空白",
       "轉為 Click <0>here</0> to <1>sign <2>up</2></1>；程式碼轉為 <n/>；空白合併", "3/3 通過", "通過"),
    tc("TC-U05", "譯文覆蓋與屬性保留", "FNR-004",
       f"{UNIT}renderer.test.js：含連結、巢狀元素的譯文；LLM 調換佔位符順序",
       "譯文覆蓋原文，連結 href 與 class 保留，巢狀與順序正確", "3/3 通過", "通過"),
    tc("TC-U06", "不翻譯元素保留", "FNR-004、FNR-002",
       f"{UNIT}renderer.test.js：譯文含 <0/>（對應 <code>npm test</code>）", "程式碼內容原樣保留", "1/1 通過", "通過"),
    tc("TC-U07", "佔位符異常處理", "FNR-004、RLR-001",
       f"{UNIT}renderer.test.js：佔位符不成對、編號不存在", "改用純文字顯示，不產生錯誤結構", "3/3 通過", "通過"),
    tc("TC-U08", "原文還原", "FNR-005、RLR-004",
       f"{UNIT}renderer.test.js：覆蓋後還原；同一區塊覆蓋兩次；失敗標記",
       "內容與原本完全相同，且是原本的節點（事件監聽保留），標記清除", "3/3 通過", "通過"),
    tc("TC-U09", "LLM 回應解析", "FNR-008",
       f"{UNIT}response-parser.test.js：純 JSON、```json 程式碼框、<think> 思考內容、前後有說明文字",
       "正確取出譯文陣列", "4/4 通過", "通過"),
    tc("TC-U10", "回應格式錯誤偵測", "FNR-008",
       f"{UNIT}response-parser.test.js：段落數不符、找不到陣列、JSON 錯誤、非字串元素",
       "丟出 ParseError，觸發重試", "2/2 通過", "通過"),
    tc("TC-U11", "批次分割", "FNR-007",
       f"{UNIT}scheduler.test.js：依段落數上限、字元數上限、單段超過上限、空輸入",
       "每批不超過上限；超長段落自成一批", "4/4 通過", "通過"),
    tc("TC-U12", "同時請求數上限", "PER-004、RLR-002",
       f"{UNIT}scheduler.test.js：7 個工作、上限 3；執行順序；其中一個失敗",
       "同時最多 3 個；依送入順序執行；失敗不影響其他工作", "3/3 通過", "通過"),
    tc("TC-U13", "API 請求格式與提示詞", "EIR-001、FNR-014、MTR-002",
       f"{UNIT}llm-client.test.js：buildMessages、translateTexts（模擬 fetch）",
       "以 Bearer Token POST /chat/completions；提示詞含目標語言、段落數、頁面標題、台灣用語", "3/3 通過", "通過"),
    tc("TC-U14", "失敗重試", "FNR-008、RLR-003",
       f"{UNIT}llm-client.test.js：第一次格式錯誤第二次成功；三次都錯；HTTP 401",
       "格式錯誤重試最多 2 次；401 不重試", "3/3 通過", "通過"),
    tc("TC-U15", "逾時與連線失敗", "RLR-001",
       f"{UNIT}llm-client.test.js：伺服器不回應（逾時 20ms）；fetch 失敗",
       "丟出「未回應」／LlmError，不會卡住", "2/2 通過", "通過"),
    tc("TC-U16", "請求次數限制處理", "RLR-005",
       f"{UNIT}llm-client.test.js：HTTP 429「retry in 0.01s」；等待次數用完；PerDay；Retry-After 600 秒",
       "依指定秒數等待後重試且不佔重試次數；每日額度用完或等待過久時直接回報", "4/4 通過", "通過"),
    tc("TC-U17", "連線測試 API", "EIR-002",
       f"{UNIT}llm-client.test.js：/models 正常回應；HTTP 404", "回傳模型列表；404 提示檢查網址", "2/2 通過", "通過"),
    tc("TC-U18", "只翻譯畫面附近的段落", "FNR-010",
       f"{UNIT}page-monitor.test.js（模擬 IntersectionObserver）：監測範圍、合併送出、只送一次、離開畫面、停止監聽、文件順序",
       "只送出進入範圍的段落，依文件順序合併送出，每段一次", "6/6 通過", "通過"),
    tc("TC-U19", "LLM 服務設定", "EIR-004、FNR-007",
       f"{UNIT}providers.test.js：依 provider、依網址判斷、預設服務、批次大小",
       "正確取得服務；預設為自架伺服器；Gemini 批次大於自架伺服器", "5/5 通過", "通過"),
    tc("TC-U20", "金鑰防呆", "SFR-004",
       f"{UNIT}key-guard.test.js：Google 金鑰新舊格式、Google 網址判斷、LLM 用戶端把關",
       "Google 金鑰不會送到其他伺服器，且完全不發出請求", "4/4 通過", "通過"),

    tc("TC-U21", "翻譯快取鍵", "FNR-011",
       f"{UNIT}cache.test.js：相同條件；原文、目標語言、模型、服務、風格不同；只有相關術語影響鍵",
       "條件相同時鍵相同，任一條件不同時鍵不同；與這段文字無關的術語不影響鍵", "3/3 通過", "通過"),
    tc("TC-U22", "快取存取、保存與清除", "FNR-011、IIR-006",
       f"{UNIT}cache.test.js：讀寫、保存到 storage 後重新載入、超過上限、清除、同時讀取；"
       f"{UNIT}service-worker.test.js：快取資訊與清除訊息",
       "重新載入後仍可讀出；多次寫入合併成一次保存；超過上限時刪除最久未用者；清除後筆數為 0", "6/6 通過", "通過"),
    tc("TC-U23", "快取命中流程", "FNR-011、PER-003",
       f"{UNIT}service-worker.test.js（模擬 chrome API 與 LLM）：同一頁翻譯兩次；部分命中；換翻譯風格",
       "第二次不送出 LLM 請求，命中的段落立即回傳；部分命中時只送出未命中段落；換風格後重新翻譯", "3/3 通過", "通過"),
    tc("TC-U24", "翻譯風格", "FNR-016",
       f"{UNIT}preferences.test.js：風格清單；提示詞內容",
       "提供一般、正式、口語；正式與口語會加入提示詞，一般不加", "2/2 通過", "通過"),
    tc("TC-U25", "術語表", "FNR-015",
       f"{UNIT}preferences.test.js：整理術語表；挑出用得到的詞條；提示詞內容",
       "略過不完整的列、重複原文取最後一筆；提示詞只附上這批文字用得到的詞條", "3/3 通過", "通過"),
    tc("TC-U26", "動態內容偵測", "FNR-012",
       f"{UNIT}dynamic-content.test.js：新增內容；本系統造成的變動；停止監測；浮動元件內的文字",
       "新增內容時通知且合併多次變動；覆蓋譯文與浮動元件不觸發；浮動元件的文字不會被擷取", "4/4 通過", "通過"),
    tc("TC-U27", "原文提示", "FNR-013、UIR-008",
       f"{UNIT}hover-selection.test.js：取出原文；停留 500ms 後顯示；移開隱藏；未翻譯段落；停用",
       "停留後以提示框顯示原文，移開或停用後隱藏；未翻譯的段落不顯示", "5/5 通過", "通過"),
    tc("TC-U28", "選取文字翻譯結果視窗", "FNR-017",
       f"{UNIT}hover-selection.test.js：送出選取文字；失敗訊息；備用文字；Esc／點擊外面／× 關閉",
       "先顯示「翻譯中…」再顯示譯文；失敗時顯示錯誤；三種方式都能關閉", "4/4 通過", "通過"),
    tc("TC-U29", "右鍵選單與選取文字翻譯", "FNR-017",
       f"{UNIT}service-worker.test.js：TRANSLATE_TEXT 訊息；安裝時建立選單；點選選單",
       "回傳譯文且第二次使用快取，空白與超過 4,000 字時回報錯誤；建立「用 LLM 翻譯選取的文字」選單；點選後注入並送出 SHOW_SELECTION",
       "3/3 通過", "通過"),
    tc("TC-U30", "快取讀寫失敗", "RLR-001",
       f"{UNIT}service-worker.test.js：chrome.storage 讀寫翻譯快取時丟出錯誤",
       "視為沒有快取，翻譯照常完成", "1/1 通過", "通過"),
    tc("TC-U31", "串流回應", "PER-001、FNR-008",
       f"{UNIT}streaming.test.js：任意位置斷開的片段、跳脫字元、思考內容與程式碼框、伺服器不支援串流、重試；"
       "service-worker.test.js：串流時每段各自回傳",
       "每段譯文完成即回報且只回報一次；不支援串流時照常翻譯；整批完成後仍驗證段落數", "8/8 通過", "通過"),
    tc("TC-U33", "零碎段落排隊合併", "FNR-007",
       f"{UNIT}scheduler.test.js：takeBatch 依上限取出、遇到不同翻譯條件停止；"
       "service-worker.test.js：請求進行中送來三個各只有一個標題的訊息；分頁關閉",
       "請求進行中送來的段落合併成下一個請求；關閉分頁後佇列中的段落不再送出", "5/5 通過", "通過"),
    tc("TC-U34", "預先翻譯與畫面優先", "PER-001、FNR-010",
       f"{UNIT}page-monitor.test.js（指定元素位置）：takeAhead 距離與數量上限、已取出不再送出、隱藏元素；sortByViewportPriority",
       "只預先取出畫面下方指定距離內的段落；畫面上的段落最優先，已捲過的最後", "4/4 通過", "通過"),
    tc("TC-U32", "依服務限制同時請求數", "PER-004",
       f"{UNIT}providers.test.js、service-worker.test.js：自架伺服器翻譯 20 段（3 批）",
       "自架伺服器同時只有 1 個請求，等回覆後才送下一批；各服務上限不超過 3", "2/2 通過", "通過"),

    # ---------------- 端對端測試（Playwright，scripts/e2e-smoke.mjs，32 項檢查） ----------------
    tc("TC-E01", "整頁翻譯", "FNR-001、IIR-001、IIR-003、IIR-004、EIR-001",
       "1. 載入擴充功能並開啟測試頁 tests/fixtures/sample.html（14 段）\n2. 注入 Content Script，送出翻譯指令\n3. 等待翻譯完成",
       "狀態為「已翻譯」，沒有失敗段落", "14/14 段翻譯完成（自架伺服器 31.8 秒；第一段 5.5 秒出現）", "通過"),
    tc("TC-E02", "譯文覆蓋與連結保留", "FNR-004",
       "接續 TC-E01，檢查標題與連結", "標題為中文；連結 href 不變", "2/2 通過", "通過"),
    tc("TC-E03", "不翻譯內容保留", "FNR-002、FNR-003、SFR-002",
       "接續 TC-E01，檢查行內程式碼、程式碼區塊、textarea", "內容與原文相同", "3/3 通過", "通過"),
    tc("TC-E04", "還原原文", "FNR-005、RLR-004、IIR-002",
       "1. 送出還原指令\n2. 比對 body 的 HTML\n3. 點擊頁面上的按鈕", "HTML 與翻譯前完全相同；按鈕事件仍有效", "2/2 通過", "通過"),
    tc("TC-E05", "只翻譯畫面附近", "FNR-010、PER-001",
       "1. 開啟長頁面（120 段，每 4 段一個短標題，共 150 段）並翻譯\n2. 等待翻譯完成（含預先翻譯）",
       "第一段已翻譯、最後一段尚未翻譯，沒有失敗",
       "3/3 通過（自架伺服器：第一段 4.2 秒出現；畫面附近與預先翻譯共 87 段，合併為 7 個請求）", "通過"),
    tc("TC-E06", "逐步捲動後翻譯", "FNR-010、FNR-007",
       "1. 每 250 毫秒往下捲 150 像素直到底部\n2. 等待翻譯完成\n3. 記錄捲動期間每個 LLM 請求的段落數",
       "最後一段已翻譯，沒有失敗；零碎段落合併送出（只有一兩段的請求最多 1 個）",
       "3/3 通過（自架伺服器：其餘 63 段合併為 5 個請求：14、14、13、14、8 段）\n"
       "修改前同一情境：第一個畫面 43 段拆成 18 個請求，其中 13 個只有 1 段", "通過"),
    tc("TC-E07", "Gemini 設定欄位", "UIR-005、FNR-009",
       "1. 開啟設定頁，選 Google Gemini\n2. 清空 API Key 後按儲存", "只顯示 API Key；未填時提示「請貼上 API Key」且不儲存",
       "2/2 通過", "通過"),
    tc("TC-E08", "切換服務不沿用金鑰", "SFR-004、UIR-005",
       "1. 在 Gemini 輸入金鑰（不儲存）\n2. 切到自架伺服器\n3. 切回 Gemini",
       "自架伺服器的金鑰欄位為空、網址還原；切回 Gemini 時金鑰還原", "2/2 通過", "通過"),
    tc("TC-E09", "金鑰與網址防呆", "SFR-004",
       "1. 自架伺服器填入 Gemini 格式金鑰後儲存\n2. 改填 Gemini 網址後儲存", "兩者皆擋下並提示，設定不變", "2/2 通過", "通過"),
    tc("TC-E10", "必填欄位", "UIR-005",
       "選「自訂」，不填 API URL 即儲存", "顯示空白網址欄位；提示「請輸入 API URL」", "2/2 通過", "通過"),

    tc("TC-E11", "使用快取再次翻譯", "FNR-011、PER-003",
       "1. 還原測試頁後再按一次翻譯\n2. 計算到所有段落完成的時間，並記錄 Background 送出的 LLM 請求數",
       "快取命中的段落不送出 LLM 請求，且 0.5 秒內顯示", "2/2 通過：0.5 秒時快取命中的 13 段已全部顯示；只有上次 LLM 未翻譯的頁尾 1 段重新送出（譯文與原文相同時不快取）", "通過"),
    tc("TC-E12", "動態載入內容", "FNR-012、STR-004",
       "翻譯模式中按測試頁的「Load more comments」，頁面新增一個段落", "新段落自動翻譯", "1/1 通過", "通過"),
    tc("TC-E13", "滑鼠停留顯示原文", "FNR-013、UIR-008",
       "滑鼠移到已翻譯的標題上，等待 0.9 秒", "提示框顯示英文原標題", "1/1 通過", "通過"),
    tc("TC-E14", "選取文字翻譯", "FNR-017",
       "1. 在頁面上選取導覽列的第一個項目（Home）\n2. 由 Background 送出點選右鍵選單後的 SHOW_SELECTION 訊息（自動化測試無法點選右鍵選單）\n3. 按 Esc",
       "選取處下方顯示中文譯文；按 Esc 關閉", "2/2 通過", "通過"),
    tc("TC-E15", "翻譯偏好設定", "UIR-010、UIR-011",
       "1. 設定頁選擇「正式」風格\n2. 新增術語「browser extensions → 瀏覽器外掛」", "兩者都自動儲存", "2/2 通過", "通過"),
    tc("TC-E16", "術語表套用", "FNR-015",
       "接續 TC-E15，重新翻譯測試頁", "標題使用指定譯詞「瀏覽器外掛」", "1/1 通過", "通過"),
    tc("TC-E17", "快取管理", "IIR-006",
       "重新開啟設定頁，查看快取筆數後按「清除快取」", "顯示已保存的段數；清除後為 0", "1/1 通過", "通過"),

    # ---------------- 人工測試 ----------------
    tc("TC-M01", "Popup 操作流程", "UIR-001、UIR-002、UIR-004、FNR-001、FNR-005、INS-003",
       "1. 未設定時開啟 Popup\n2. 完成設定後，在英文網頁按「翻譯此頁」\n3. 觀察進度\n4. 按「顯示原文」",
       "未設定時提示前往設定；翻譯中顯示進度、完成後顯示段數；還原後顯示「尚未翻譯」", "", "待執行"),
    tc("TC-M02", "目標語言選擇與記憶", "FNR-006、UIR-003",
       "1. 選擇「日本語」並翻譯\n2. 關閉再開啟 Popup\n3. 改選「繁體中文」再翻譯",
       "選單含 4 種語言；重新開啟仍為上次選擇；換語言時先還原再重翻", "", "待執行"),
    tc("TC-M03", "設定頁連線測試", "FNR-009、UIR-006、IIR-007、EIR-002、DIC-005",
       "1. 選自架伺服器，輸入網址\n2. 按「測試連線」並允許權限\n3. 改成錯誤網址再測試",
       "成功時帶入模型 delta；失敗時顯示原因", "", "待執行"),
    tc("TC-M04", "翻譯中與失敗標示", "UIR-007、UIR-009、RLR-001",
       "1. 翻譯長頁面，觀察等待中的段落\n2. 將 API URL 改為不存在的伺服器後翻譯",
       "等待中段落半透明；失敗段落保留原文並有紅色虛線框，Popup 顯示錯誤訊息", "", "待執行"),
    tc("TC-M05", "真實網站驗收", "STR-005、RSK-003",
       "於英文維基百科、英文新聞網站、技術文件網站、Nature 翻譯並捲動整頁",
       "版面與功能正常，正文皆已翻譯",
       "Nature 首頁（Gemini）：187 段全部完成、0 失敗；仍為英文者多為人名與品牌名、按鈕文字。其餘網站待執行",
       "部分執行"),
    tc("TC-M06", "受保護頁面", "TLM-007",
       "在 chrome://extensions 開啟 Popup 並按翻譯", "顯示「這個頁面無法翻譯」", "", "待執行"),
    tc("TC-M07", "LLM 服務離線", "RLR-001、RSK-001",
       "1. 在 LLM 伺服器無法連線時翻譯\n2. 於設定頁切換為備援服務再翻譯",
       "頁面不損壞、提示錯誤；切換服務後可翻譯", "", "待執行"),

    tc("TC-M08", "右鍵選單翻譯", "FNR-017",
       "1. 在網頁上選取一段英文，按右鍵選「用 LLM 翻譯選取的文字」\n2. 在 chrome:// 頁面選取文字並使用選單",
       "選取處下方顯示譯文；受保護頁面不顯示任何內容也不出錯", "", "待執行"),
    tc("TC-M09", "翻譯風格效果", "FNR-016",
       "同一段文字分別以一般、正式、口語風格翻譯並比較", "正式風格用語較正式，口語風格較口語", "", "待執行"),

    # ---------------- 效能測試 ----------------
    tc("TC-P01", "第一批譯文顯示時間", "PER-001",
       "以端對端測試計時：按下翻譯到第一段譯文出現，並記錄之後相鄰兩次新譯文出現的最長間隔", "20 秒內出現第一段譯文",
       "自架伺服器（串流、一次 1 個請求）：測試頁第一段 5.5 秒、最長間隔 6.6 秒；長頁面第一段 7.1 秒、最長間隔 7.2 秒\n"
       "改版前（整批回傳、同時 3 個）：27.8～42.2 秒、137.2～176.2 秒\nGemini：1.4 秒、4.9 秒", "通過"),
    tc("TC-P02", "文字擷取效能", "PER-002",
       "於 1,000 段的頁面量測擷取與佔位符處理時間（不含 LLM）", "1 秒內", "", "待執行"),
    tc("TC-P03", "快取命中速度", "PER-003", "見 TC-E11：重新翻譯已翻譯過的頁面並計時", "0.5 秒內顯示", "快取命中的 13 段在 0.5 秒內全部顯示（含 150 ms 合併等待）", "通過"),
    tc("TC-P04", "同時請求數", "PER-004", "見 TC-U12、TC-U32", "不超過 3 個", "以 TC-U12、TC-U32 驗證：自架伺服器 1 個，其他服務最多 3 個", "通過"),
    tc("TC-P05", "翻譯中頁面不凍結", "PER-005", "翻譯長頁面期間捲動與點擊", "操作流暢、無凍結", "", "待執行"),

    # ---------------- 翻譯品質評估 ----------------
    tc("TC-Q01", "翻譯品質盲評", "STR-006",
       "1. 選 10 段以上英文文字（科技、新聞、學術各數段）\n2. 分別以本系統與 Google 翻譯翻譯，隨機標為 A／B\n3. 至少 3 位評分者以 1–5 分評「正確性、流暢度、用語」",
       "本系統平均分數不低於 Google 翻譯", "", "待執行"),

    # ---------------- 審查（檢查程式碼與文件） ----------------
    tc("TC-I01", "金鑰未進入版本庫", "SFR-001、RSK-004",
       "git ls-files 檢查 .env；git grep 搜尋 Google 金鑰格式", "版本庫沒有真實金鑰",
       ".env 未被追蹤；只有測試用的假金鑰", "通過"),
    tc("TC-I02", "模組分離與集中管理", "MTR-001、MTR-002",
       "檢查各模組的 import；提示詞與服務設定的位置",
       "content／popup／options 與 background 互不引用；提示詞只在 llm-client.js，服務設定只在 providers.js",
       "符合", "通過"),
    tc("TC-I03", "Manifest 與權限", "DIC-001、DIC-005、SFR-003、INS-002",
       "檢查 extension/manifest.json", "manifest_version 3；只用 activeTab＋scripting，主機權限為選用（使用者授權）",
       "符合", "通過"),
    tc("TC-I04", "Commit 標註需求編號", "MTR-003",
       "git log 檢查 commit 訊息", "程式功能的 commit 皆標註需求編號",
       "19 個 commit 中 12 個標註；未標註者為文件、專案骨架與最初的測試 commit", "通過"),
    tc("TC-I05", "發佈與文件", "DLR-001、DLR-002、INS-001",
       "檢查 GitHub 專案與 README", "原始碼與文件已上傳；README 含安裝、設定、使用說明", "符合", "通過"),
    tc("TC-I07", "擴充功能壓縮檔", "DLR-003",
       "執行 npm run package，解壓縮 dist/ltt-extension-v0.2.0.zip 並與 extension/ 逐檔比對",
       "壓縮檔可解壓縮，內容與 extension/ 完全相同", "29 個檔案，內容完全相同", "通過"),
    tc("TC-I06", "對外請求來源", "DIC-004",
       "搜尋 extension/src 中所有 fetch 呼叫", "只有 background/llm-client.js", "符合", "通過"),
]

# ---------------------------------------------------------------------------
# 需求 → 設計元件、測試案例、狀態（SDD 第 7 章、STD 第 5 章）
# ---------------------------------------------------------------------------
NOT_IMPL = "未實作"
TRACE = {
    "IIR-001": ("UI 1.1.1、CTS 1.2", "TC-E01、TC-M01", "通過"),
    "IIR-002": ("UI 1.1.1、CTS 1.2", "TC-E04、TC-M01", "通過"),
    "IIR-003": ("CTS 1.2、BGS 1.3", "TC-E01、TC-E05、TC-E06", "通過"),
    "IIR-004": ("BGS 1.3、CTS 1.2", "TC-E01", "通過"),
    "IIR-005": ("UI 1.1.2、SHR、BGS 1.3", "TC-E07、TC-E08、TC-E15", "通過"),
    "IIR-006": ("BGS 1.3.4", "TC-U22、TC-E17", "通過"),
    "IIR-007": ("UI 1.1.2、BGS 1.3", "TC-M03", "待執行"),
    "EIR-001": ("BGS 1.3.2", "TC-U13、TC-E01", "通過"),
    "EIR-002": ("BGS 1.3.2", "TC-U17、TC-M03", "通過（TC-M03 待執行）"),
    "EIR-003": ("CTS 1.2.1、CTS 1.2.2", "TC-U01～U08、TC-E02～E04", "通過"),
    "EIR-004": ("SHR、BGS 1.3.2", "TC-U19、TC-P01", "通過"),
    "UIR-001": ("UI 1.1.1", "TC-M01", "待執行"),
    "UIR-002": ("UI 1.1.1", "TC-M01", "待執行"),
    "UIR-003": ("UI 1.1.1、SHR", "TC-M02", "待執行"),
    "UIR-004": ("UI 1.1.1", "TC-M01", "待執行"),
    "UIR-005": ("UI 1.1.2", "TC-E07～E10", "通過"),
    "UIR-006": ("UI 1.1.2", "TC-M03", "待執行"),
    "UIR-007": ("CTS 1.2、CTS 1.2.3", "TC-M04", "待執行"),
    "UIR-008": ("CTS 1.2.5", "TC-U27、TC-E13", "通過"),
    "UIR-009": ("CTS 1.2、CTS 1.2.3", "TC-M04", "待執行"),
    "UIR-010": ("UI 1.1.2、SHR", "TC-E15", "通過"),
    "UIR-011": ("UI 1.1.2、SHR", "TC-E15", "通過"),
    "FNR-001": ("UI 1.1.1、CTS 1.2", "TC-E01、TC-M01", "通過"),
    "FNR-002": ("CTS 1.2.1", "TC-U02、U03、U06、TC-E03", "通過"),
    "FNR-003": ("CTS 1.2.1", "TC-U01、U04、TC-E03", "通過"),
    "FNR-004": ("CTS 1.2.2", "TC-U05～U07、TC-E02", "通過"),
    "FNR-005": ("CTS 1.2.3", "TC-U08、TC-E04", "通過"),
    "FNR-006": ("UI 1.1.1、SHR", "TC-M02", "待執行"),
    "FNR-007": ("BGS 1.3.1、SHR", "TC-U11、TC-U19、TC-U33、TC-E06", "通過"),
    "FNR-008": ("BGS 1.3.2、BGS 1.3.3", "TC-U09、U10、U14", "通過"),
    "FNR-009": ("UI 1.1.2、BGS 1.3", "TC-E07、TC-M03", "部分執行（TC-M03 待執行）"),
    "FNR-010": ("CTS 1.2.4", "TC-U18、TC-U34、TC-E05、TC-E06", "通過"),
    "FNR-011": ("BGS 1.3.4、BGS 1.3", "TC-U21～U23、TC-E11", "通過"),
    "FNR-012": ("CTS 1.2.4、CTS 1.2", "TC-U26、TC-E12", "通過"),
    "FNR-013": ("CTS 1.2.5、CTS 1.2.3", "TC-U27、TC-E13", "通過"),
    "FNR-014": ("BGS 1.3.2", "TC-U13", "通過"),
    "FNR-015": ("SHR、BGS 1.3.2、UI 1.1.2", "TC-U25、TC-E16", "通過"),
    "FNR-016": ("SHR、BGS 1.3.2、UI 1.1.2", "TC-U24、TC-M09", "通過（TC-M09 待執行）"),
    "FNR-017": ("BGS 1.3、CTS 1.2.6", "TC-U28、U29、TC-E14、TC-M08", "通過（TC-M08 待執行）"),
    "PER-001": ("CTS 1.2、CTS 1.2.4、BGS 1.3.1、BGS 1.3.2", "TC-P01、TC-U31、TC-U34", "通過"),
    "PER-002": ("CTS 1.2.1", "TC-P02", "待執行"),
    "PER-003": ("BGS 1.3.4", "TC-U23、TC-P03", "通過"),
    "PER-004": ("BGS 1.3.1、SHR", "TC-U12、TC-U32、TC-P04", "通過"),
    "PER-005": ("CTS 1.2", "TC-P05", "待執行"),
    "STR-001": ("—", "全部", "部分執行（自動化測試使用 Playwright Chromium 159）"),
    "STR-002": ("—", "TC-U01～U34", "通過"),
    "STR-003": ("—", "TC-E01～E17", "通過"),
    "STR-004": ("—", "TC-E01～E06、TC-E12", "通過"),
    "STR-005": ("—", "TC-M05", "部分執行"),
    "STR-006": ("—", "TC-Q01", "待執行"),
    "RLR-001": ("BGS 1.3.2、BGS 1.3、CTS 1.2", "TC-U07、U15、U30、TC-M04、M07", "通過（人工測試待執行）"),
    "RLR-002": ("BGS 1.3、BGS 1.3.1", "TC-U12", "通過"),
    "RLR-003": ("BGS 1.3.2", "TC-U14", "通過"),
    "RLR-004": ("CTS 1.2.3", "TC-U08、TC-E04", "通過"),
    "RLR-005": ("BGS 1.3.2", "TC-U16", "通過"),
    "MTR-001": ("全部", "TC-I02", "通過"),
    "MTR-002": ("BGS 1.3.2、SHR", "TC-I02、TC-U13", "通過"),
    "MTR-003": ("—", "TC-I04", "通過"),
    "MTR-004": ("—", "TC-U01～U34", "通過"),
    "DLR-001": ("—", "TC-I05", "通過"),
    "DLR-002": ("—", "TC-I05", "通過"),
    "DLR-003": ("scripts/package.mjs", "TC-I07", "通過"),
    "INS-001": ("—", "TC-I05", "通過"),
    "INS-002": ("—", "TC-I03", "通過"),
    "INS-003": ("UI 1.1.1、UI 1.1.2", "TC-M01", "待執行"),
    "SFR-001": ("SHR", "TC-I01", "通過"),
    "SFR-002": ("CTS 1.2.1", "TC-U02、TC-E03", "通過"),
    "SFR-003": ("UI 1.1.1", "TC-I03", "通過"),
    "SFR-004": ("SHR、UI 1.1.2、BGS 1.3.2", "TC-U20、TC-E08、TC-E09", "通過"),
    "DIC-001": ("全部", "TC-I03", "通過"),
    "DIC-002": ("全部", "TC-I06", "通過"),
    "DIC-003": ("BGS 1.3.2", "TC-U13", "通過"),
    "DIC-004": ("BGS 1.3", "TC-I06", "通過"),
    "DIC-005": ("UI 1.1.2", "TC-I03、TC-M03", "通過"),
}

# ENR（環境需求）、TLM（技術限制）、EUI（使用者議題）、RSK（風險）屬於條件與限制，不列入追溯矩陣
TRACE_PREFIXES = ("IIR", "EIR", "UIR", "FNR", "PER", "STR", "RLR", "MTR", "DLR", "INS", "SFR", "DIC")


def load_requirements(srs_path):
    """從 SRS 的需求表格讀出 [(編號, 優先, 描述, 模組)]"""
    out = []
    for t in Document(srs_path).tables:
        for r in t.rows:
            c = [x.text.strip() for x in r.cells]
            if re.fullmatch(r"[A-Z]{3}-\d{3}", c[0]):
                out.append(tuple(c[:4]))
    return out


def check(srs_path):
    """確認追溯資料涵蓋 SRS 中所有需列入追溯的需求"""
    ids = [r[0] for r in load_requirements(srs_path) if r[0].startswith(TRACE_PREFIXES)]
    missing = [i for i in ids if i not in TRACE]
    extra = [i for i in TRACE if i not in ids]
    if missing or extra:
        raise SystemExit(f"追溯資料與 SRS 不一致：缺少 {missing}，多出 {extra}")
    return ids
