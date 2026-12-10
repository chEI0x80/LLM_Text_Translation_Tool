"""產生測試案例與測試報告 STD（docs/STD_LTT_v1.0.docx）。由 build.ps1 呼叫。"""
import os
import sys
from collections import Counter
import doclib as D
from doclib import para, bullets, h, page_break, table, code, CENTER
import rtm

OUT = sys.argv[1]
SRS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "SRS_LTT_v1.0.docx")
rtm.check(SRS)
D.new_document("測試案例與測試報告", "(Software Test Description and Report)", toc_levels="1-2")

KINDS = [
    ("U", "單元測試", "Vitest＋jsdom，自動執行"),
    ("E", "端對端測試", "Playwright 載入擴充功能，連線真實 LLM 伺服器"),
    ("M", "人工測試", "於 Chrome 實際操作"),
    ("P", "效能測試", "計時量測"),
    ("Q", "翻譯品質評估", "人工盲評"),
    ("I", "審查", "檢查原始碼、設定檔與版本紀錄"),
]
cases = rtm.TEST_CASES


def status_of(c):
    return c["status"]


# ================= Chapter 1 =================
h(1, "Chapter 1 簡介 (Introduction)")
h(2, "1.1. 目的 (Purpose)")
para("本文件列出 LLM 網頁翻譯工具（LTT 1.0.0）的測試案例、測試環境與執行結果，"
     "並以需求追溯矩陣說明「需求說明文件」（SRS）中每一項需求由哪些設計元件實作、由哪些測試案例驗證，以及目前的驗證狀態。")
h(2, "1.2. 參考文件 (References)")
table([
    ("LTT SRS v1.0", "需求說明文件（docs/SRS_LTT_v1.0.docx）：需求編號與 2.5 節測試需求"),
    ("LTT SDD v1.0", "系統設計說明文件（docs/SDD_LTT_v1.0.docx）：設計元件編號"),
    ("IEEE Std 829-2008", "IEEE Standard for Software and System Test Documentation"),
], [4.0, 12.0], ["文件", "說明"])
h(2, "1.3. 狀態說明")
table([
    ("通過", "已執行，結果符合預期"),
    ("未達標", "已執行，功能正常但效能未達需求目標"),
    ("部分執行", "部分步驟或部分網站已執行，其餘待執行"),
    ("待執行", "測試案例已設計，尚未執行（預定於期末展示前完成）"),
    ("未實作", "對應功能尚未實作"),
], [3.0, 13.0], ["狀態", "意義"], status_col=0)
page_break()

# ================= Chapter 2 =================
h(1, "Chapter 2 測試策略與環境 (Test Strategy and Environment)")
h(2, "2.1. 測試層級")
cnt = Counter(c["kind"] for c in cases)
table([(f"TC-{k}xx", name, how, str(cnt[k])) for k, name, how in KINDS],
      [2.2, 3.2, 8.6, 2.0], ["編號", "層級", "方式", "案例數"])
bullets([
    "單元測試（STR-002）涵蓋 Content Script 與 Background 的核心邏輯；chrome API 與 fetch 以模擬物件取代，不需要網路。",
    "端對端測試（STR-003）載入真正的擴充功能、連線真正的 LLM 伺服器。測試用的擴充功能複本會在 manifest 中直接加上 "
    "host_permissions（自動化測試無法點擊權限詢問視窗），其餘程式不變。",
    "人工、效能與品質測試補足自動化無法涵蓋的部分：Popup 實際操作、真實網站、翻譯品質。",
])
h(2, "2.2. 測試環境")
table([
    ("作業系統", "Windows 11 Home 10.0.26200"),
    ("瀏覽器", "自動化測試：Playwright Chromium 159.0.8154.6（headless）\n人工測試：Google Chrome 157（stable）"),
    ("執行環境", "Node.js 24.16.0"),
    ("測試工具", "Vitest 5.1.2、jsdom 31.0.1、Playwright 1.65.2"),
    ("LLM 服務", "主要：組員自架 LLM 伺服器（OpenAI 相容 API，模型 delta）\n備援：Google Gemini gemini-3.5-flash-lite（免費方案）"),
    ("測試資料", "tests/fixtures/sample.html：導覽列、標題、含粗體與連結的段落、行內程式碼、清單、程式碼區塊、有事件的按鈕、textarea、頁尾\n"
                "e2e-smoke.mjs 產生的 120 段長頁面 /long"),
], [3.0, 13.0], ["項目", "內容"])
h(2, "2.3. 執行方式")
code("""
npm install
npm test                       # 單元測試（TC-U01～U39）
node scripts/e2e-smoke.mjs     # 端對端測試（TC-E01～E18），需在 .env 設定 LLM 服務
node scripts/e2e-bfcache.mjs   # 端對端測試：翻譯途中按上一頁（TC-E19）
npm run package                # 打包擴充功能壓縮檔（TC-I07）
node scripts/try-llm.mjs       # 以 .env 的 LLM 服務試譯一組範例段落
""")
para(".env 只存在開發者電腦（已列入 .gitignore），內容為 API_URL、MODEL 與選填的 APIkey。", indent=False)

