# Rebuilds Talentra-Complete-Guide.pdf from talentra-guide.html using Chrome or Edge (headless).
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File docs\guide\build.ps1
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$browsers = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$browser = $browsers | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { throw "Chrome or Edge not found. Open talentra-guide.html in a browser and print to PDF (A4, background graphics on)." }
$src = (Resolve-Path (Join-Path $here "talentra-guide.html")).Path
$out = Join-Path $here "Talentra-Complete-Guide.pdf"
$profile = Join-Path $env:TEMP "talentra-guide-pdf"
& $browser --headless=new --disable-gpu --no-pdf-header-footer "--user-data-dir=$profile" --virtual-time-budget=5000 "--print-to-pdf=$out" ("file:///" + ($src -replace '\\','/'))
Write-Host "Wrote $out"
