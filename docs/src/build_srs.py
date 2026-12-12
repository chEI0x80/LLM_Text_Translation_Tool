"""產生需求說明文件 SRS（docs/SRS_LTT_v1.0.docx），格式依課程 CSMP SRS 範例。由 build.ps1 呼叫。"""
import sys
import doclib as D
from doclib import para, bullets, h, page_break, table, figure, steps, CENTER

OUT = sys.argv[1]
D.new_document("需求說明文件", "(Requirement Specification)")

REQ_W = [2.2, 1.2, 9.6, 3.0]
REQ_H = ["編號", "優先", "需求描述", "對應模組"]


def reqs(prefix, items):
    rows = [(f"{prefix}-{i:03d}", pr, desc, mod) for i, (pr, desc, mod) in enumerate(items, 1)]
    table(rows, REQ_W, REQ_H)



# ================= Chapter 1 =================
h(1, "Chapter 1 簡介 (Introduction)")
h(2, "1.1. 系統 (System)")
h(3, "1.1.1. 目標 (Purpose)")
para("現有瀏覽器內建之網頁翻譯多採逐句機器翻譯，常出現語意不精準、上下文用詞不一致、專有名詞誤譯等問題。"
     "LLM 網頁翻譯工具之研發目標乃是以大型語言模型（Large Language Model, LLM）作為翻譯核心，"
     "結合網頁上下文進行翻譯，並將譯文直接覆蓋於原文位置呈現，讓使用者在不改變網頁版面與操作方式的前提下閱讀外文網頁。本系統提供下列功能：")
bullets(["整頁翻譯，譯文直接覆蓋原文並保留連結等網頁元素",
         "一鍵還原原文",
         "以批次、可視範圍優先及快取機制降低等待時間",
         "可自行設定 OpenAI 相容格式之 LLM 服務"])
h(3, "1.1.2. 系統名稱 (Identification)")
para("本專案範圍包含建置下列系統與模組：")
para("主系統", indent=False, bold=True)
bullets(["LLM 網頁翻譯工具 (LLM Text Translation Tool, LTT)：以 Google Chrome 擴充功能（Manifest V3）形式運作，"
         "負責擷取網頁文字、呼叫 LLM 翻譯並將譯文覆蓋原文顯示。"])
para("LTT 的主要模組", indent=False, bold=True)
bullets(["使用者介面模組 (User Interface, UI)：包含 Popup 彈出視窗與 Options 設定頁。",
         "Content Script 模組 (Content Script, CTS)：注入網頁中，負責文字擷取、譯文覆蓋、原文還原與頁面變化監聽。",
         "Background 模組 (Background Service, BGS)：負責翻譯請求排程、呼叫 LLM、解析回應與翻譯快取。"])
para("外部系統", indent=False, bold=True)
bullets(["LLM 伺服器：提供 OpenAI 相容 Chat Completions API 之大型語言模型服務。本專案以組員自行架設之 LLM 伺服器為主要服務端點，Google Gemini 為備援服務。"])
h(3, "1.1.3. 概觀 (Overview)")
para("使用者於 Chrome 瀏覽外文網頁時，點擊工具列上的擴充功能圖示開啟 Popup，選擇目標語言後按下「翻譯此頁」。"
     "系統將網頁中的文字依段落擷取並分批送至 LLM 伺服器翻譯，再將譯文逐段覆蓋於原文位置；段落中的連結、粗體等元素於翻譯後仍保留原有功能。"
     "使用者可隨時按下「顯示原文」還原網頁，亦可將滑鼠移至段落上查看原文。")
para("由於 LLM 回應時間依服務而有很大差異（自架伺服器 10 段約 38 秒，Gemini 8 段約 1.3 秒），"
     "系統只翻譯畫面附近的段落，其餘段落於使用者捲動到時才翻譯，以縮短等待時間並節省 LLM 用量。")
para("本專案選擇以自架 LLM 伺服器為主要翻譯服務：實測其翻譯品質優於 Gemini，且有別於市面上依賴雲端翻譯服務的工具；其回應速度則列為測試階段之驗證項目與後續改進目標。")