# ================= Chapter 3 =================
h(1, "Chapter 3 測試案例 (Test Cases)")
para("每個測試案例列出驗證的需求、步驟或方法、預期結果與實際結果。單元測試的方法欄位標示測試檔與測試內容，"
     "端對端測試的實際結果為 2026 年 12 月以自架 LLM 伺服器執行的結果。")
CASE_W = [1.9, 3.0, 2.6, 6.0, 2.5]
for i, (k, name, _how) in enumerate(KINDS, 1):
    h(2, f"3.{i}. {name}")
    group = [c for c in cases if c["kind"] == k]
    if k in ("U", "I"):
        rows = [(c["id"], c["name"], c["reqs"], f'{c["method"]}\n預期：{c["expected"]}', c["result"] or c["status"])
                for c in group]
        table(rows, [1.9, 2.8, 2.6, 6.8, 1.9], ["編號", "名稱", "需求", "測試內容與預期結果", "結果"], size=9.5)
        continue
    for c in group:
        h(3, f'{c["id"]} {c["name"]}')
        table([
            ("驗證需求", c["reqs"]),
            ("步驟", c["method"]),
            ("預期結果", c["expected"]),
            ("實際結果", c["result"] or "—"),
            ("狀態", c["status"]),
        ], [3.0, 13.0], size=10.5, status_col=1, keep=True)
        if c["id"] == "TC-Q01":
            para("評分表（每位評分者一份，A／B 對應的系統由另一位組員保管，評分後才公開）：", indent=False)
            table([("1", "", "", "", "", "", ""), ("2", "", "", "", "", "", ""), ("…", "", "", "", "", "", "")],
                  [1.6, 2.4, 2.4, 2.4, 2.4, 2.4, 2.4],
                  ["段落", "A 正確性", "A 流暢度", "A 用語", "B 正確性", "B 流暢度", "B 用語"], size=10)
page_break()

# ================= Chapter 4 =================
h(1, "Chapter 4 測試結果 (Test Results)")
h(2, "4.1. 結果摘要")
order = ["通過", "未達標", "部分執行", "待執行", "未實作"]
summary = []
for k, name, _ in KINDS:
    g = [c for c in cases if c["kind"] == k]
    st = Counter(next((o for o in order if c["status"].startswith(o)), c["status"]) for c in g)
    summary.append((name, str(len(g)), *(str(st.get(o, 0)) for o in order)))
