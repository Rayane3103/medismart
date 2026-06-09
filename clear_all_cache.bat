@echo off
echo ========================================
echo MediSmart Cache Clear Script
echo ========================================
echo.

echo [1/5] Stopping any running processes...
taskkill /F /IM cardio_cabinet_pro.exe 2>nul
taskkill /F /IM python.exe 2>nul
timeout /t 2 /nobreak >nul

echo [2/5] Clearing build cache...
cd /d "c:\Users\rayan\Desktop\medismart.logiciel-main"
if exist "dist" rmdir /S /Q dist
if exist "node_modules\.vite" rmdir /S /Q node_modules\.vite
echo Build cache cleared

echo [3/5] Clearing application data...
cd /d "c:\Users\rayan\Desktop\medismart.logiciel-main\data"
if exist "cardiologie.sqlite3" del /F cardiologie.sqlite3
if exist "medical_db.db" del /F medical_db.db
echo Application data cleared

echo [4/5] Clearing Windows app data...
if exist "%LOCALAPPDATA%\MediSmart" rmdir /S /Q "%LOCALAPPDATA%\MediSmart"
echo Windows app data cleared

echo [5/5] Clearing browser storage...
echo Please manually clear browser localStorage:
echo - Press F12 in browser
echo - Go to Application ^> Local Storage
echo - Clear your app's storage
echo.

echo ========================================
echo Cache Clear Complete!
echo ========================================
echo.
echo Next steps:
echo 1. Close all browsers
echo 2. Run: npm run dev (for web) or npm run desktop:dev (for desktop)
echo.
pause