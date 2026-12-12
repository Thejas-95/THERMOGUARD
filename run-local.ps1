# THERMOGUARD local run: backend API (port 8000) + dashboard (port 5173), independent of Render/Firebase.
# Usage:  double-click run-local.cmd   (or: powershell -ExecutionPolicy Bypass -File run-local.ps1)
# Options: -Install   force reinstall of Python and npm dependencies
#          -NoBrowser do not open the browser
param([switch]$Install, [switch]$NoBrowser)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Frontend = Join-Path $Root "frontend"
Set-Location $Root

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Stop-WithError($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; Read-Host "Press Enter to close" | Out-Null; exit 1 }

# 1. Python 3.12
Write-Step "Checking Python"
$Python = $null
foreach ($candidate in @("python", "py")) {
    if (Get-Command $candidate -ErrorAction SilentlyContinue) { $Python = $candidate; break }
}
if (-not $Python) { Stop-WithError "Python not found. Install Python 3.12 from https://www.python.org/downloads/ and tick 'Add to PATH'." }
$pyVersion = & $Python -c "import sys; print('%d.%d' % sys.version_info[:2])"
Write-Host "    $Python $pyVersion"
if ($pyVersion -ne "3.12") { Write-Host "    Warning: tested on Python 3.12; you have $pyVersion." -ForegroundColor Yellow }

# 2. Node.js / npm
Write-Step "Checking Node.js"
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Stop-WithError "npm not found. Install Node.js LTS from https://nodejs.org/" }
Write-Host "    node $(node --version)"

# 3. .env
Write-Step "Checking .env"
$EnvFile = Join-Path $Root ".env"
if (-not (Test-Path $EnvFile)) {
    Copy-Item (Join-Path $Root ".env.example") $EnvFile
    Write-Host "    Created .env from .env.example. Add your Gemini keys to GEMINI_API_KEYS in .env to enable the assistant." -ForegroundColor Yellow
} else {
    Write-Host "    .env found"
}

# 4. Python dependencies
& $Python -c "import fastapi, uvicorn, pandas, numpy, scipy, yaml, httpx, multipart" 2>$null
if ($Install -or $LASTEXITCODE -ne 0) {
    Write-Step "Installing Python dependencies"
    & $Python -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { Stop-WithError "pip install failed." }
}

# 5. Frontend dependencies
if ($Install -or -not (Test-Path (Join-Path $Frontend "node_modules"))) {
    Write-Step "Installing frontend dependencies"
    Push-Location $Frontend
    npm install
    $code = $LASTEXITCODE
    Pop-Location
    if ($code -ne 0) { Stop-WithError "npm install failed." }
}

# 6. Ports free?
foreach ($port in @(8000, 5173)) {
    $busy = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if ($busy) { Stop-WithError "Port $port is already in use (PID $($busy[0].OwningProcess)). Close that program or the previous THERMOGUARD windows first." }
}

# 7. Start both servers in their own windows
Write-Step "Starting API on http://localhost:8000"
Start-Process powershell -WorkingDirectory $Root -ArgumentList @(
    "-NoExit", "-Command",
    "`$Host.UI.RawUI.WindowTitle = 'THERMOGUARD API'; & $Python -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
)
Write-Step "Starting dashboard on http://localhost:5173"
Start-Process powershell -WorkingDirectory $Frontend -ArgumentList @(
    "-NoExit", "-Command",
    "`$Host.UI.RawUI.WindowTitle = 'THERMOGUARD dashboard'; npm run dev"
)

# 8. Wait for the API, then open the browser
Write-Step "Waiting for the API to become healthy"
$healthy = $false
for ($i = 0; $i -lt 60; $i++) {
    try {
        $r = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/v1/health" -TimeoutSec 2
        $healthy = $true
        break
    } catch { Start-Sleep -Seconds 1 }
}
if (-not $healthy) { Stop-WithError "API did not start within 60 s. Check the 'THERMOGUARD API' window for the error." }
Write-Host "    API healthy: $($r.row_count) readings loaded, data as of $($r.as_of)" -ForegroundColor Green
try {
    $a = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/v1/assistant/status" -TimeoutSec 5
    if ($a.configured) { Write-Host "    Gemini assistant: $($a.keys_total) key(s) configured, $($a.keys_available) available" -ForegroundColor Green }
    else { Write-Host "    Gemini assistant: no keys configured (add GEMINI_API_KEYS to .env and restart)" -ForegroundColor Yellow }
} catch { }

if (-not $NoBrowser) { Start-Process "http://localhost:5173" }
Write-Host ""
Write-Host "THERMOGUARD is running locally." -ForegroundColor Green
Write-Host "  Dashboard: http://localhost:5173"
Write-Host "  API docs:  http://localhost:8000/docs"
Write-Host "Close the two THERMOGUARD windows to stop."
