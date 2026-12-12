"""產生系統設計說明文件 SDD（docs/SDD_LTT_v1.0.docx）。由 build.ps1 呼叫。"""
import os
import sys
import doclib as D
from doclib import para, bullets, h, page_break, table, figure, code, CENTER
import rtm

OUT = sys.argv[1]
SRS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "SRS_LTT_v1.0.docx")
rtm.check(SRS)
D.new_document("系統設計說明文件", "(Software Design Description)")

# ================= Chapter 1 =================
h(1, "Chapter 1 簡介 (Introduction)")
h(2, "1.1. 目的 (Purpose)")
para("本文件說明 LLM 網頁翻譯工具（LTT 1.0.0）的軟體設計，包含系統架構、各模組的職責與介面、模組間的互動流程，"
     "以及錯誤處理方式，並對應「需求說明文件」（SRS）中的需求編號，作為實作、測試與日後維護的依據。")
h(2, "1.2. 範圍 (Scope)")
para("本文件涵蓋 Chrome 擴充功能的全部程式（extension/ 資料夾）。LLM 伺服器（組員自架伺服器、Google Gemini）"
     "屬於外部系統，只說明本系統與其之間的介面。本文件對應擴充功能 0.2.0 版，SRS 優先等級 1～3 的需求皆已實作，"
     "各需求的設計元件見第 7 章。")
h(2, "1.3. 參考文件 (References)")
table([
    ("LTT SRS v1.0", "LLM 網頁翻譯工具 需求說明文件（docs/SRS_LTT_v1.0.docx）"),
    ("LTT STD v1.0", "LLM 網頁翻譯工具 測試案例與測試報告（docs/STD_LTT_v1.0.docx）"),
    ("IEEE Std 1016-2009", "IEEE Standard for Information Technology—Software Design Descriptions"),
    ("Chrome Extensions", "https://developer.chrome.com/docs/extensions（Manifest V3）"),
    ("OpenAI API", "https://platform.openai.com/docs/api-reference/chat（Chat Completions）"),
], [4.0, 12.0], ["文件", "說明"])
h(2, "1.4. 名詞 (Terms)")
table([
    ("段落（segment）", "一個翻譯單位，對應頁面上一個區塊元素（段落、標題、清單項目等）的文字。"),
    ("佔位符（placeholder）", "以 <0>…</0>、<1/> 等編號標記代表段落中的連結、粗體、程式碼等行內元素，讓 LLM 翻譯後可放回原位。"),
    ("批次（batch）", "一次送給 LLM 的多個段落，以 JSON 字串陣列傳送。"),
    ("port", "chrome.runtime.connect 建立的長連線，Content Script 與 Background 以此雙向傳送多則訊息。"),
    ("服務（provider）", "LLM 服務的預設設定：自架伺服器／OpenAI 相容 API、Google Gemini。"),
], [4.0, 12.0], ["名詞", "說明"])

# ================= Chapter 2 =================
h(1, "Chapter 2 架構設計 (Architecture Design)")
h(2, "2.1. 系統架構")
para("LTT 是 Chrome Manifest V3 擴充功能，沒有自己的後端伺服器，由三種執行環境組成："
     "使用者介面（Popup、設定頁）、注入網頁的 Content Script，以及在背景執行的 Service Worker（Background）。"
     "各環境之間只透過 Chrome 的訊息機制溝通，設定存放於 chrome.storage.local，對 LLM 伺服器的網路請求只由 Background 發出。")
