@echo off
echo === MediSmart Fresh Start Script ===
echo This will reset your app to a clean state (no saved data)
echo.

echo Stopping any running backend servers...
taskkill /F /IM python.exe 2>nul
taskkill /F /IM pythonw.exe 2>nul
timeout /t 2 /nobreak >nul

echo Removing database file...
cd /d "c:\Users\rayan\Desktop\medismart.logiciel-main\data"
if exist "cardiologie.sqlite3" (
    del /F "cardiologie.sqlite3"
    echo [OK] Database removed
) else (
    echo [OK] No existing database found
)

if exist "medical_db.db" (
    del /F "medical_db.db"
    echo [OK] Medical database removed
)

echo.
echo === Reset Complete ===
echo Your app will start with a fresh database.
echo Run the following commands to start your app:
echo.
echo 1. Start backend: npm run api
echo 2. Start frontend: npm run dev
echo.
echo Or run both at once: npm run dev:full
echo.
pause