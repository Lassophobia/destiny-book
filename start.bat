@echo off
cd /d "%~dp0"
title Destiny Book Server
echo ================================================
echo   Destiny Book - Start Server
echo ================================================
echo.
echo Starting waitress on 0.0.0.0:8765 ...
echo Press Ctrl+C or close this window to stop.
echo.
.venv\Scripts\python.exe deploy_entry.py
pause