figure("fig_arch.png", "圖 2.1.1. LTT 系統架構圖")
h(2, "2.2. 設計決策 (Design Decisions)")
table([
    ("D1", "以 Manifest V3 擴充功能實作，不另設後端伺服器", "部署簡單；金鑰只存於使用者本機，不經過第三方", "DIC-001、DIC-002"),
    ("D2", "按下「翻譯此頁」時才注入 Content Script（activeTab＋scripting）", "不需要「讀取所有網站」權限，未使用時不影響任何網頁", "SFR-003、INS-002"),
    ("D3", "所有 LLM 請求只由 Background 發出", "金鑰不進入網頁環境；可集中控制同時請求數；不受網頁 CORS 限制", "DIC-004、SFR-001"),
    ("D4", "以區塊元素為翻譯單位，行內元素轉為編號佔位符", "LLM 能看到完整句子（翻譯品質較好），又能把連結、粗體放回對應譯文", "FNR-003、FNR-004"),
    ("D5", "覆蓋前保存原始節點，還原時放回原節點", "還原後與原頁面完全相同，網頁原有的事件監聽仍有效", "FNR-005、RLR-004"),
    ("D6", "Content Script 與 Background 以 port 長連線溝通", "捲動時會多次送出段落、Background 逐批回傳，單次訊息無法做到", "IIR-003、IIR-004"),
    ("D7", "只翻譯畫面附近的段落（IntersectionObserver）", "長頁面不必一次全部翻譯，第一畫面較快出現，也節省 LLM 用量", "FNR-010、PER-001"),
    ("D8", "批次大小與同時請求數依服務調整", "Gemini 每分鐘請求數有限 → 大批次、預設同時 3 個；自架伺服器同時處理多個請求會互相拖慢 → 錯開送出、預設最多 2 個，依閱讀順序翻譯；同時請求數可由使用者調整（D27）", "FNR-007、PER-004"),
    ("D9", "採用 OpenAI 相容 API，並提供服務預設", "同一份程式可接自架伺服器、Gemini 與其他服務，互為備援", "EIR-004、DIC-003"),
    ("D10", "金鑰防呆分兩層：設定頁與 LLM 用戶端", "設定頁擋住錯誤設定；就算設定被繞過，用戶端也不會把 Google 金鑰送到其他伺服器", "SFR-004"),
    ("D11", "快取鍵包含服務網址、翻譯風格與該段用到的術語", "換服務、風格或修改相關術語後自動重新翻譯，不會顯示過期的譯文；無關的術語不影響既有快取", "FNR-011、FNR-015、FNR-016"),
    ("D12", "原文提示框與選取翻譯視窗放在 Shadow DOM 中", "不受網頁 CSS 影響，也不會被文字擷取器當成段落翻譯", "FNR-013、FNR-017"),
    ("D13", "以 MutationObserver 偵測新內容，再重新擷取尚未處理的區塊", "沿用同一套擷取規則；本系統自己造成的變動（覆蓋譯文、浮動元件）不觸發", "FNR-012"),
    ("D14", "自架伺服器使用串流回應，每段譯文完成即顯示", "整批完成才顯示時第一段要等 30 秒以上；串流後第一段約 5～7 秒，之後約每 3 秒一段，比閱讀一段的時間短，讀者幾乎不必等待", "PER-001"),
    ("D15", "送出節奏由 Content Script 控制：畫面優先、維持固定的等待段數、閱讀時預先翻譯下方內容",
     "實測伺服器連續翻譯 200 段速度穩定（每段 3.5～4.3 秒），體感變慢是因為第一個畫面翻完後伺服器閒置、快速捲動時捲過的段落排在前面；只有網頁端知道段落位置", "PER-001、FNR-010"),
    ("D22", "自架伺服器每個頁面的第一個請求只放 4 段",
     "第一批放 14 段時第一段譯文約 18 秒才出現；先送 4 段可提早讓讀者有內容可讀，之後的請求仍照常合併，整體速度不受影響", "PER-001"),
    ("D23", "長段落單獨送出、產生中的譯文先顯示、捲動後依畫面位置重排",
     "伺服器每秒約產生 6 個 token，一段 600 字的段落要 30 秒以上才寫完，整段完成才顯示時畫面會長時間沒有變化；"
     "邊產生邊顯示後讀者一直有新文字可讀。長段落單獨送出，不讓同批的短段落跟著等，段落數不符也只影響一段；"
     "已預先翻譯的段落佔滿佇列時，新捲到的畫面要排在後面，所以由網頁端告知新的順序", "PER-001、FNR-007"),
    ("D24", "兩種服務使用不同的送出與顯示方式",
     "自架伺服器每秒只產生約 6 個 token → 逐字串流、長段落單獨送出；Gemini 25 段約 1～3 秒但每分鐘限 15 個請求 → 整批一次回傳、"
     "譯文整段一起出現", "PER-001、PER-004、EIR-004"),
    ("D25", "提示詞依目標語言與風格細化，並分為完整版與精簡版",
     "實測 Gemini 會用大陸用語、新舊模型都會在原文沒有連結的地方自行加入佔位符；各語言列出用語、標點與語序要求，"
     "風格依語言補充（です・ます調、您／你、英文是否縮寫）。自架伺服器讀提示詞較慢且原本就會用台灣用語，改用精簡版；"
     "每次相同的部分放在最前面，伺服器可重複使用提示詞快取", "FNR-016、FNR-004"),
    ("D26", "優先翻譯使用者正在看的地方",
     "使用者直接跳到頁面中段、或切到其他分頁時，不必等不想看的內容翻完：取消只剩畫面外段落的請求、背景分頁讓出伺服器；"
     "已顯示的譯文保留，其餘稍後再翻", "PER-001、FNR-010"),
    ("D27", "移除「自訂」服務，同時請求數改由使用者以拉桿調整（1～10）",
     "試用者回饋：自架伺服器與自訂服務都是 OpenAI 相容 API，功能相同，合併為一項較不易混淆，舊的自訂設定自動移到自架伺服器；"
     "伺服器效能各不相同，固定的同時請求數不一定合適，改為預設值依服務而定、使用者可調。調高時預先送出的段落數一併放寬，"
     "讓每個請求都有段落可送", "PER-004、EIR-004、UIR-012"),
    ("D21", "自架伺服器錯開送出，最多同時 2 個請求",
     "同時送出會讓兩個請求一起讀提示詞，第一段譯文變慢；等前一個開始產生譯文才送下一個，兼顧第一段速度與整體速度", "PER-001、PER-004"),
    ("D17", "容器中散落的文字與行內元素也作為翻譯單位，需要時包進 <span>",
     "選單、卡片中區塊旁的連結與文字原本不會被擷取，造成畫面留下原文；包裝只在有散落文字時進行，還原時拆除", "FNR-002"),
    ("D18", "按鈕與連結在譯文中使用原本的元素，不使用複製",
     "複製的元素沒有網頁綁定的事件，翻譯期間按鈕會失效；改用原元素後仍可使用，還原時放回原本的子節點", "FNR-004、RLR-004"),
    ("D19", "原樣回傳的譯文以更明確的提示詞重新翻譯一次",
     "實測 LLM 偶爾整句不翻（例如版權聲明），每次結果不同；只針對多個英文單字的段落，避免品牌名稱造成多餘請求", "FNR-008"),
    ("D20", "快取同時以 3,000 筆上限與 30 天未使用自動刪除管理",
     "常用的譯文保留，很久沒看的網頁自動清除，不會無限堆積", "IIR-006"),
    ("D16", "Background 以分頁為單位排隊，請求進行中送來的段落合併成下一個請求",
     "捲動時每 150 毫秒就可能送來只有一個標題的訊息，各自送出時每個請求都要重新讀提示詞（實測 43 段拆成 18 個請求）", "FNR-007"),
], [1.2, 5.0, 6.8, 3.0], ["編號", "決策", "理由", "相關需求"], size=10)
h(2, "2.3. 檔案結構")
table([
    ("extension/manifest.json", "擴充功能設定：權限、Popup、設定頁、Service Worker", "—"),
    ("extension/src/popup/", "popup.html／css／js", "UI 1.1.1"),
    ("extension/src/options/", "options.html／css／js、preferences.js", "UI 1.1.2"),
    ("extension/src/content/", "loader.js、main.js、extractor.js、renderer.js、original-store.js、page-monitor.js、hover-original.js、selection-bubble.js、overlay.js", "CTS 1.2"),
    ("extension/src/background/", "service-worker.js、scheduler.js、llm-client.js、response-parser.js、cache.js、quality.js", "BGS 1.3"),
    ("extension/src/shared/", "messages.js、settings.js、providers.js、languages.js、preferences.js、key-guard.js、inject.js", "共用"),
    ("tests/", "Vitest 單元測試（15 個檔案、162 個測試）與測試頁 fixtures/sample.html", "—"),
    ("scripts/", "e2e-smoke.mjs、e2e-bfcache.mjs 端對端測試、package.mjs 打包壓縮檔、try-llm.mjs LLM 試譯、debug-page.mjs 網站檢查", "—"),
    ("docs/", "SRS、SDD、STD 及其產生程式 docs/src/", "—"),
], [4.6, 9.0, 2.4], ["路徑", "內容", "元件"], size=10)
page_break()

