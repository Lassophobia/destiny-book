@echo off
cd /d "%~dp0"

echo ==========================================
echo   Interactive Fiction Launcher
echo ==========================================
echo.

REM --- Check Python ---
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python not found.
    echo   Please install Python 3.10 or newer.
    echo   https://www.python.org/downloads/
    pause
    exit /b 1
)
echo Python found:
python --version

REM --- Check and install dependencies ---
echo.
echo Checking dependencies...
python -c "import flask, requests" >nul 2>&1
if errorlevel 1 (
    echo Installing requirements...
    echo.
    echo   Step 1/2: Tsinghua mirror
    python -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
    if errorlevel 1 (
        echo.
        echo   Step 2/2: Default PyPI
        python -m pip install -r requirements.txt
        if errorlevel 1 (
            echo.
            echo [ERROR] Failed to install dependencies.
            echo   Please check your internet connection.
            echo   Try: python -m pip install flask requests -i https://pypi.tuna.tsinghua.edu.cn/simple
            pause
            exit /b 1
        )
    )
)
echo Dependencies OK.

REM --- Start server ---
echo.
echo Starting local server...
echo.
echo   http://127.0.0.1:8765
echo.
echo ==========================================
echo.

start "" /B python ai_server.py
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:8765
pause