h(2, "1.2. 文件 (Document)")
h(3, "1.2.1. 目的 (Purpose)")
para("本文件之目的在於陳述 LTT 系統與其模組 UI、CTS、BGS 之功能需求、介面需求、效能需求及其他需求，作為後續系統設計、實作與測試之依據。")
h(3, "1.2.2. 接受準則 (Acceptance Criteria)")
bullets(["明確且適當地陳述 (Clearly and properly stated)", "完整性 (Completely)", "一致性 (Consistently)",
         "能個別界定 (Uniquely Identified)", "能適當地執行 (Appropriately implement)", "能驗證 (Verifiably)"])
h(3, "1.2.3. 符號描述 (Notation Description)")
table([("LTT 1.0.0", "The LTT system will be labeled with the number 1.0.0."),
       ("UI 1.1.n", "The UI components will be labeled with the number 1.1.n."),
       ("CTS 1.2.n", "The CTS components will be labeled with the number 1.2.n."),
       ("BGS 1.3.n", "The BGS components will be labeled with the number 1.3.n.")], [3.5, 12.5])
table([("FNR-nnn", "功能性需求 (Functional Requirements)"),
       ("IIR-nnn", "內部介面需求 (Internal Interface Requirement)"),
       ("EIR-nnn", "外部介面需求 (External Interface Requirement)"),
       ("UIR-nnn", "使用者介面需求 (User Interfaces Requirement)"),
       ("PER-nnn", "效能需求 (Performance Requirements)"),
       ("STR-nnn", "測試需求 (System Test Requirement)"),
       ("SFR-nnn", "安全性需求 (Safety Requirement)"),
       ("RLR-nnn", "可信度需求 (Reliability Requirement)"),
       ("MTR-nnn", "維護性需求 (Maintainability Requirement)"),
       ("DLR-nnn", "派送需求 (Delivery Requirement)"),
       ("INS-nnn", "安裝需求 (Installation Requirement)"),
       ("ENR-nnn", "環境需求 (Environmental Requirement)"),
       ("DIC-nnn", "設計限制 (Design and Implementation Constraints)"),
       ("TLM-nnn", "技術限制 (Technological Limitation)"),
       ("EUI-nnn", "使用者議題 (End User Issue)"),
       ("RSK-nnn", "風險管理 (Risk Management)")], [3.5, 12.5])
para("本系統規模較小，所有需求皆列於第二章；各需求表格之「對應模組」欄位標示負責實作之模組，作為後續設計與測試追溯 (traceability) 之依據。")
h(3, "1.2.4. 優先次序定義 (Priority Definition)")
para("本文件各項需求的優先次序標示於每一個需求編號後面，說明如下：")
table([("1", "Critical", "於系統完成時需要馬上具備的。"),
       ("2", "Important", "系統完成時雖然可以不需馬上具備，但需限期完成。"),
       ("3", "Desirable", "若具備將使操作更為方便，建議於時程允許時納入。"),
       ("4", "Unnecessary", "選擇性需求，不影響系統操作，可列為下一版本參考。")],
      [1.5, 3.0, 11.5], ["No", "Name", "Description"])
page_break()