tot = Counter(next((o for o in order if c["status"].startswith(o)), c["status"]) for c in cases)
summary.append(("合計", str(len(cases)), *(str(tot.get(o, 0)) for o in order)))
table(summary, [3.4, 2.0, 2.1, 2.1, 2.1, 2.1, 2.1], ["層級", "案例數", *order], size=10.5)
bullets([
    "自動化測試全部通過：單元測試 15 個檔案、148 個測試；端對端測試 37 項檢查（2026-12-11，自架伺服器）。",
    "動態更新（D23：長段落單獨送出、產生中的譯文先顯示、捲動後重排）：端對端測試中畫面上譯文完全沒有變化的最長間隔"
    "測試頁 1.9 秒、長頁面 4.4 秒（改版前以整段完成計算為 6.9～10.4 秒）。模擬閱讀測試同一時段比較：捲到新畫面後 0.3～0.5 秒內"
    "就有譯文開始出現（改版前 0.3～5.7 秒），等待中畫面沒有變化的最長間隔 3.1 秒（改版前 9.7 秒），每個畫面最久等待 35.7 秒（改版前 48.1 秒）；"
    "請求較小、提示詞讀取次數較多，所以整個畫面翻完的平均時間為 27.2 秒（改版前 22.1 秒），以讀者一直有內容可讀為優先。",
    "PER-001（20 秒內顯示第一批譯文）通過：自架伺服器改為串流回應、第一個請求只放 4 段，第一段譯文 5.6～8.3 秒出現，"
    "之後新譯文出現的最長間隔 6.9～10.4 秒，約與讀完一段譯文的時間相當，讀者幾乎不必等待（TC-P01、DF-07）。",
    "模擬閱讀測試（scripts/bench-reading.mjs，120 段長頁面，每個畫面讀 30 秒後往下捲，共 8 個畫面，同一時段比較）："
    "目前版本捲到新畫面後平均等待約 23 秒、新譯文出現的最長間隔約 13～15 秒；最早的串流版本（一次 1 個請求、只翻畫面附近）"
    "平均等待 44 秒、最長間隔 15.8 秒。同一版本在不同時段測量，第一個畫面的等待時間可差一倍（77～162 秒），伺服器負載是速度的主要變因。",
    "錯開送出：前一個請求開始收到譯文後才送出下一個（最多同時 2 個），伺服器讀提示詞時另一個請求仍在產生譯文。"
    "長頁面第一畫面與預先翻譯共 87 段 261.9 秒，平均每段約 3.0 秒；一次 1 個請求時 48 段 222 秒，平均每段約 4.6 秒。"
    "伺服器產生譯文的速度約每秒 6 個 token，是速度的主要上限（硬體限制）。",
    "伺服器連續負載測試：不經過擴充功能連續翻譯 200 段（15 個請求、約 13 分鐘），每段 3.5～4.3 秒，沒有隨時間變慢。"
    "使用者回報「約 80 段後明顯變慢」的原因在程式而非硬體（DF-13），已改為閱讀時預先翻譯下方內容。",
    "零碎段落合併：逐步捲動長頁面時，修改前 43 段拆成 18 個請求（13 個只有 1 段），修改後 63 段合併為 5 個請求（DF-12、TC-E06）。",
    "真實網站擷取檢查（2026-12-10）：Wikipedia「Large language model」翻譯 198 段、BBC News 首頁翻譯 143 段，沒有失敗；畫面上仍是英文的只有模型名稱（LSTM、Transformer 等）與品牌名稱，以及刻意排除的廣告標籤、螢幕閱讀器專用文字（DF-18、DF-19）。",
    "翻譯快取可大幅改善重複瀏覽的等待時間：已翻譯過的段落 0.5 秒內顯示（TC-E11、TC-P03）。",
    "人工測試、品質盲評與效能測試 TC-P02、TC-P05 預定於期末展示前執行，並更新本文件。",
])
h(2, "4.2. 缺失紀錄 (Defect Log)")
table([
    ("DF-01", "Gemini 免費方案大量回傳 HTTP 429，多數段落翻譯失敗", "真實網站測試", "改為 25 段一批，並依伺服器指定時間等待後重試（RLR-005）", "已修正"),
    ("DF-02", "設定頁切換服務時，Gemini 金鑰留在自架伺服器的欄位，可能被送到其他伺服器", "使用者回報", "各服務分開保存欄位；新增設定頁與 LLM 用戶端兩層金鑰防呆（SFR-004）", "已修正"),
    ("DF-03", "選擇 Gemini 時可以不填 API Key 就儲存", "使用者回報", "Gemini 金鑰改為必填；網址與模型收進進階設定", "已修正"),
    ("DF-04", "還原時移除了網頁原有的 title 屬性", "單元測試", "還原只移除本系統加上的標記", "已修正"),
    ("DF-05", "部分 Gemini 模型（flash-lite-latest）直接回傳原文", "試譯腳本", "改用 gemini-3.5-flash-lite", "已修正"),
    ("DF-06", "繁體中文譯文出現中國大陸用語", "試譯腳本", "提示詞要求使用台灣用語（例：粒線體）", "已修正"),
    ("DF-07", "自架伺服器第一批譯文超過 20 秒（PER-001）", "TC-P01", "實測同時送多個請求會互相拖慢；改為一次 1 個請求並使用串流回應，每段完成即顯示（第一段 5.5～7.1 秒）", "已修正"),
    ("DF-08", "按鈕文字不翻譯", "TC-M05", "依使用者需求改為翻譯按鈕、下拉選單、按鈕標籤與輸入框提示文字（TC-U35）", "已修正"),
    ("DF-09", "翻譯快取讀取失敗時，段落會一直停在「翻譯中」；寫入失敗時已完成的譯文被標為失敗", "設計審查", "快取讀寫失敗時視為沒有快取，翻譯照常進行（TC-U30）", "已修正"),
    ("DF-10", "Content Script 收到選取翻譯訊息時沒有回覆，送出端出現「連線已關閉」錯誤", "撰寫 TC-E14 時發現", "收到訊息後回覆目前狀態", "已修正"),
    ("DF-11", "jsdom 與部分瀏覽器情況下，取得選取範圍位置會丟出錯誤，導致選取翻譯中斷", "TC-U28", "取不到位置時改顯示在畫面上方中央", "已修正"),
    ("DF-12", "捲動時譯文一個標題一個標題出現，每個間隔 3～4 秒", "使用者回報", "原因是每次捲動送來的一兩段各自成為一個請求；改為分頁佇列合併（TC-U33、TC-E06）", "已修正"),
    ("DF-14", "選單、卡片中區塊旁的連結與文字沒有翻譯", "使用者回報", "容器中散落的文字與行內元素也作為翻譯單位（D17、TC-U35）", "已修正"),
    ("DF-15", "翻譯期間段落中的按鈕失效", "使用者回報", "譯文改用原本的元素而非複製，事件監聽保留（D18、TC-U36）", "已修正"),
    ("DF-16", "部分段落整句留英文（例如版權聲明），每次結果不同", "使用者回報", "原樣回傳的譯文以更明確的提示詞重新翻譯一次（D19、TC-U37）", "已修正"),
    ("DF-21", "翻譯速度不穩定：有時等 30 秒到 1 分鐘才出現兩段（PER-001）", "使用者回報、TC-P01",
     "長段落要整段寫完才顯示，且已預先翻譯的段落佔滿佇列時新捲到的畫面要排在後面；改為產生中的譯文先顯示、長段落單獨送出、捲動後依畫面位置重排（D23）",
     "已修正"),
    ("DF-20", "翻譯途中按上一頁再回來，翻譯停住，擴充功能頁記錄 runtime.lastError", "使用者回報", "離開頁面（pagehide）時主動斷線並保留等待中的段落，回到頁面時繼續翻譯（TC-E19）", "已修正"),
    ("DF-19", "BBC 新聞首頁的標題與摘要完全沒有擷取", "真實網站測試（BBC）", "外層 display:contents 的區塊被 checkVisibility() 判為隱藏；改為不視為隱藏（TC-U35）", "已修正"),
    ("DF-18", "LLM 偶爾把一段拆成兩段，整批段落數不符而留下原文", "真實網站測試（Wikipedia）", "重試仍不符時改為一段一段翻譯（TC-U14）", "已修正"),
    ("DF-17", "同一分頁先後送出的段落可能亂序進入佇列", "TC-U33", "同一分頁的訊息依收到的順序處理（TC-U38）", "已修正"),
    ("DF-13", "翻譯約 80 段後速度明顯變慢", "使用者回報", "連續負載測試證實伺服器速度穩定；原因是第一個畫面翻完後伺服器閒置等待捲動。改為閱讀時預先翻譯下方 3 個畫面、畫面上的段落優先（TC-U34）", "已修正"),
], [1.5, 5.0, 2.2, 5.4, 1.9], ["編號", "問題", "發現方式", "處理", "狀態"], size=9.5)
h(2, "4.3. 未完成項目")
bullets([
    "已知限制：串流模式下若 LLM 把兩段合併成一段回傳，整批完成時才會發現段落數不符並重試；在此之前該批後面幾段可能已顯示在錯誤的位置。"
    "實測尚未發生，列為觀察項目。",
    "人工測試（TC-M01～M09）、品質盲評（TC-Q01）與效能測試 TC-P02、TC-P05 尚待執行，預定於期末展示前完成並更新本文件。",
])
page_break()

