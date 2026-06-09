@echo off
setlocal EnableDelayedExpansion
title MediSmart - Build Installer

echo.
echo ============================================================
echo   MediSmart Pro - Build Installer
echo ============================================================
echo.

:: --- Step 1: Check Python ---
python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python not found. Install Python 3.11+ and retry.
    pause & exit /b 1
)
echo [OK] Python found.

:: --- Step 2: Install Python requirements ---
echo [INFO] Installing Python requirements...
python -m pip install -r backend\requirements.txt --quiet
if errorlevel 1 (
    echo [ERROR] Failed to install Python requirements.
    pause & exit /b 1
)
echo [OK] Python requirements installed.

:: --- Step 3: Install PyInstaller ---
echo [INFO] Installing PyInstaller...
python -m pip install pyinstaller --quiet
if errorlevel 1 (
    echo [ERROR] Failed to install PyInstaller.
    pause & exit /b 1
)
echo [OK] PyInstaller ready.

:: --- Step 4: Build backend executable ---
echo [INFO] Building backend executable (this may take 2-3 minutes)...
python -m PyInstaller backend/desktop_server.py --name cardio-backend --distpath src-tauri\binaries --workpath build\pyinstaller\work --noconfirm --add-data "backend/schema.sql;backend" --add-data "backend/medications_seed.json;backend" --add-data "backend/default_logo.png;backend" --hidden-import uvicorn --hidden-import fastapi --hidden-import sqlite3
if errorlevel 1 (
    echo [ERROR] PyInstaller build failed.
    pause & exit /b 1
)
echo [OK] Backend executable built.

:: --- Step 5: Verify backend exe ---
if not exist "src-tauri\binaries\cardio-backend\cardio-backend.exe" (
    echo [ERROR] Backend exe not found after build.
    pause & exit /b 1
)
echo [OK] Backend exe verified.

:: --- Step 6: Prepare template database ---
echo [INFO] Rebuilding clean template database...
echo [INFO] This includes medications, templates, and reference data
echo [INFO] It must exclude all users and patient data
python create_template_db.py
if errorlevel 1 (
    echo [ERROR] Failed to create template database
    pause & exit /b 1
)

python -c "import sqlite3, sys; con=sqlite3.connect(r'data\cardiologie_template.sqlite3'); users=con.execute('SELECT COUNT(*) FROM users').fetchone()[0]; patients=con.execute('SELECT COUNT(*) FROM patients').fetchone()[0]; con.close(); print(f'[INFO] Template verification: users={users}, patients={patients}'); sys.exit(0 if users == 0 and patients == 0 else 1)"
if errorlevel 1 (
    echo [ERROR] Template database is not clean. Refusing to build installer.
    pause & exit /b 1
)

:: Copy template to main database location for building
echo [INFO] Using enhanced template database for build...
copy /Y "data\cardiologie_template.sqlite3" "data\cardiologie.sqlite3"
if errorlevel 1 (
    echo [ERROR] Failed to copy template database
    pause & exit /b 1
)

for %%A in (data\cardiologie.sqlite3) do set DB_SIZE=%%~zA
echo [OK] Enhanced template database ready ^(!DB_SIZE! bytes^).
echo [INFO] Includes: medications, templates, reference data
echo [INFO] Excludes: users, patients, patient data

:: --- Step 7: Install Node deps ---
echo [INFO] Installing Node.js dependencies...
call npm install --silent
if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause & exit /b 1
)
echo [OK] Node dependencies installed.

:: --- Step 8: Build Tauri installer ---
echo [INFO] Building Tauri desktop installer (this may take 5-10 minutes)...
call npm run desktop:build
if errorlevel 1 (
    echo [ERROR] Tauri build failed.
    pause & exit /b 1
)

echo.
echo ============================================================
echo   BUILD COMPLETE
echo ============================================================
echo.
echo   Installer location:
echo   src-tauri\target\release\bundle\nsis\
echo.
echo   The installer includes:
echo   - MediSmart frontend (React)
echo   - Backend server (auto-starts on launch)
echo   - Enhanced template database:
echo     * Medications database (200+ medications)
echo     * Medicines DB (475+ medicines)
echo     * Prescription templates (6 templates)
echo     * Document templates (8 templates)
echo     * Visit types (16 types)
echo     * Bilan catalog (121 items)
echo   - No patient data or users (clean slate)
echo   - Existing desktop databases are reset during install
echo   - New and old machines will see registration screen
echo.
pause