# ================= Chapter 2 =================
h(1, "Chapter 2 LLM 網頁翻譯工具 (LTT 1.0.0)")
h(2, "2.1. 系統架構")
para("LTT 由三個模組組成，皆執行於使用者的 Chrome 瀏覽器中，僅翻譯請求會經由網路傳送至外部 LLM 伺服器，不需另外架設後端伺服器。系統細部架構如圖 2.1.1 所示，圖中連線上的編號對應 2.2 節之介面需求。")
figure("fig_arch.png", "圖 2.1.1. LTT 系統架構圖")
table([("UI 1.1.1", "Popup 彈出視窗", "提供翻譯、還原、目標語言選擇與翻譯狀態顯示。"),
       ("UI 1.1.2", "Options 設定頁", "設定 LLM 服務（API URL、API Key、模型）、測試連線、術語表與翻譯風格。"),
       ("CTS 1.2.1", "文字擷取器", "走訪網頁 DOM，以區塊元素為單位擷取待翻譯文字，並將行內元素轉換為佔位符。"),
       ("CTS 1.2.2", "譯文渲染器", "將譯文寫回原段落位置，還原佔位符對應之行內元素，並顯示載入與錯誤標示。"),
       ("CTS 1.2.3", "原文管理器", "保存段落原文對照，提供還原原文與懸停顯示原文功能。"),
       ("CTS 1.2.4", "頁面監聽器", "偵測段落進入可視範圍及頁面動態新增內容，觸發翻譯。"),
       ("BGS 1.3.1", "翻譯排程器", "將段落合併為批次並控制同時請求數量。"),
       ("BGS 1.3.2", "LLM 用戶端", "組合提示詞 (prompt) 並以 HTTP 呼叫 LLM API，處理逾時與重試。"),
       ("BGS 1.3.3", "回應解析器", "解析並驗證 LLM 回傳之 JSON 譯文陣列。"),
       ("BGS 1.3.4", "翻譯快取", "儲存與查詢已翻譯之結果。")],
      [2.6, 3.2, 10.2], ["元件編號", "元件名稱", "職責"])
para("系統翻譯流程為：")
steps(["(一) 使用者於 Popup 按下「翻譯此頁」，Popup 通知目前分頁之 Content Script。",
          "(二) Content Script 擷取網頁文字段落，優先將可視範圍內之段落分批傳送至 Background。",
          "(三) Background 先查詢翻譯快取，未命中之段落組成批次請求送至 LLM 伺服器。",
          "(四) Background 解析 LLM 回應並寫入快取，將譯文回傳 Content Script。",
          "(五) Content Script 將譯文覆蓋原文並保存原文對照，使用者可隨時還原。"])

