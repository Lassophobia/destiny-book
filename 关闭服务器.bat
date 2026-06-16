@echo off
title Stop DestinyBook Server
echo.
echo ===========================
echo   DestinyBook Server Stop
echo ===========================
echo.

setlocal EnableDelayedExpansion
set "KILLED_ANY=0"

:: 1. Kill process on port 8765
echo [1/3] Checking port 8765...
set "FOUND_PID="
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :8765 ^| findstr LISTENING') do (
    set "FOUND_PID=%%a"
    echo         Found PID: %%a, killing...
    taskkill /PID %%a /F >nul 2>&1
    if !errorlevel! equ 0 (
        echo         [OK] PID %%a stopped
        set "KILLED_ANY=1"
    ) else (
        echo         [FAIL] PID %%a could not stop
    )
)
if "%FOUND_PID%"=="" (
    echo         No process on port 8765 (server not running)
)

:: 2. Kill ngrok
echo.
echo [2/3] Stopping ngrok...
taskkill /IM ngrok.exe /F >nul 2>&1
if %errorlevel% equ 0 (
    echo         [OK] ngrok stopped
    set "KILLED_ANY=1"
) else (
    echo         ngrok not running
)

:: 3. Remove stale graceful-shutdown marker
echo.
echo [3/3] Cleaning up marker file...
if exist "%~dp0.graceful_shutdown" (
    del "%~dp0.graceful_shutdown" >nul 2>&1
    echo         [OK] Marker removed
) else (
    echo         No marker file
)

:: 4. Close browser tabs with localhost:8765
echo.
echo [4/4] Closing browser tabs...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*localhost:8765*' } | ForEach-Object { Write-Host ('         Found: ' + $_.Name + ' PID:' + $_.ProcessId); Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; Write-Host '         [OK] Closed' }" 2>nul
if %errorlevel% equ 0 (
    set "KILLED_ANY=1"
)

:: Done
echo.
echo ===========================
if %KILLED_ANY% equ 1 (
    echo   Server stopped.
) else (
    echo   No running server found.
)
echo ===========================
echo.
pause
