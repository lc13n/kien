$node = 'C:\Users\lc13n\AppData\Local\Programs\nodejs\node.exe'
$bin  = 'C:\Users\lc13n\AppData\Local\npm-cache\_npx\1e7f6d9597241db0\node_modules\@deepseek-ai\dsh\lib\bin.js'
$log  = Join-Path $PSScriptRoot 'server.log'
$err  = Join-Path $PSScriptRoot 'server-error.log'

# Kill ALL node processes running any dsh web instance
Get-CimInstance Win32_Process | Where-Object {
    $_.Name -eq 'node.exe' -and $_.CommandLine -match 'dsh.*web|bin\.js.*web'
} | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
# Also kill anything holding port 3080
$pid3080 = (Get-NetTCPConnection -State Listen -LocalPort 3080 -ErrorAction SilentlyContinue).OwningProcess
if ($pid3080) { Stop-Process -Id $pid3080 -Force -ErrorAction SilentlyContinue }

Start-Sleep -Seconds 2

# Start DSH — RedirectStandardOutput writes in real-time (no PowerShell buffering)
Start-Process -FilePath $node -ArgumentList "$bin web --no-open" `
    -RedirectStandardOutput $log -RedirectStandardError $err `
    -WindowStyle Hidden -Wait
