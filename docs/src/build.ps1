# 產生 docs/ 下的 SRS、SDD、STD。需要 Python（python-docx）、Google Chrome（畫圖）與 Microsoft Word（更新目錄）。
#   powershell -ExecutionPolicy Bypass -File docs\src\build.ps1 [-Python <python.exe>] [-SkipDiagrams]
param(
    [string]$Python = "python",
    [switch]$SkipDiagrams
)
$ErrorActionPreference = "Stop"
$src = $PSScriptRoot
$docs = Split-Path $src -Parent
$tmp = Join-Path $env:TEMP "ltt-docs"
New-Item -ItemType Directory -Force $tmp | Out-Null

if (-not $SkipDiagrams) {
    & $Python (Join-Path $src "diagrams.py")
    if ($LASTEXITCODE -ne 0) { throw "diagrams.py failed" }
}

# SRS 必須先產生：SDD、STD 從 SRS 讀取需求
$targets = @(
    @{ Script = "build_srs.py"; Out = "SRS_LTT_v1.0.docx" },
    @{ Script = "build_sdd.py"; Out = "SDD_LTT_v1.0.docx" },
    @{ Script = "build_std.py"; Out = "STD_LTT_v1.0.docx" }
)
# 先產生全部文件，再交給 Word 更新目錄與頁碼欄位後存到 docs/
foreach ($t in $targets) {
    Push-Location $src
    try { & $Python $t.Script (Join-Path $tmp $t.Out) } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw "$($t.Script) failed" }
}
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0  # 不顯示對話框，否則看不見的 Word 會卡住等待回應
try {
    foreach ($t in $targets) {
        $raw = [string](Join-Path $tmp $t.Out)
        $out = [string](Join-Path $docs $t.Out)
        $d = $word.Documents.Open($raw, $false, $false, $false)  # ConfirmConversions、ReadOnly、AddToRecentFiles
        $d.TablesOfContents.Item(1).Update()
        $d.Fields.Update() | Out-Null
        $d.SaveAs2($out, 16)
        $d.Close()
        Write-Host "built $out"
    }
} finally {
    $word.Quit()
}