# ================= Chapter 5 =================
h(1, "Chapter 5 需求追溯矩陣 (Requirements Traceability Matrix)")
para("下表對應 SRS 的每一項需求、實作該需求的設計元件（元件編號見 SDD 第 3 章）、驗證的測試案例與目前狀態。"
     "環境需求（ENR）、技術限制（TLM）、使用者議題（EUI）與風險（RSK）屬於條件與限制，不列入本表。")
rows = []
for rid, pri, desc, _mod in rtm.load_requirements(SRS):
    if not rid.startswith(rtm.TRACE_PREFIXES):
        continue
    comp, tcs, status = rtm.TRACE[rid]
    short = desc if len(desc) <= 46 else desc[:45] + "…"
    rows.append((rid, pri, short, comp, tcs, status))
table(rows, [1.9, 1.0, 5.4, 2.6, 2.8, 2.3], ["需求", "優先", "需求描述（摘要）", "設計元件", "測試案例", "狀態"],
      size=9, status_col=5)
st = Counter(next((o for o in ["通過", "未達標", "部分", "待執行", "未實作"] if s.startswith(o)), "其他")
             for _c, _t, s in (rtm.TRACE[r] for r in rtm.TRACE))
para(f"統計：共 {len(rtm.TRACE)} 項需求，通過 {st['通過']} 項、未達標 {st['未達標']} 項、部分實作或部分執行 {st['部分']} 項、"
     f"待執行 {st['待執行']} 項、未實作 {st['未實作']} 項。", indent=False)

D.save(OUT)