# ================= Chapter 3 =================
h(1, "Chapter 3 模組設計 (Module Design)")
para("元件編號沿用 SRS 2.1 節的系統架構。各元件的職責與原始碼位置如下，3.1～3.4 節再說明設計細節。")
table([(c[0], c[1], c[2], c[3]) for c in rtm.COMPONENTS], [2.0, 2.8, 4.4, 6.8],
      ["編號", "名稱", "原始碼", "職責"], size=10)

h(2, "3.1. 使用者介面 (UI 1.1)")
h(3, "3.1.1. Popup（UI 1.1.1）")
bullets([
    "開啟時以 GET_STATUS 詢問頁面狀態；Content Script 尚未注入時顯示「尚未翻譯」。",
    "按「翻譯此頁」：先以 chrome.scripting.executeScript 注入 loader.js，loader.js 以動態 import() 載入 main.js（ES Module），"
    "Popup 等待 globalThis.__lttReady 完成後送出 TRANSLATE_PAGE。",
    "翻譯期間每 700 毫秒查詢一次狀態，顯示「已翻譯 N／M 段」；畫面外尚未送出的段落顯示「其餘 N 段會在捲動到時自動翻譯」。",
    "目標語言選單的選擇存於 chrome.storage（targetLang），下次開啟沿用；換語言時先還原再重新翻譯。",
    "尚未設定 LLM 服務時，顯示提示並提供前往設定頁的連結。chrome:// 等受保護頁面注入失敗時顯示「這個頁面無法翻譯」。",
])
h(3, "3.1.2. 設定頁（UI 1.1.2）")
bullets([
    "LLM 服務選單：自架伺服器／OpenAI 相容 API（預設）、Google Gemini（備援）。舊版的「自訂」設定開啟時自動移到自架伺服器（D27）。",
    "翻譯偏好中的「同時送出的請求數」拉桿（1～10，UIR-012）：拖動時即時顯示數值，放開後自動儲存 concurrency；"
    "未調整時為 null，使用該服務的預設值，並以「使用服務的預設值」按鈕恢復。說明文字標示目前服務的預設值，選 Gemini 時提醒免費方案每分鐘 15 個請求。",
    "介面採卡片式設計：漸層標題列、分區卡片、圓角按鈕與開關，並依系統設定自動切換深色模式；Popup 使用相同配色。",
    "欄位依服務調整：Gemini 的網址與模型固定，收進預設收合的「進階設定」並放在 API Key 後面；其他服務的網址與模型為必填，展開並放在 API Key 前面。",
    "每個服務的網址、金鑰、模型分開保存於 profiles；切換服務時先把目前欄位存回原服務，再載入新服務的欄位，所以不會把 A 服務的金鑰帶到 B 服務。",
    "儲存前依序檢查：Gemini 必須有金鑰 → 網址必填且格式正確 → 按「儲存」時模型必填 → "
    "非 Gemini 服務不可填 Gemini 網址 → 非 Gemini 服務不可填 Google 格式的金鑰（SFR-004）。",
    "檢查通過後以 chrome.permissions.request 取得該網址來源的主機權限，再寫入 chrome.storage。",
    "「測試連線」會先儲存（模型可空白），再請 Background 呼叫 /models；成功時列出模型，模型空白則自動帶入第一個，找不到所填模型時提醒。",
    "「翻譯偏好」區（preferences.js）：翻譯風格（一般／正式／口語，UIR-011）、是否在滑鼠停留時顯示原文、術語表編輯（每列「原文詞彙 → 指定譯詞」，可新增、刪除，UIR-010）。"
    "這些設定與 LLM 服務無關，變更後自動儲存；術語表只儲存兩欄都填好的列，同一原文只保留最後一筆。",
    "「翻譯快取」區：顯示已保存的譯文段數，可清除快取（IIR-006）。",
])

h(2, "3.2. Content Script（CTS 1.2）")
h(3, "3.2.1. 主控（main.js）")
para("main.js 保存頁面狀態：是否啟用（active）、等待譯文的段落（inFlight：id → 區塊與行內元素）與計數（total、done、failed）。"
     "translatePage() 擷取所有區塊並交給頁面監聽器，監聽器送來段落時才轉成佔位符文字、標記為 pending，經 port 送給 Background。"
     "收到 BATCH_RESULT 時依 id 找回區塊，渲染譯文或標記失敗。port 中斷時（Background 被瀏覽器回收）把等待中的段落標記為失敗，"
     "下次送出時重新連線；有等待中的段落時每 20 秒送一次 ping，避免 Background 閒置被回收。"
     "使用者按上一頁／下一頁時頁面可能被暫存（back/forward cache），Chrome 會關閉連線，但回到頁面時本端收不到斷線事件；"
     "所以在 pagehide 時主動斷線並把等待中的段落放回等待清單，pageshow 時重新連線送出（RLR-001）。")
