$node = 'C:\Users\lc13n\AppData\Local\Programs\nodejs\node.exe'
$bin  = 'C:\Users\lc13n\AppData\Local\npm-cache\_npx\1e7f6d9597241db0\node_modules\@deepseek-ai\dsh\lib\bin.js'
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$log  = "$env:TEMP\dsh-open.log"

# Kill all existing DSH node processes
Get-CimInstance Win32_Process | Where-Object {
    $_.Name -eq 'node.exe' -and $_.CommandLine -match 'bin\.js'
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

Remove-Item $log -Force -ErrorAction SilentlyContinue

# Start DSH — cmd redirect is real-time, no PowerShell buffering
Start-Process cmd -ArgumentList "/c `"$node`" `"$bin`" web --no-open >> `"$log`" 2>&1" -WindowStyle Hidden

# Wait up to 60s for URL
$url = $null
for ($i = 0; $i -lt 120; $i++) {
    Start-Sleep -Milliseconds 500
    $text = Get-Content $log -Raw -ErrorAction SilentlyContinue
    if ($text -match 'http://127\.0\.0\.1:\d+/\?[A-Za-z0-9=_&%-]+') {
        $url = $Matches[0]; break
    }
}

if (-not $url) {
    [System.Windows.Forms.MessageBox]::Show(
        "DSH did not start. Log: $log", "DeepSeek Chat",
        [System.Windows.Forms.MessageBoxButtons]::OK,
        [System.Windows.Forms.MessageBoxIcon]::Error)
    exit 1
}

# Wait until DSH actually responds
for ($i = 0; $i -lt 30; $i++) {
    try {
        $r = Invoke-WebRequest $url -TimeoutSec 2 -UseBasicParsing -MaximumRedirection 0 -ErrorAction Stop
        if ($r.StatusCode -in 200,302,303) { break }
    } catch { }
    Start-Sleep -Milliseconds 500
}

Start-Process $edge -ArgumentList "--app=$url --no-first-run --disable-extensions"