h(2, "2.2. 介面需求 (Interface Requirement)")
h(3, "2.2.1. 內部介面需求 (Internal Interface Requirements)")
reqs("IIR", [
    ("1", "Popup 透過 chrome.tabs.sendMessage 傳送「翻譯頁面」指令（含目標語言）至目前分頁之 Content Script。", "UI, CTS"),
    ("1", "Popup 透過 chrome.tabs.sendMessage 傳送「還原原文」與「查詢狀態」指令至 Content Script；Content Script 回傳目前翻譯狀態（未翻譯／翻譯中／已翻譯）與進度。", "UI, CTS"),
    ("1", "Content Script 透過 chrome.runtime.connect 建立之長連線 (port) 將待翻譯段落（段落 ID、含佔位符之原文、目標語言、頁面標題）傳送至 Background；隨使用者捲動可多次傳送。", "CTS, BGS"),
    ("1", "Background 經由同一長連線，每完成一批即回傳各段落 ID 對應之譯文，或失敗段落之錯誤訊息。", "BGS, CTS"),
    ("1", "設定頁與 Background 透過 chrome.storage.local 讀寫使用者設定（API URL、API Key、模型名稱、目標語言、術語表、翻譯風格）。", "UI, BGS"),
    ("2", "Background 透過瀏覽器本機儲存（chrome.storage.local）讀寫翻譯快取。", "BGS"),
    ("1", "設定頁透過 chrome.runtime.sendMessage 請求 Background 執行連線測試並取得結果。", "UI, BGS"),
])
h(3, "2.2.2. 外部介面需求 (External Interface Requirements)")
reqs("EIR", [
    ("1", "Background 以 HTTP POST 呼叫 OpenAI 相容之 Chat Completions API（{API URL}/chat/completions），以 Bearer Token 驗證，請求與回應格式為 JSON。", "BGS"),
    ("1", "Background 以 HTTP GET 呼叫 {API URL}/models，驗證連線並取得可用模型列表。", "BGS"),
    ("1", "Content Script 透過 DOM API 讀取並修改網頁之文字內容，不修改網頁之 script 與事件處理。", "CTS"),
    ("2", "系統可更換為任何相容 OpenAI API 格式之 LLM 服務（如本地伺服器、雲端 LLM 服務之 OpenAI 相容端點），僅需修改設定，不需修改程式碼。", "BGS"),
])
h(3, "2.2.3. 使用者介面需求 (User Interfaces Requirements)")
reqs("UIR", [
    ("1", "Popup 提供「翻譯此頁」按鈕。", "UI"),
    ("1", "Popup 提供「顯示原文」按鈕，於頁面已翻譯時可使用。", "UI"),
    ("1", "Popup 提供目標語言下拉選單，至少包含繁體中文、簡體中文、英文、日文。", "UI"),
    ("1", "Popup 顯示目前翻譯狀態、進度（已完成段落數／總段落數）及錯誤訊息。", "UI"),
    ("1", "設定頁提供 LLM 服務選單（自架伺服器／OpenAI 相容 API、Google Gemini），選擇 Gemini 時僅需輸入 API Key（遮蔽顯示），API URL 與模型名稱自動帶入並收合於進階設定；選擇自架伺服器／OpenAI 相容 API 時須輸入 API URL 與模型名稱。各服務分別保存其 API URL、API Key 與模型名稱，切換服務時不沿用其他服務之設定。必填欄位未填寫時不得儲存並提示使用者。", "UI"),
    ("1", "設定頁提供「測試連線」按鈕，成功時列出可用模型，失敗時顯示失敗原因。", "UI"),
    ("2", "翻譯中之段落於網頁上顯示載入標示，翻譯完成後移除。", "CTS"),
    ("2", "滑鼠懸停於已翻譯段落時，以浮動提示框顯示原文。", "CTS"),
    ("2", "翻譯失敗之段落保留原文，並以標示提示使用者。", "CTS"),
    ("3", "設定頁提供術語表編輯介面（原文詞彙 → 指定譯詞）。", "UI"),
    ("3", "設定頁提供翻譯風格選項（一般／正式／口語）。", "UI"),
    ("2", "設定頁提供拉桿調整同時送出的請求數（1～10），顯示目前數值與該服務的預設值，並可恢復為預設值；變更後自動儲存。", "UI"),
])

h(2, "2.3. 功能性需求 (Functional Requirements)")
reqs("FNR", [
    ("1", "使用者可對目前分頁執行整頁翻譯。", "UI, CTS"),
    ("1", "擷取網頁中可見之文字內容（含按鈕、下拉選單選項、按鈕標籤與輸入框提示文字），並排除 script、style、noscript、code、pre、contenteditable 區塊及表單欄位中使用者輸入之內容。", "CTS"),
    ("1", "以區塊層級元素（如 p、li、h1–h6、td）為翻譯單位；其中之行內元素（如 a、b、em）以編號佔位符（如 <0>…</0>）表示，翻譯後還原為原元素。", "CTS"),
    ("1", "將譯文直接覆蓋原文顯示，並保留原行內元素之屬性與功能（例如連結仍可點擊）。", "CTS"),
    ("1", "已翻譯之頁面可一鍵還原為原文。", "CTS"),
    ("1", "使用者可選擇翻譯目標語言，系統記住上次之選擇。", "UI"),
    ("1", "將多個段落合併為單一批次請求送至 LLM，每批次之段落數與字元數不超過依 LLM 服務設定之上限（如 Gemini 每批 25 段、自架伺服器每批 8 段）。", "BGS"),
    ("1", "要求 LLM 以 JSON 字串陣列回傳譯文；解析時移除多餘之 Markdown 程式碼框，並驗證陣列長度。驗證失敗時重試，仍失敗則該批次保留原文並標示錯誤。", "BGS"),
    ("1", "使用者可於設定頁設定 API URL、API Key 與模型名稱，並執行連線測試。", "UI, BGS"),
    ("2", "優先翻譯目前可視範圍內之段落，其餘段落於捲動進入可視範圍時再翻譯。", "CTS"),
    ("2", "以「原文＋目標語言＋模型」為鍵快取譯文，重複內容直接使用快取，不再送出請求。", "BGS"),
    ("2", "頁面處於已翻譯狀態時，偵測動態新增之內容並自動翻譯。", "CTS"),
    ("2", "滑鼠懸停於已翻譯段落時顯示原文。", "CTS"),
    ("2", "翻譯請求同時傳送頁面標題作為上下文，以提升用詞一致性。", "BGS"),
    ("3", "使用者可定義術語表，翻譯時要求 LLM 依術語表翻譯指定詞彙。", "UI, BGS"),
    ("3", "使用者可選擇翻譯風格（一般／正式／口語）。", "UI, BGS"),
    ("3", "使用者可於網頁上選取文字，透過右鍵選單翻譯選取內容並顯示結果。", "CTS, BGS"),
])

