@echo off
cd /d "%~dp0"
echo ================================
echo   Destiny Book - Launcher
echo ================================
echo.

:: Check Python
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python not found. Please install Python 3.8+ from https://www.python.org/
    echo          Make sure to check "Add Python to PATH" during installation.
    pause
    exit /b 1
)

:: Check & install dependencies
echo Checking dependencies...
python -c "import flask, requests" >nul 2>&1
if %errorlevel% neq 0 (
    echo Installing requirements...
    pip install -r requirements.txt
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install dependencies. Try: pip install flask requests
        pause
        exit /b 1
    )
)
echo Dependencies OK.
echo.

python launch.py
pause
