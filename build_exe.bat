@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ====================================
echo   Destiny Book - Build Script
echo ====================================
echo.
echo Installing PyInstaller...
pip install pyinstaller -q
echo.
echo Building...
pyinstaller 命运之书.spec --clean
echo.
echo ====================================
echo   Build complete! Output: dist\命运之书.exe
echo ====================================
pause