h(2, "2.4. 效能需求 (Performance Requirements)")
reqs("PER", [
    ("2", "LLM 伺服器正常運作下，使用者按下翻譯後 20 秒內，可視範圍內第一批譯文開始顯示於頁面。", "CTS, BGS"),
    ("2", "文字擷取與佔位符處理（不含 LLM 回應時間）對 1,000 個段落之頁面可於 1 秒內完成。", "CTS"),
    ("2", "快取命中之段落於 0.5 秒內顯示譯文。", "BGS, CTS"),
    ("2", "同時進行之 LLM 請求數預設依服務而定（自架伺服器 2 個、Gemini 3 個），使用者可於設定頁調整為 1～10 個；系統不得超過所設定之數量，以避免 LLM 伺服器過載。", "BGS"),
    ("2", "翻譯進行中網頁仍可正常捲動與操作，不得凍結。", "CTS"),
])

h(2, "2.5. 測試需求 (Test Requirements)")
reqs("STR", [
    ("1", "測試環境為 Windows 11 上之 Google Chrome 最新穩定版。", "—"),
    ("1", "以單元測試框架（Vitest）測試文字擷取、佔位符轉換、回應解析及快取等邏輯，LLM 回應以模擬 (mock) 資料取代。", "CTS, BGS"),
    ("1", "以端對端測試工具（Playwright）載入擴充功能，於自製測試網頁驗證翻譯、覆蓋與還原流程。", "全部"),
    ("1", "自製測試網頁至少包含：一般文章段落、含連結與粗體等行內元素之段落、程式碼區塊、表單欄位及動態載入之內容。", "CTS"),
    ("2", "至少於 3 個真實網站（如英文維基百科條目、英文新聞網站、技術文件網站）進行人工驗收測試。", "全部"),
    ("2", "翻譯品質評估：選取至少 10 段英文文字，分別以本系統與 Google 翻譯翻譯，由至少 3 位評分者以盲評方式評分比較。", "BGS"),
])