para("送出節奏（D15）：監聽器送來的段落先放入等待清單（waiting），由 fill() 依空位送出。已送出、等待譯文的段落維持在"
     "服務設定的 flow.inFlight 段以內（自架伺服器 36 段，比一批略多，伺服器翻完一批時下一批已在排隊）。有空位時先依"
     "sortByViewportPriority() 送出畫面上的段落，其次畫面下方由近到遠，已捲過的最後；等待清單送完後，再以 takeAhead() "
     "預先送出畫面下方 flow.readAheadScreens 個畫面（自架伺服器 3 個）內的段落。每收到一則 BATCH_RESULT 就再執行一次 fill()，"
     "所以讀者閱讀時伺服器持續翻譯接下來的內容，但不會把長頁面全部翻完。")
para("翻譯模式開啟時另外啟動 DomWatcher（FNR-012）與 HoverOriginal（FNR-013，可在設定頁關閉）；"
     "DomWatcher 通知有新內容時，重新執行 collectBlocks() 並只把尚未交給頁面監聽器的區塊（以 WeakSet 記錄）加入監聽，"
     "總段數同時增加。還原時兩者一併停止。收到 SHOW_SELECTION 時呼叫選取文字翻譯（3.2.7 節），不論頁面是否在翻譯模式。")
h(3, "3.2.2. 文字擷取器（extractor.js）")
para("collectBlocks(root) 由上而下遞迴走訪 DOM：一個非行內元素若其內容只有文字與行內元素，就整個作為一個翻譯單位；"
     "否則繼續往子元素找（例如外層 div 含有段落時，取內層段落）。同一個容器中同時有區塊與散落的文字、行內元素時"
     "（選單、卡片常見），連續的文字與行內元素視為一段：只有元素時各自翻譯，有散落文字時包進帶 data-ltt-wrap 的 <span>，"
     "還原時以 unwrapAll() 拆除（D17）。按鈕與下拉選單選項的文字要翻譯；表單元素只翻譯按鈕標籤（type=button／submit／reset 的 value）"
     "與輸入框提示文字（placeholder），以元素本身作為翻譯單位，文字欄位與密碼欄位的內容一律不讀取（SFR-002）。下列內容不翻譯：")
bullets([
    "SKIP_TAGS：script、style、pre、code、textarea、input（屬性另外處理）、svg、math、iframe、video 等。",
    "contenteditable、translate=\"no\"、hidden／aria-hidden、display:none 的元素（以 checkVisibility() 判斷；display:contents 的容器本身沒有外框，不視為隱藏，由子元素判斷）。",
    "只有數字、符號或空白的區塊，以及已有 data-ltt-state 標記（已處理）的區塊。",
])
para("toSegment(block) 將區塊轉成佔位符文字：INLINE_TAGS（a、b、strong、em、span 等）轉成成對標記 <n>…</n>，"
     "ATOMIC_TAGS（code、br、img、input、select 等不翻譯的行內元素）轉成 <n/>，並回傳 inlineElements 陣列（編號 n 對應的原元素）。範例：")
code("""
HTML ： <p>Run <code>npm test</code> or <a href="/docs">read the <b>docs</b></a>.</p>
送出 ： Run <0/> or <1>read the <2>docs</2></1>.
譯文 ： 執行 <0/> 或<1>閱讀<2>文件</2></1>。
渲染 ： <p>執行 <code>npm test</code> 或<a href="/docs">閱讀<b>文件</b></a>。</p>
""")
h(3, "3.2.3. 譯文渲染器（renderer.js）")
para("buildFragment(text, inlineElements) 依佔位符重建 DOM：成對標記直接使用原本的元素（清空內容後放入譯文），"
     "<n/> 放回原本的元素，所以連結、按鈕的事件監聽與狀態在翻譯期間仍然有效（D18）；同一個佔位符出現第二次時才使用複製。"
     "被重複使用的元素與其原本的子節點以 Map 回傳，交給原文管理器保存。LLM 調換佔位符順序時依編號放置；佔位符不成對或編號不存在時，"
     "先把元素的內容放回，再以 stripPlaceholders() 去除標記後以純文字顯示（RLR-001），不會產生錯誤的 HTML 結構。")
h(3, "3.2.4. 原文管理器（original-store.js）")
para("OriginalStore 以 Map 保存「區塊 → 原始子節點陣列」。replace() 第一次覆蓋時把原始子節點移出保存（不是複製），"
     "所以還原時放回的是原本的節點，網頁綁定的事件監聽仍然有效；同一區塊覆蓋第二次時不會覆寫已保存的原文。"
     "mark() 以 data-ltt-state 屬性標記 pending／translated／error，restoreAll() 放回所有原始節點並移除標記。"
     "另外保存譯文中重複使用的行內元素原本的子節點、表單元素被翻譯的屬性原值（replaceAttr()），以及覆蓋前的原文純文字（供原文提示框使用），"
     "還原時一併放回。")
h(3, "3.2.5. 頁面監聽器（page-monitor.js）")
para("ViewportQueue 以 IntersectionObserver 監聽所有區塊，rootMargin 為 '100% 0px 100% 0px'（畫面上下各多一個畫面高度）。"
     "區塊進入範圍時加入佇列並停止監聽該區塊（每段只送一次），150 毫秒內進入的段落依文件順序合併後呼叫 onFlush。"
     "尚未送出的區塊記錄在 watching 集合；takeAhead(limit, screens) 依元素位置取出畫面下方指定距離內的區塊（高度為 0 的隱藏元素除外），"
     "取出的區塊停止監聽，之後進入畫面也不會重複送出。sortByViewportPriority() 依區塊與畫面的相對位置排序（3.2.1 節）。")
