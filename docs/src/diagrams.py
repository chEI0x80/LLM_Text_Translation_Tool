"""產生 SRS 用的架構圖與循序圖（HTML+SVG），再由 Chrome headless 截圖成 PNG。"""
import html, os, subprocess, sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "figures")
TMP = os.path.join(os.environ.get("TEMP", OUT), "ltt-diagrams")
os.makedirs(TMP, exist_ok=True)
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
FONT = "'Microsoft JhengHei', sans-serif"

DEFS = """<defs>
<marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
<path d="M0,0 L10,5 L0,10 z" fill="#333"/></marker></defs>"""


def esc(s):
    return html.escape(s)


def page(svg, w, h):
    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{{margin:0;background:#fff}} text{{font-family:{FONT}}}</style></head>
<body><svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{DEFS}{svg}</svg></body></html>"""


def shot(name, svg, w, h):
    path = os.path.join(TMP, name + ".html")  # HTML 只是中間檔
    with open(path, "w", encoding="utf-8") as f:
        f.write(page(svg, w, h))
    png = os.path.join(OUT, name + ".png")
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                    "--force-device-scale-factor=2", f"--window-size={w},{h}",
                    f"--screenshot={png}", "file:///" + path.replace("\\", "/")],
                   check=True, capture_output=True)
    print("ok", png)


# ---------------- 架構圖 ----------------
def box(x, y, w, h, title=None, fill="#fff", stroke="#333", dash=False, size=15, bold=True):
    d = ' stroke-dasharray="6,4"' if dash else ""
    s = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="{fill}" stroke="{stroke}" stroke-width="1.5"{d}/>'
    if title:
        fw = "bold" if bold else "normal"
        s += f'<text x="{x+10}" y="{y+22}" font-size="{size}" font-weight="{fw}">{esc(title)}</text>'
    return s


def sub(x, y, w, h, label, fill="#eaf1fb"):
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" fill="{fill}" stroke="#5b7db1"/>'
            f'<text x="{x+w/2}" y="{y+h/2+5}" font-size="14" text-anchor="middle">{esc(label)}</text>')


def line(pts, label=None, lx=None, ly=None, both=True):
    p = " ".join(f"{x},{y}" for x, y in pts)
    ms = ' marker-start="url(#ah)"' if both else ""
    s = f'<polyline points="{p}" fill="none" stroke="#333" stroke-width="1.6"{ms} marker-end="url(#ah)"/>'
    if label:
        s += f'<text x="{lx}" y="{ly}" font-size="13" fill="#b03030" font-weight="bold">{esc(label)}</text>'
    return s


def architecture():
    s = ""
    s += box(20, 20, 790, 730, "Google Chrome 瀏覽器（LTT 1.0.0 擴充功能）", fill="#fafafa", dash=True, size=16)
    # UI 1.1
    s += box(50, 60, 250, 180, "UI 1.1 使用者介面模組", fill="#fff")
    s += sub(70, 100, 210, 50, "UI 1.1.1 Popup 彈出視窗")
    s += sub(70, 165, 210, 50, "UI 1.1.2 Options 設定頁")
    # BGS 1.3
    s += box(500, 60, 280, 375, "BGS 1.3 Background 模組", fill="#fff")
    s += sub(520, 100, 240, 50, "BGS 1.3.1 翻譯排程器", "#eef7ea")
    s += sub(520, 165, 240, 50, "BGS 1.3.2 LLM 用戶端", "#eef7ea")
    s += sub(520, 230, 240, 50, "BGS 1.3.3 回應解析器", "#eef7ea")
    s += sub(520, 295, 240, 50, "BGS 1.3.4 翻譯快取", "#eef7ea")
    s += sub(520, 360, 240, 50, "BGS 1.3.5 譯文品質檢查", "#eef7ea")
    # CTS 1.2
    s += box(50, 300, 300, 430, "CTS 1.2 Content Script 模組", fill="#fff")
    s += sub(70, 340, 260, 50, "CTS 1.2.1 文字擷取器", "#fdf3e6")
    s += sub(70, 405, 260, 50, "CTS 1.2.2 譯文渲染器", "#fdf3e6")
    s += sub(70, 470, 260, 50, "CTS 1.2.3 原文管理器", "#fdf3e6")
    s += sub(70, 535, 260, 50, "CTS 1.2.4 頁面監聽器", "#fdf3e6")
    s += sub(70, 600, 260, 50, "CTS 1.2.5 原文提示", "#fdf3e6")
    s += sub(70, 665, 260, 50, "CTS 1.2.6 選取文字翻譯", "#fdf3e6")
    # storage / DOM
    s += box(500, 505, 280, 70, None, fill="#f3f3f3")
    s += '<text x="640" y="535" font-size="14" text-anchor="middle" font-weight="bold">chrome.storage.local</text>'
    s += '<text x="640" y="557" font-size="13" text-anchor="middle">（設定、翻譯快取）</text>'
    s += box(410, 590, 75, 140, None, fill="#f3f3f3")
    s += '<text x="447" y="655" font-size="14" text-anchor="middle" font-weight="bold">網頁</text>'
    s += '<text x="447" y="675" font-size="14" text-anchor="middle" font-weight="bold">DOM</text>'
    # 外部 LLM
    s += box(905, 170, 210, 110, None, fill="#fff3f3", stroke="#b03030")
    s += '<text x="1010" y="212" font-size="15" text-anchor="middle" font-weight="bold">LLM 伺服器</text>'
    s += '<text x="1010" y="236" font-size="13" text-anchor="middle">OpenAI 相容 API</text>'
    s += '<text x="1010" y="256" font-size="13" text-anchor="middle">/v1/chat/completions</text>'
    # 連線
    s += line([(150, 240), (150, 300)], "IIR-001 / 002", 160, 275)
    s += line([(350, 325), (500, 325)], "IIR-003 / 004", 356, 318)
    s += line([(300, 190), (500, 190)], "IIR-007", 370, 183)
    s += line([(300, 215), (450, 215), (450, 480), (640, 480), (640, 505)], "IIR-005", 458, 470)
    s += line([(700, 435), (700, 505)], "IIR-006", 708, 475)
    s += line([(350, 660), (410, 660)], "EIR-003", 354, 652)
    s += line([(780, 225), (905, 225)], "EIR-001 / 002", 818, 215)
    shot("fig_arch", s, 1135, 770)


# ---------------- 循序圖 ----------------
def sequence(name, parts, msgs):
    gap, top, step = 190, 20, 48
    w = 40 + gap * len(parts)
    xs = {p: 40 + gap * i + gap / 2 - 20 for i, p in enumerate(parts)}
    h = top + 60 + step * len(msgs) + 40
    s = ""
    for p, x in xs.items():
        s += f'<rect x="{x-75}" y="{top}" width="150" height="40" rx="4" fill="#eaf1fb" stroke="#5b7db1"/>'
        s += f'<text x="{x}" y="{top+26}" font-size="15" text-anchor="middle" font-weight="bold">{esc(p)}</text>'
        s += f'<line x1="{x}" y1="{top+40}" x2="{x}" y2="{h-15}" stroke="#999" stroke-dasharray="5,4"/>'
    y = top + 40 + step
    for m in msgs:
        a, b, label = m[0], m[1], m[2]
        ret = len(m) > 3 and m[3] == "ret"
        dash = ' stroke-dasharray="6,4"' if ret else ""
        if a == b:
            x = xs[a]
            s += (f'<path d="M{x},{y-14} L{x+40},{y-14} L{x+40},{y+6} L{x+4},{y+6}" fill="none" stroke="#333" '
                  f'stroke-width="1.5" marker-end="url(#ah)"/>')
            s += f'<text x="{x+48}" y="{y}" font-size="13">{esc(label)}</text>'
        else:
            x1, x2 = xs[a], xs[b]
            off = 4 if x2 > x1 else -4
            s += (f'<line x1="{x1}" y1="{y}" x2="{x2-off}" y2="{y}" stroke="#333" stroke-width="1.5"{dash} '
                  f'marker-end="url(#ah)"/>')
            s += f'<text x="{(x1+x2)/2}" y="{y-7}" font-size="13" text-anchor="middle">{esc(label)}</text>'
        y += step
    shot(name, s, w, h)


U, P, O, C, B, S, L = "使用者", "Popup", "設定頁", "Content Script", "Background", "chrome.storage", "LLM 伺服器"

sequence("fig_seq1", [U, P, C, B, L], [
    (U, P, "點擊「翻譯此頁」"),
    (P, C, "translatePage(目標語言)  [IIR-001]"),
    (C, C, "擷取文字區塊、轉換佔位符"),
    (C, B, "translateBatch(段落批次)  [IIR-003]"),
    (B, B, "查詢翻譯快取"),
    (B, L, "POST /chat/completions  [EIR-001]"),
    (L, B, "譯文 JSON 陣列", "ret"),
    (B, B, "解析驗證、寫入快取"),
    (B, C, "譯文 / 錯誤代碼  [IIR-004]", "ret"),
    (C, C, "覆蓋原文、保存原文對照"),
    (C, P, "翻譯進度 / 完成狀態  [IIR-002]", "ret"),
    (P, U, "顯示翻譯完成", "ret"),
])

sequence("fig_seq2", [U, P, C], [
    (U, P, "點擊「顯示原文」"),
    (P, C, "restorePage()  [IIR-002]"),
    (C, C, "依原文對照表還原文字"),
    (C, P, "還原完成", "ret"),
    (P, U, "顯示未翻譯狀態", "ret"),
])

sequence("fig_seq3", [U, O, S, B, L], [
    (U, O, "輸入 API URL、Key、模型"),
    (O, S, "儲存設定  [IIR-005]"),
    (U, O, "點擊「測試連線」"),
    (O, B, "testConnection()  [IIR-007]"),
    (B, S, "讀取設定  [IIR-005]"),
    (B, L, "GET /models  [EIR-002]"),
    (L, B, "可用模型列表 / 錯誤", "ret"),
    (B, O, "測試結果", "ret"),
    (O, U, "顯示成功或失敗原因", "ret"),
])

sequence("fig_seq4", [U, C, B, L], [
    (U, C, "捲動頁面 / 頁面動態載入新內容"),
    (C, C, "頁面監聽器偵測新段落"),
    (C, C, "擷取新段落"),
    (C, B, "translateBatch(新段落)  [IIR-003]"),
    (B, L, "POST /chat/completions  [EIR-001]"),
    (L, B, "譯文 JSON 陣列", "ret"),
    (B, C, "譯文  [IIR-004]", "ret"),
    (C, C, "覆蓋新段落原文"),
])

architecture()

# ---------------- 狀態圖 ----------------
def state_node(x, y, w, h, title, sub=None, fill="#eaf1fb", stroke="#5b7db1"):
    s = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="22" fill="{fill}" stroke="{stroke}" stroke-width="1.8"/>'
    ty = y + h / 2 + (-4 if sub else 6)
    s += f'<text x="{x+w/2}" y="{ty}" font-size="16" text-anchor="middle" font-weight="bold">{esc(title)}</text>'
    if sub:
        s += f'<text x="{x+w/2}" y="{ty+22}" font-size="13" text-anchor="middle" fill="#444">{esc(sub)}</text>'
    return s


def arrow(d, label, lx, ly, anchor="middle"):
    return (f'<path d="{d}" fill="none" stroke="#333" stroke-width="1.6" marker-end="url(#ah)"/>'
            f'<text x="{lx}" y="{ly}" font-size="13" text-anchor="{anchor}">{esc(label)}</text>')


def start_dot(cx, cy):
    return f'<circle cx="{cx}" cy="{cy}" r="9" fill="#333"/>'


def page_states():
    s = start_dot(40, 150)
    s += arrow("M49,150 L118,150", "注入", 84, 140)
    s += state_node(120, 110, 170, 80, "IDLE 未翻譯", "active = false")
    s += state_node(470, 20, 220, 80, "TRANSLATED 已翻譯", "active，無等待中段落", "#eef7ea", "#4f8a3c")
    s += state_node(470, 200, 220, 80, "TRANSLATING 翻譯中", "active，有等待中段落", "#fdf3e6", "#c7883a")
    s += arrow("M290,130 C360,90 400,60 468,60", "translatePage()", 330, 75)
    s += arrow("M560,100 L560,198", "段落進入畫面 → 送出翻譯", 548, 155, "end")
    s += arrow("M610,200 L610,102", "", 0, 0)
    s += '<text x="622" y="128" font-size="13">所有段落收到譯文或失敗</text>'
    s += arrow("M470,250 C380,250 330,220 290,175", "restorePage()", 300, 245)
    s += arrow("M470,45 C380,20 250,30 210,108", "restorePage()", 300, 30)
    s += '<text x="20" y="320" font-size="12.5" fill="#555">Popup 依 GET_STATUS 回傳的 state 顯示「尚未翻譯／翻譯中／已翻譯」（IIR-002、UIR-004）。換語言時先 restorePage() 再 translatePage()。</text>'
    shot("fig_state_page", s, 860, 340)


def block_states():
    s = start_dot(40, 110)
    s += state_node(90, 70, 150, 80, "未處理", "無 data-ltt-state")
    s += arrow("M49,110 L88,110", "", 0, 0)
    s += state_node(330, 70, 150, 80, "pending", "半透明（UIR-007）", "#fdf3e6", "#c7883a")
    s += state_node(580, 10, 170, 80, "translated", "已覆蓋譯文", "#eef7ea", "#4f8a3c")
    s += state_node(580, 140, 170, 80, "error", "保留原文，紅色虛線", "#fbe4e4", "#b03030")
    s += arrow("M240,110 L328,110", "進入畫面", 284, 100)
    s += arrow("M480,95 L578,55", "收到譯文", 525, 62)
    s += arrow("M480,125 L578,175", "失敗／連線中斷", 500, 185, "end")
    s += arrow("M665,220 C665,290 165,290 165,152", "restorePage()（任何狀態）：放回原始節點、移除標記（FNR-005）", 415, 280)
    shot("fig_state_block", s, 800, 300)


page_states()
block_states()



# ---------------- 設計層級循序圖（SDD 用，依實際模組與訊息繪製） ----------------
PM, CM, MON, SW, LC = "Popup", "main.js", "page-monitor", "service-worker", "llm-client"
sequence("fig_sd_translate", [PM, CM, MON, SW, LC, L], [
    (PM, PM, "executeScript(loader.js)，等待 __lttReady"),
    (PM, CM, "tabs.sendMessage  TRANSLATE_PAGE {targetLang}"),
    (CM, CM, "collectBlocks(document.body)"),
    (CM, MON, "observe(blocks)"),
    (MON, CM, "onFlush(畫面附近的段落)，150ms 合併", "ret"),
    (CM, CM, "toSegment()、store.mark(pending)"),
    (CM, SW, "port  TRANSLATE_SEGMENTS {segments, targetLang}"),
    (SW, SW, "查詢翻譯快取 cache.getMany()"),
    (SW, CM, "port  BATCH_RESULT（快取命中的段落）", "ret"),
    (SW, SW, "未命中的段落 makeBatches()，limit(依服務：自架 1、其他 3)"),
    (SW, LC, "translateTexts(settings, texts, {stream, onSegment})"),
    (LC, L, "POST /chat/completions（自架伺服器 stream: true）"),
    (L, LC, "串流片段（SSE）/ JSON 譯文陣列", "ret"),
    (LC, SW, "onSegment(i, 譯文)：每段完成即回報", "ret"),
    (SW, CM, "port  BATCH_RESULT（單段譯文）", "ret"),
    (LC, LC, "parseTranslationArray() 驗證整批，失敗重試"),
    (LC, SW, "譯文陣列 / LlmError", "ret"),
    (SW, SW, "cache.setMany(譯文)"),
    (SW, CM, "port  BATCH_RESULT（其餘段落或錯誤）", "ret"),
    (CM, CM, "renderTranslation()、store.replace()"),
    (PM, CM, "每 700ms  GET_STATUS"),
    (CM, PM, "{state, total, done, failed}", "ret"),
])

OPT, PERM, ST = "options.js", "chrome.permissions", "chrome.storage"
sequence("fig_sd_options", [U, OPT, PERM, ST, SW, L], [
    (U, OPT, "切換 LLM 服務"),
    (OPT, OPT, "目前欄位存入 profiles，載入新服務欄位"),
    (U, OPT, "按「測試連線」"),
    (OPT, OPT, "必填檢查、金鑰防呆（SFR-004）"),
    (OPT, PERM, "permissions.request(網址來源)"),
    (PERM, OPT, "使用者允許", "ret"),
    (OPT, ST, "saveSettings(...)"),
    (OPT, SW, "runtime.sendMessage  TEST_CONNECTION"),
    (SW, ST, "loadSettings()"),
    (SW, L, "GET /models"),
    (L, SW, "模型列表", "ret"),
    (SW, OPT, "{ok, models} / {ok:false, error}", "ret"),
    (OPT, ST, "未填模型時自動帶入第一個"),
])

SB = "selection-bubble"
sequence("fig_sd_selection", [U, SW, SB, LC, L], [
    (U, SW, "右鍵選單「用 LLM 翻譯選取的文字」"),
    (SW, SW, "injectContentScript(分頁, 框架)"),
    (SW, SB, "tabs.sendMessage  SHOW_SELECTION {targetLang}"),
    (SB, SB, "取得選取文字與位置，顯示「翻譯中…」"),
    (SB, SW, "runtime.sendMessage  TRANSLATE_TEXT {text}"),
    (SW, SW, "查詢翻譯快取（命中則直接回傳）"),
    (SW, LC, "translateTexts(settings, [text])"),
    (LC, L, "POST /chat/completions"),
    (L, LC, "JSON 譯文陣列", "ret"),
    (LC, SW, "譯文", "ret"),
    (SW, SB, "{ok, text} / {ok:false, error}", "ret"),
    (SB, U, "在選取處下方顯示譯文", "ret"),
])