h(2, "2.6. 其他需求 (Other Requirements)")
h(3, "2.6.1. 可靠度需求 (Reliability Requirement)")
reqs("RLR", [
    ("1", "LLM 伺服器無回應、逾時（90 秒）或回傳錯誤時，網頁不得損壞，未翻譯段落保留原文並提示錯誤。", "BGS, CTS"),
    ("1", "單一批次翻譯失敗不影響其他批次。", "BGS"),
    ("2", "LLM 請求失敗時自動重試，最多 2 次。", "BGS"),
    ("1", "還原原文後，頁面文字內容與翻譯前一致。", "CTS"),
    ("2", "LLM 服務回應請求次數超過限制（HTTP 429）時，依服務指定之時間等待後重試；每日額度用盡時直接提示使用者。", "BGS"),
])
h(3, "2.6.2. 維護性需求 (Maintainability Requirement)")
reqs("MTR", [
    ("1", "系統依 UI、CTS、BGS 模組分離開發，模組間僅透過 2.2.1 節定義之訊息介面溝通。", "全部"),
    ("1", "LLM 服務端點、模型名稱與提示詞 (prompt) 集中管理，更換 LLM 服務時不需修改其他模組。", "BGS"),
    ("1", "原始碼以 Git 管理並存放於 GitHub，commit 訊息標註對應之需求編號。", "全部"),
    ("2", "核心邏輯（文字擷取、佔位符轉換、回應解析、快取）須具備單元測試。", "CTS, BGS"),
])
h(3, "2.6.3. 派送需求 (Delivery Requirement)")
reqs("DLR", [
    ("1", "原始碼與文件發佈於 GitHub 專案 chEI0x80/LLM_Text_Translation_Tool。", "—"),
    ("1", "提供 README 文件，說明安裝、設定與使用方式。", "—"),
    ("2", "提供可直接載入之擴充功能壓縮檔（.zip）。", "—"),
])
h(3, "2.6.4. 安裝需求 (Installation Requirement)")
reqs("INS", [
    ("1", "使用者於 Chrome「擴充功能」頁面開啟開發人員模式，以「載入未封裝項目」安裝本系統。", "—"),
    ("1", "需使用支援 Manifest V3 之 Chrome 版本（建議 120 以上）。", "—"),
    ("1", "首次使用前須於設定頁完成 LLM 服務設定。", "UI"),
])
h(3, "2.6.5. 環境需求 (Environmental Requirement)")
reqs("ENR", [
    ("1", "使用者電腦須能透過網路連線至 LLM 伺服器。", "—"),
    ("1", "使用期間 LLM 伺服器須處於運作狀態。", "—"),
])
h(3, "2.6.6. 安全性需求 (Safety Requirement)")
reqs("SFR", [
    ("1", "API Key 僅儲存於使用者瀏覽器本機（chrome.storage.local），不得寫入原始碼或上傳至 GitHub。", "UI, BGS"),
    ("1", "系統不得擷取或傳送密碼欄位及表單輸入欄位之內容。", "CTS"),
    ("1", "系統僅於使用者主動執行翻譯時，才將網頁內容傳送至 LLM 伺服器。", "CTS, BGS"),
    ("1", "系統不得將 Google Gemini 之 API Key 傳送至 Gemini 以外之伺服器；使用者於其他服務填入 Gemini 金鑰或網址時，設定頁須阻擋儲存並提示。", "UI, BGS"),
])

h(2, "2.7. 操作概念 (Operational Concept)")
para("Scenario 1：整頁翻譯。使用者於 Popup 按下「翻譯此頁」，Content Script 擷取文字並轉換佔位符後分批交由 Background；"
     "Background 查詢快取，未命中者送 LLM 伺服器翻譯，解析後回傳 Content Script 覆蓋原文，運作流程如圖 2.7.1 所示。"
     "（對應 FNR-001～008、FNR-011、FNR-014）")
figure("fig_seq1.png", "圖 2.7.1. Sequential diagram of page translation.", 15.5)
para("Scenario 2：還原原文。使用者於 Popup 按下「顯示原文」，Content Script 依原文對照表將所有已翻譯段落還原，運作流程如圖 2.7.2 所示。（對應 FNR-005）")
figure("fig_seq2.png", "圖 2.7.2. Sequential diagram of restoring original text.", 10)
para("Scenario 3：設定 LLM 服務。使用者於設定頁輸入 API URL、API Key 與模型名稱並儲存，再按下「測試連線」，"
     "由 Background 呼叫 LLM 伺服器之模型列表 API 驗證連線，運作流程如圖 2.7.3 所示。（對應 FNR-009）")
figure("fig_seq3.png", "圖 2.7.3. Sequential diagram of LLM service configuration.", 15.5)
para("Scenario 4：捲動與動態內容翻譯。頁面處於已翻譯狀態時，使用者捲動頁面或網頁動態載入新內容，"
     "頁面監聽器偵測到新段落後自動擷取並翻譯，運作流程如圖 2.7.4 所示。（對應 FNR-010、FNR-012）")
figure("fig_seq4.png", "圖 2.7.4. Sequential diagram of scrolling and dynamic content translation.", 13.5)