para("DomWatcher 以 MutationObserver 監聽 body 的子節點變動（FNR-012）。新增的元素或非空白文字才算變動；"
     "變動發生在已標記 data-ltt-state 的區塊內（覆蓋譯文）或浮動元件內時忽略。400 毫秒內的多次變動合併成一次通知。")
h(3, "3.2.6. 原文提示（hover-original.js）")
para("HoverOriginal 在 document 上監聽 mouseover／mouseout（capture）。滑鼠進入 data-ltt-state=\"translated\" 的區塊 500 毫秒後，"
     "以 OriginalStore.originalText() 取得原文（合併空白的純文字），顯示在區塊上方（上方空間不足時改到下方）；"
     "滑鼠離開區塊、捲動頁面時隱藏。提示框設定 pointer-events: none，不會擋住連結點擊（FNR-013、UIR-008）。")
h(3, "3.2.7. 選取文字翻譯（selection-bubble.js）")
para("showSelectionTranslation() 優先取頁面上的選取內容（保留換行），取不到時使用右鍵選單提供的文字；"
     "在選取範圍下方開啟浮動視窗並顯示「翻譯中…」，以 TRANSLATE_TEXT 請 Background 翻譯後顯示結果或錯誤訊息。"
     "按 ×、Esc 或點擊視窗外關閉；新的翻譯會先關閉舊視窗（FNR-017）。")
h(3, "3.2.8. 浮動元件容器（overlay.js）")
para("createOverlay() 建立帶有 data-ltt-ui 與 translate=\"no\" 屬性的容器，內容放在 Shadow DOM 中並加到 documentElement，"
     "所以不受網頁 CSS 影響，文字擷取器也不會走訪到裡面的文字（D12）。")

h(2, "3.3. Background（BGS 1.3）")
h(3, "3.3.1. 主控與排程器（service-worker.js、scheduler.js）")
para("Background 收到 TRANSLATE_SEGMENTS 時讀取設定，先查詢翻譯快取（3.3.4 節），命中的段落立即以一則 BATCH_RESULT 回傳；"
     "未命中的段落依目前服務的批次上限以 makeBatches() 分批，"
     "每一批交給同時執行上限執行，上限為 concurrencyFor(settings)：使用者設定的 1～10，未設定時為服務預設值（Gemini 3、自架伺服器 2）；"
     "Gemini 使用 createLimiter，自架伺服器使用 createStaggeredLimiter："
     "前一個請求開始收到譯文（呼叫 ready()）之後才送出下一個，最多同時達到上限。伺服器讀提示詞（約 7 秒）時，"
     "另一個請求仍在產生譯文，譯文出現的間隔縮短，平均每段時間由約 4.6 秒降為約 3.0 秒（D21）；"
     "所有分頁、所有捲動送來的請求共用同一個上限，依送入順序（FIFO）執行，所以畫面上方的段落先翻譯。"
     "自架伺服器使用串流回應：LLM 用戶端每解析出一段譯文就呼叫 onSegment，Background 立即以只含該段的 BATCH_RESULT 回傳（D14）；"
     "整批完成後再寫入快取並回傳尚未送出的段落。每一批獨立處理，某一批失敗只影響該批尚未顯示的段落（RLR-002）。")
para("排隊合併（D16）：每個 port（分頁）有自己的待翻譯佇列。未命中快取的段落放入佇列後呼叫 pump()：每個分頁在排程器中"
     "最多只有一個等待中的工作，輪到時才以 takeBatch() 從佇列前端取出不超過批次上限、且翻譯條件（服務、模型、目標語言、"
     "頁面標題、風格、術語表）相同的段落。請求進行中送來的零碎段落因此會併入下一個請求。port 中斷（還原或關閉分頁）時清空佇列。"
     "自架伺服器的第一個請求只取 4 段、300 字（firstBatch）：提示詞較短，第一段譯文較早出現，讀者馬上有內容可讀；之後的請求照批次上限合併（D22）。"
     "自架伺服器的批次上限為 12 段、600 字，300 字以上的長段落（soloChars）單獨成一個請求，每個請求約 30 秒內完成（D23）。")
para("產生中的譯文與重排（D23）：串流時回應解析器除了每段完成時呼叫 onSegment，也在某段還沒寫完時呼叫 onPartial 回報目前為止的文字。"
     "Background 每 300 毫秒最多送出一則 PARTIAL_RESULT；看起來在照抄原文（中文譯文還沒有中文字）時不送。"
     "Content Script 先以純文字顯示（狀態 streaming，佔位符移除，連結在整段完成時才放回），整段完成後照常以 BATCH_RESULT 覆蓋；"
     "失敗時把該段放回原文。接近畫面的段落一律立刻送出，並以 PRIORITIZE 告訴 Background 所有等待中段落依畫面位置的順序"
     "（使用者捲動停止 250 毫秒後也會送一次），Background 依此重排還沒送出的段落；預先翻譯的段落仍受 flow.inFlight 上限限制。")
para("優先翻譯使用者正在看的地方（D26）：PRIORITIZE 另外附上畫面上的段落（onScreen）。畫面上有段落還在佇列中，"
     "而某個進行中的請求剩下的段落都不在接下來會讀到的範圍（畫面上與下方預先翻譯範圍內，例如請求翻的是已經捲過的開頭）時，Background 以 AbortController 取消該請求（LLM 用戶端丟出 CancelledError，不重試、"
     "不回報失敗），已顯示的譯文寫入快取，其餘段落放回佇列。分頁切到背景或回到前景時，Content Script 送出 VISIBILITY；"
     "背景分頁的工作輪到時，如果前景分頁也在等就讓它先送，前景分頁有新段落時也會取消背景分頁進行中的請求。"
     "port 中斷（關閉分頁、還原）時一併取消該分頁進行中的請求。")
