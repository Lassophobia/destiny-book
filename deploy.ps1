<#
.SYNOPSIS
  Destiny Book - Cloud Deploy Script for Windows Server 2022
.DESCRIPTION
  One-click deployment: finds Python, creates venv, installs deps,
  configures firewall, and prints access URL.
  Must run as Administrator (firewall rule needs elevation).
.PARAMETER Port
  TCP port to listen on (default 8765).
.PARAMETER SetupAutoStart
  Register as a Scheduled Task to auto-start on boot.
.PARAMETER Uninstall
  Remove Scheduled Task and firewall rule.
.EXAMPLE
  .\deploy.ps1
  .\deploy.ps1 -Port 8080
  .\deploy.ps1 -SetupAutoStart
  .\deploy.ps1 -Uninstall
#>

param(
    [int]$Port = 8765,
    [switch]$SetupAutoStart,
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ServerScript = Join-Path $ScriptDir "deploy_entry.py"
$PROJECT = "DestinyBook"
$FWRuleName = "$PROJECT Port $Port"

Write-Host ("=" * 48) -ForegroundColor Cyan
Write-Host "  Destiny Book - Server Deploy" -ForegroundColor Cyan
Write-Host ("=" * 48) -ForegroundColor Cyan
Write-Host ""

# ============================================================
# UNINSTALL MODE
# ============================================================
if ($Uninstall) {
    Write-Host "[1/2] Removing Scheduled Task..." -ForegroundColor Yellow
    Unregister-ScheduledTask -TaskName $PROJECT -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "  [OK] Removed" -ForegroundColor Green

    Write-Host "[2/2] Removing firewall rule..." -ForegroundColor Yellow
    Remove-NetFirewallRule -DisplayName $FWRuleName -ErrorAction SilentlyContinue
    Write-Host "  [OK] Removed" -ForegroundColor Green

    Write-Host ""
    Write-Host "Uninstall done." -ForegroundColor Green
    exit 0
}

# ============================================================
# STEP 1: Find Python
# ============================================================
Write-Host "[1/5] Finding Python..." -ForegroundColor Yellow

$Python = $null

# Try PATH first
try { $p = (Get-Command python -ErrorAction Stop).Source; if (Test-Path $p) { $Python = $p } } catch {}
try { if (-not $Python) { $p = (Get-Command python3 -ErrorAction Stop).Source; if (Test-Path $p) { $Python = $p } } } catch {}

# Try common install locations
$commonPaths = @(
    "C:\Python311\python.exe",
    "C:\Python312\python.exe",
    "C:\Python313\python.exe",
    "C:\Python310\python.exe",
    "C:\Python39\python.exe"
)
foreach ($cp in $commonPaths) {
    if ((-not $Python) -and (Test-Path $cp)) { $Python = $cp; break }
}

# Try Program Files wildcard
if (-not $Python) {
    $pyDirs = Get-ChildItem "C:\Program Files\Python*" -Directory -ErrorAction SilentlyContinue
    foreach ($d in $pyDirs) {
        $exe = Join-Path $d.FullName "python.exe"
        if (Test-Path $exe) { $Python = $exe; break }
    }
}

if (-not $Python) {
    Write-Host "  [ERR] Python not found!" -ForegroundColor Red
    Write-Host "  Install Python 3.11+ from https://www.python.org/downloads/" -ForegroundColor White
    Write-Host "  Make sure to check 'Add Python to PATH' during install." -ForegroundColor White
    exit 1
}
$pyVersion = & $Python --version 2>&1
Write-Host "  [OK] $pyVersion  ($Python)" -ForegroundColor Green

# ============================================================
# STEP 2: Create venv and install dependencies
# ============================================================
Write-Host "[2/5] Installing Python dependencies..." -ForegroundColor Yellow
$VenvDir = Join-Path $ScriptDir ".venv"

# Recreate if Python path changed
$MarkerFile = Join-Path $VenvDir ".python-path"
$needRecreate = $true
if (Test-Path $MarkerFile) {
    $storedPath = Get-Content $MarkerFile -Raw
    if ($storedPath.Trim() -eq $Python) { $needRecreate = $false }
}

if ($needRecreate) {
    Write-Host "  Creating virtual environment..." -ForegroundColor Gray
    if (Test-Path $VenvDir) { Remove-Item -Recurse -Force $VenvDir }
    & $Python -m venv $VenvDir
    $Python | Out-File -FilePath $MarkerFile -NoNewline
}

$Pip = Join-Path $VenvDir "Scripts\pip.exe"
$RequirementsFile = Join-Path $ScriptDir "requirements_server.txt"

Write-Host "  Installing flask, requests, waitress (Alibaba mirror)..." -ForegroundColor Gray
$PipArgs = @(
    "install", "-r", $RequirementsFile,
    "-i", "https://mirrors.aliyun.com/pypi/simple",
    "--trusted-host", "mirrors.aliyun.com",
    "--quiet", "--disable-pip-version-check"
)
$pipOutput = & $Pip $PipArgs 2>&1
foreach ($line in $pipOutput) {
    if ($line -match "^Successfully|^Requirement already") {
        Write-Host "  $line" -ForegroundColor Gray
    }
}
Write-Host "  [OK] Dependencies installed" -ForegroundColor Green

# ============================================================
# STEP 3: Configure Windows Firewall
# ============================================================
Write-Host "[3/5] Configure Windows Firewall..." -ForegroundColor Yellow
$existingRule = Get-NetFirewallRule -DisplayName $FWRuleName -ErrorAction SilentlyContinue
if ($existingRule) {
    Write-Host "  Firewall rule already exists, skipping." -ForegroundColor Gray
} else {
    New-NetFirewallRule -DisplayName $FWRuleName `
        -Direction Inbound -Protocol TCP -LocalPort $Port `
        -Action Allow -Profile Any | Out-Null
    Write-Host "  [OK] Port $Port opened" -ForegroundColor Green
}

# ============================================================
# STEP 4: Ensure data directories
# ============================================================
$DataDir = Join-Path $ScriptDir ".workbuddy"
$QueueDir = Join-Path $DataDir "ai_queue"
$RespDir  = Join-Path $DataDir "ai_responses"
foreach ($d in @($DataDir, $QueueDir, $RespDir)) {
    if (-not (Test-Path $d)) {
        New-Item -ItemType Directory -Path $d -Force | Out-Null
    }
}
Write-Host "  [OK] Data directories ready" -ForegroundColor Green

# ============================================================
# STEP 5: Auto-start (optional)
# ============================================================
if ($SetupAutoStart) {
    Write-Host "[4/5] Register auto-start task..." -ForegroundColor Yellow

    $TaskAction = New-ScheduledTaskAction `
        -Execute (Join-Path $VenvDir "Scripts\python.exe") `
        -Argument "`"$ServerScript`"" `
        -WorkingDirectory $ScriptDir

    $TaskTrigger = New-ScheduledTaskTrigger -AtStartup

    $TaskSettings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -RestartCount 3 `
        -RestartInterval (New-TimeSpan -Minutes 1) `
        -ExecutionTimeLimit (New-TimeSpan -Days 0)

    $TaskPrincipal = New-ScheduledTaskPrincipal `
        -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest

    Unregister-ScheduledTask -TaskName $PROJECT -Confirm:$false -ErrorAction SilentlyContinue
    Register-ScheduledTask -TaskName $PROJECT `
        -Action $TaskAction -Trigger $TaskTrigger `
        -Settings $TaskSettings -Principal $TaskPrincipal -Force | Out-Null

    Write-Host "  [OK] Auto-start task registered" -ForegroundColor Green

    Start-ScheduledTask -TaskName $PROJECT
    Write-Host "  [OK] Task started" -ForegroundColor Green
}

# ============================================================
# DONE - Print access instructions
# ============================================================
Write-Host "[5/5] Done!" -ForegroundColor Yellow
Write-Host ""

$ServerPython = Join-Path $VenvDir "Scripts\python.exe"

if ($SetupAutoStart) {
    Write-Host "  Server is running via Scheduled Task." -ForegroundColor Gray
    Write-Host "  Check status: Get-ScheduledTask -TaskName $PROJECT" -ForegroundColor Gray
} else {
    Write-Host ("=" * 48) -ForegroundColor Cyan
    Write-Host "  Deploy complete! Start the server:" -ForegroundColor White
    Write-Host ""
    Write-Host "  & '$ServerPython' '$ServerScript'" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "  To enable auto-start on boot:" -ForegroundColor White
    Write-Host "  .\deploy.ps1 -SetupAutoStart" -ForegroundColor Gray
    Write-Host ("=" * 48) -ForegroundColor Cyan
}

# Get public IP
Write-Host ""
Write-Host "  Fetching public IP..." -ForegroundColor Gray
try {
    $publicIP = (Invoke-RestMethod -Uri "http://ipinfo.io/ip" -TimeoutSec 5).Trim()
    Write-Host "  Public IP:  $publicIP" -ForegroundColor Green
    Write-Host ""
    Write-Host "  >>> Access URL:  http://${publicIP}:$Port" -ForegroundColor Yellow
    Write-Host ""
} catch {
    Write-Host "  Cannot fetch public IP." -ForegroundColor Yellow
    Write-Host "  >>> Access URL:  http://<YOUR-PUBLIC-IP>:$Port" -ForegroundColor Yellow
    Write-Host ""
}

Write-Host ("=" * 48) -ForegroundColor Magenta
Write-Host "  !!! IMPORTANT: Alibaba Cloud Security Group !!!" -ForegroundColor Magenta
Write-Host "  1. Open https://ecs.console.aliyun.com/" -ForegroundColor White
Write-Host "  2. Find your ECS instance -> Security Group -> Rules" -ForegroundColor White
Write-Host "  3. Add Inbound Rule: Port $Port, Source 0.0.0.0/0" -ForegroundColor White
Write-Host ("=" * 48) -ForegroundColor Magenta