h(2, "2.8. 設計限制 (Design and Implementation Constraints)")
reqs("DIC", [
    ("1", "以 Chrome Extension Manifest V3 架構開發。", "全部"),
    ("1", "使用 JavaScript 開發，不需自建後端伺服器。", "全部"),
    ("1", "LLM 存取採用 OpenAI 相容之 Chat Completions API 格式。", "BGS"),
    ("1", "對外網路請求僅由 Background Service Worker 發出，以避免網頁之內容安全政策 (CSP) 與跨來源限制。", "BGS"),
    ("1", "使用者設定之 LLM 伺服器網域須於 manifest 之 host_permissions 或 optional_host_permissions 宣告，並經使用者授權。", "BGS"),
])
h(2, "2.9. 技術限制 (Technological Limitation)")
reqs("TLM", [
    ("—", "LLM 回應時間受伺服器硬體與網路影響。實測自架 LLM 伺服器 10 段約 38 秒；Gemini（gemini-3.5-flash-lite）8 段約 1.3 秒、191 段約 6 秒。", "BGS"),
    ("—", "Gemini 免費方案每個模型每分鐘最多 15 個請求，並有每日請求上限。", "BGS"),
    ("—", "LLM 輸出具不確定性，可能偶有格式錯誤、漏譯或誤譯。", "BGS"),
    ("—", "無法翻譯圖片、Canvas、影片字幕及 PDF 檢視器中之文字。", "CTS"),
    ("—", "跨網域 iframe 及封閉式 Shadow DOM 內之內容無法存取。", "CTS"),
    ("—", "譯文長度與原文不同，可能造成部分網頁版面位移或文字溢出。", "CTS"),
    ("—", "Chrome 內建頁面（chrome://）及 Chrome 線上應用程式商店禁止擴充功能注入，無法翻譯。", "CTS"),
    ("—", "目前使用之 LLM 伺服器端點採 HTTP 傳輸，內容（含 API Key）未經加密。", "BGS"),
])
h(2, "2.10. 使用者議題 (End User Issue)")
reqs("EUI", [
    ("—", "首次使用時，使用者需取得並輸入 LLM 服務之 API URL、API Key 與模型名稱。", "UI"),
    ("—", "使用者應知悉翻譯時網頁文字會傳送至所設定之 LLM 服務，不建議用於含個人敏感資料之頁面；使用 Gemini 免費方案時，送出之內容可能被 Google 用於改善其服務。", "—"),
    ("—", "翻譯速度取決於 LLM 伺服器效能，長頁面需等待較久。", "—"),
    ("—", "介面應簡潔，核心操作（翻譯、還原）可於 Popup 以一次點擊完成。", "UI"),
])
h(2, "2.11. 風險管理 (Risk Management)")
reqs("RSK", [
    ("—", "自架 LLM 伺服器可能離線、Gemini 可能達到用量上限；系統支援於設定頁切換 LLM 服務（EIR-004）互為備援，展示前須預先確認服務狀態。", "BGS"),
    ("—", "LLM 回應速度慢影響使用體驗；以批次請求、可視範圍優先及快取機制因應。", "CTS, BGS"),
    ("—", "網頁結構多樣，覆蓋譯文可能破壞版面或功能；僅修改文字內容並保留原元素，且於多個真實網站測試。", "CTS"),
    ("—", "API Key 外洩；以 .gitignore 排除含金鑰之設定檔，金鑰僅存於使用者本機。", "—"),
    ("—", "開發時程不足；依優先次序開發，優先完成優先等級 1 之需求。", "—"),
    ("—", "須保存文件以及系統修改紀錄；以 Git 進行版本控制並定期上傳 GitHub。", "—"),
])

h(1, "Reference")
for t in ["IEEE Std 830-1998, IEEE Recommended Practice for Software Requirements Specifications.",
          "Google, Chrome Extensions Documentation (Manifest V3), https://developer.chrome.com/docs/extensions",
          "OpenAI, Chat Completions API Reference, https://platform.openai.com/docs/api-reference/chat",
          "CSMP 需求說明文件 Version 1.0（課程範例）。"]:
    p = para(t, indent=False)

D.save(OUT)