para("服務差異與提示詞（D24、D25）：各服務的 stream、partial、stagger、批次上限與 prompt 設定見 shared/providers.js。"
     "提示詞依序為：固定規則（JSON 陣列、佔位符只能使用原文有的、保留網址與程式碼、意譯而非逐字翻譯、介面文字用目標語言網站的慣用說法）、"
     "目標語言要求（shared/languages.js 的 guide 或精簡版 brief）、風格（shared/preferences.js，通用說明加上該語言的補充）、術語表、"
     "重新翻譯要求、頁面標題，最後才是段落數。LLM 用戶端也會移除譯文中原文沒有的佔位符（dropUnknownPlaceholders），避免連結套到錯的字。")
para("右鍵選單（FNR-017）：安裝時以 chrome.contextMenus 建立「用 LLM 翻譯選取的文字」（只在有選取文字時出現）。"
     "點選後瀏覽器授予 activeTab 權限，Background 注入 Content Script 並送出 SHOW_SELECTION；"
     "之後 Content Script 以 TRANSLATE_TEXT 送回選取文字，Background 同樣先查快取，再經由同一個同時執行上限呼叫 LLM。"
     "選取文字上限 4,000 字。")
table([
    ("自架伺服器／OpenAI 相容 API（預設）", "使用者輸入", "使用者輸入", "選填", "12 段／600 字元（300 字以上單獨送出）", "預設錯開送出最多 2 個、串流回應；產生中的譯文先顯示"),
    ("Google Gemini（備援）", "固定", "gemini-3.5-flash-lite", "必填", "25 段／4,000 字元", "免費方案每分鐘 15 個請求，用大批次減少請求數；預設同時 3 個"),
], [3.4, 1.8, 2.8, 1.4, 2.6, 4.0], ["服務", "網址", "模型", "金鑰", "批次上限", "理由"], size=10)
h(3, "3.3.2. LLM 用戶端（llm-client.js）")
para("translateTexts() 以 buildMessages() 組合提示詞後 POST /chat/completions（temperature 0.2），"
     "再以回應解析器取出譯文。提示詞集中在此檔案（MTR-002），要求 LLM 只回傳等長的 JSON 字串陣列、保留佔位符、"
     "不翻譯網址與程式碼，並附上頁面標題作為上下文；目標語言為繁體中文時要求使用台灣用語。"
     "選擇正式或口語風格時加入對應的語氣要求（FNR-016）；術語表只附上這批文字中出現的詞條（不分大小寫），"
     "要求 LLM 一律使用指定譯詞（FNR-015），避免提示詞過長。"
     "傳入 stream 與 onSegment 時請求加上 stream: true，以 Server-Sent Events 逐段讀取回應，"
     "交給 ArrayStreamParser 解析；每段譯文只回報一次，重試時已回報的段落不再回報。"
     "伺服器回傳一般 JSON（不支援串流）時照常處理；串流中超過 90 秒沒有收到資料視為逾時。請求失敗的處理：")
table([
    ("逾時", "90 秒未回應即中止（AbortController）", "可重試"),
    ("連線失敗、HTTP 5xx、回應格式錯誤", "重試，最多 2 次", "可重試"),
    ("HTTP 429 請求次數限制", "依 Retry-After 標頭或錯誤訊息中的「retry in Xs」等待後重試，不佔重試次數；最多等待 3 次，單次超過 65 秒則直接回報", "等待後重試"),
    ("HTTP 429 每日額度用完（PerDay）", "直接回報「已達今日用量上限」", "不重試"),
    ("HTTP 401／403", "回報金鑰錯誤", "不重試"),
    ("HTTP 404", "回報檢查 API URL 與模型名稱", "不重試"),
    ("Google 金鑰送往非 Google 網址", "不發出請求，直接回報（SFR-004）", "不重試"),
], [4.4, 9.0, 2.6], ["情況", "處理", "類型"], size=10)
h(3, "3.3.3. 回應解析器（response-parser.js）")
para("parseTranslationArray(content, n) 先移除 <think>…</think> 思考內容與 ```json 程式碼框，再取出第一個 [ 到最後一個 ] 之間的文字解析為 JSON。"
     "結果必須是長度為 n 的字串陣列，否則丟出 ParseError，由 LLM 用戶端重試（FNR-008）；重試後段落數仍不符時，Background 把尚未顯示的段落改為一段一段翻譯，避免整批留下原文（RLR-003）。")
para("ArrayStreamParser 在串流時逐字掃描：略過開頭的思考內容與程式碼框後找到陣列的 [，"
     "每遇到一個完整的 JSON 字串（處理跳脫字元）就回報其索引與內容，遇到 ] 後停止。"
     "整批完成後仍以 parseTranslationArray 驗證段落數。")
h(3, "3.3.4. 翻譯快取（cache.js）")
para("cacheKey() 以 SHA-256 雜湊 [服務網址, 模型, 目標語言, 翻譯風格, 這段文字用到的術語, 原文] 作為鍵（取前 128 位元），"
     "所以換服務、模型、風格或修改相關術語後會重新翻譯（FNR-011、D11）。TranslationCache 的設計：")
bullets([
    "資料以 Map 保存於記憶體，依最近使用順序排列；第一次使用時才從 chrome.storage.local 的 translationCache 載入（IIR-006）。",
    "讀取命中時把該筆移到最後並更新最後使用時間；寫入後超過 3,000 筆時刪除最前面（最久未用）的譯文。",
    "每次讀寫快取時，先刪除超過 30 天沒有使用的譯文（D20）；storage 中以 [鍵, 譯文, 最後使用時間] 保存，舊版沒有時間的資料視為剛使用過。",
    "寫入 storage 延遲 500 毫秒，短時間內的多次寫入合併成一次。",
    "譯文與原文完全相同時不快取（可能是 LLM 沒有翻譯），下次會重新翻譯。",
    "清理在讀寫快取時進行，不需要背景計時器或額外權限；長期沒有使用擴充功能時資料也不會增加。",
    "命中的段落不經過 LLM，Content Script 收到後立即渲染（PER-003）。",
])

h(3, "3.3.5. 譯文品質檢查（quality.js）")
para("looksUntranslated(原文, 譯文, 目標語言) 判斷 LLM 是否把原文原樣回傳：原文至少有兩個英文單字，且目標語言為中文或日文時譯文沒有任何中日文字"
     "（其他語言則為譯文與原文相同）。單一單字多半是品牌、產品或人名，原樣保留是合理的，不視為未翻譯。"
     "Background 在串流時先不顯示這類段落，整批完成後合併成一個請求，加上「上次沒有翻譯，這次一定要翻譯」的提示詞重新翻譯一次（D19）；"
     "重新翻譯失敗時保留第一次的結果。")

h(2, "3.4. 共用模組（shared/）")
table([
    ("messages.js", "訊息類型 MSG、port 名稱 ltt-translate、頁面狀態 PAGE_STATE"),
    ("settings.js", "DEFAULT_SETTINGS、loadSettings()、saveSettings()、normalizeApiUrl()（去除結尾斜線）、isConfigured()（有網址與模型）"),
    ("providers.js", "PROVIDERS 服務預設（網址、模型、是否需要金鑰、批次上限）、getProvider()"),
    ("languages.js", "目標語言清單（繁體中文、简体中文、English、日本語）與提示詞用的語言名稱"),
    ("preferences.js", "STYLES 翻譯風格、normalizeGlossary() 整理術語表、relevantTerms() 挑出用得到的詞條"),
    ("inject.js", "injectContentScript()：注入 loader.js 並等待模組載入，Popup 與右鍵選單共用"),
    ("key-guard.js", "looksLikeGoogleKey()（AIza、AQ. 開頭）、isGoogleApiUrl()、isKeyAllowedFor()"),
], [3.2, 12.8], ["檔案", "內容"], size=10)

# ================= Chapter 4 =================
h(1, "Chapter 4 介面設計 (Interface Design)")
h(2, "4.1. 內部訊息")
table([
    ("ltt/translate-page", "Popup → CTS", "tabs.sendMessage", "{targetLang, showOriginalOnHover}", "開始翻譯（IIR-001）"),
    ("ltt/restore-page", "Popup → CTS", "tabs.sendMessage", "—", "還原原文（IIR-002）"),
    ("ltt/get-status", "Popup → CTS", "tabs.sendMessage", "回傳 {state, total, done, failed, pending, error, targetLang}", "查詢進度（IIR-002）"),
    ("ltt/translate-segments", "CTS → BGS", "port", "{segments:[{id, text}], targetLang, pageTitle}", "送出段落（IIR-003）"),
    ("ltt/batch-result", "BGS → CTS", "port", "{results:[{id, text} 或 {id, error}]}", "逐批回傳（IIR-004）"),
    ("ltt/test-connection", "設定頁 → BGS", "runtime.sendMessage", "回傳 {ok, models} 或 {ok:false, error}", "連線測試（IIR-007）"),
    ("ltt/cache-info", "設定頁 → BGS", "runtime.sendMessage", "回傳 {entries}", "快取筆數（IIR-006）"),
    ("ltt/clear-cache", "設定頁 → BGS", "runtime.sendMessage", "回傳 {entries: 0}", "清除快取（IIR-006）"),
    ("ltt/show-selection", "BGS → CTS", "tabs.sendMessage", "{targetLang, text}", "顯示選取翻譯（FNR-017）"),
    ("ltt/translate-text", "CTS → BGS", "runtime.sendMessage", "{text, targetLang}，回傳 {ok, text} 或 {ok:false, error}", "翻譯選取文字（FNR-017）"),
], [3.6, 2.4, 2.6, 4.8, 2.6], ["類型", "方向", "機制", "內容", "用途"], size=9.5)
h(2, "4.2. 外部介面：OpenAI 相容 API")
para("請求（EIR-001）：POST {API URL}/chat/completions，標頭 Authorization: Bearer {API Key}（未填金鑰時不送）。", indent=False)
code("""
{
  "model": "delta",
  "temperature": 0.2,
  "messages": [
    {"role": "system",
     "content": "You are a professional web page translator. Translate
                 every string in the user's JSON array into Traditional
                 Chinese (Taiwan) ... Return ONLY a JSON array of strings
                 with exactly 2 items ... Keep placeholder tags such as
                 <0>, </0> and <1/> unchanged ..."},
    {"role": "user",
     "content":"[\\"Getting started\\", \\"Run <0/> or <1>read the docs</1>.\\"]"}
  ]
}
""")
para("回應：取 choices[0].message.content，內容應為 [\"開始使用\", \"執行 <0/> 或<1>閱讀文件</1>。\"]。"
     "連線測試（EIR-002）：GET {API URL}/models，取 data[].id 作為模型列表。", indent=False)
h(2, "4.3. 資料儲存（chrome.storage.local）")
code("""
{
  "provider":   "selfHosted",          // selfHosted | gemini
  "apiUrl":     "http://<伺服器>/v1",  // 目前服務的設定，Background 讀取
  "apiKey":     "",
  "model":      "delta",
  "targetLang": "zh-TW",               // Popup 上次選擇的目標語言
  "style":      "general",             // 翻譯風格 general | formal | casual
  "glossary":   [{"source": "service worker",
                  "target": "服務工作執行緒"}],
  "showOriginalOnHover": true,
  "translationCache": [["<雜湊>", "<譯文>"], ...],  // 依最近使用排列
  "profiles": {                        // 各服務分開保存的欄位
    "selfHosted": {"apiUrl": "...", "apiKey": "", "model": "delta"},
    "gemini":     {"apiUrl": "https://generativelanguage.googleapis.com/...",
                   "apiKey": "<使用者的金鑰>",
                   "model":  "gemini-3.5-flash-lite"}
  }
}
""")
h(2, "4.4. 網頁 DOM 標記")
para("每個處理中的區塊加上 data-ltt-state 屬性，Content Script 注入的樣式依此顯示狀態，擷取器也依此略過已處理的區塊：")
table([
    ("pending", "已送出、等待譯文", "半透明（opacity 0.55）", "UIR-007"),
    ("translated", "已覆蓋譯文", "無", "—"),
    ("error", "翻譯失敗，保留原文", "紅色虛線外框；錯誤原因顯示於 Popup", "UIR-009、RLR-001"),
], [2.6, 4.2, 6.0, 3.2], ["值", "意義", "顯示", "需求"], size=10)

# ================= Chapter 5 =================
h(1, "Chapter 5 動態設計 (Dynamic Design)")
h(2, "5.1. 翻譯流程")
para("圖 5.1.1 為按下「翻譯此頁」後各模組之間的訊息。畫面外的段落在捲動進入範圍時，"
     "由 page-monitor 再次呼叫 onFlush，從「toSegment()」一步開始重複相同流程。")
figure("fig_sd_translate.png", "圖 5.1.1. 翻譯流程循序圖", 16)
h(2, "5.2. 設定與連線測試流程")
figure("fig_sd_options.png", "圖 5.2.1. 設定與連線測試循序圖", 16)
h(2, "5.3. 選取文字翻譯流程")
figure("fig_sd_selection.png", "圖 5.3.1. 選取文字翻譯循序圖", 15)
h(2, "5.4. 頁面翻譯狀態")
para("Content Script 以 active 旗標與等待中的段落數決定頁面狀態，Popup 依此顯示。")
figure("fig_state_page.png", "圖 5.4.1. 頁面翻譯狀態圖", 15)
h(2, "5.5. 段落狀態")
figure("fig_state_block.png", "圖 5.5.1. 段落（區塊）狀態圖", 14)
page_break()

# ================= Chapter 6 =================
h(1, "Chapter 6 錯誤處理 (Error Handling)")
para("原則：任何錯誤都不能讓網頁損壞或卡住（RLR-001）。失敗的段落保留原文並標示，錯誤原因顯示於 Popup。")
table([
    ("LLM 逾時、連線失敗", "BGS 1.3.2", "重試 2 次，仍失敗則該批段落標示失敗", "RLR-001、RLR-003"),
    ("回應格式錯誤、段落數不符", "BGS 1.3.3", "ParseError → 重試", "FNR-008"),
    ("請求次數限制（429）", "BGS 1.3.2", "依伺服器指定時間等待後重試；每日額度用完時直接提示", "RLR-005"),
    ("金鑰錯誤（401／403）、網址錯誤（404）", "BGS 1.3.2", "不重試，提示檢查設定", "FNR-009"),
    ("尚未設定 LLM 服務", "BGS 1.3、UI 1.1.1", "Popup 顯示設定提示；Background 回傳錯誤", "INS-003"),
    ("佔位符不成對", "CTS 1.2.2", "改以純文字顯示譯文", "RLR-001"),
    ("Background 被回收、port 中斷", "CTS 1.2", "等待中的段落標示失敗，下次自動重新連線；翻譯中每 20 秒 ping 保持連線", "RLR-001"),
    ("Google 金鑰送往其他網址", "UI 1.1.2、BGS 1.3.2", "設定頁擋下儲存；用戶端拒絕發出請求", "SFR-004"),
    ("受保護頁面（chrome:// 等）", "UI 1.1.1、BGS 1.3", "Popup 注入失敗時顯示「這個頁面無法翻譯」；右鍵選單注入失敗時不顯示任何內容", "TLM-007"),
    ("選取文字為空白或超過 4,000 字", "BGS 1.3", "不送出請求，在結果視窗顯示原因", "FNR-017"),
    ("快取讀寫失敗", "BGS 1.3、BGS 1.3.4", "視為沒有快取，翻譯照常進行", "RLR-001"),
], [4.6, 2.8, 5.8, 2.8], ["情況", "處理元件", "處理方式", "需求"], size=10)
page_break()

# ================= Chapter 7 =================
h(1, "Chapter 7 需求與設計對應 (Requirements Traceability)")
para("下表列出 SRS 中每一項需求對應的設計元件與目前狀態；對應的測試案例與測試結果見 STD 第 5 章。"
     "環境需求（ENR）、技術限制（TLM）、使用者議題（EUI）與風險（RSK）屬於條件與限制，不列入本表。")
rows = []
for rid, pri, desc, _mod in rtm.load_requirements(SRS):
    if not rid.startswith(rtm.TRACE_PREFIXES):
        continue
    comp, _tcs, status = rtm.TRACE[rid]
    impl = "未實作" if status == rtm.NOT_IMPL else ("部分實作" if status.startswith("部分實作") else "已實作")
    if rid.startswith(("STR", "MTR", "DLR")) and comp == "—" and status != rtm.NOT_IMPL:
        impl = "—（流程需求）"
    rows.append((rid, pri, desc, comp, impl))
table(rows, [2.0, 1.0, 8.0, 3.0, 2.0], ["編號", "優先", "需求描述", "設計元件", "實作"], size=9.5, status_col=None)

D.save(OUT)
