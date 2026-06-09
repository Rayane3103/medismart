; MediSmart installer hooks
; Kills running processes before file extraction to prevent "Error opening file for writing"
; Resets runtime database files so every installer launch starts from the clean
; bundled template database and shows the registration screen.

!macro DELETE_MEDISMART_RUNTIME_DB DATA_DIR
  Delete "${DATA_DIR}\cardiologie.sqlite3"
  Delete "${DATA_DIR}\cardiologie.sqlite3-wal"
  Delete "${DATA_DIR}\cardiologie.sqlite3-shm"
  RMDir /r "${DATA_DIR}\uploads"
!macroend

!macro NSIS_HOOK_PREINSTALL
  ; Kill cloudflared to allow overwriting cloudflared.exe
  nsExec::ExecToLog 'taskkill /f /im cloudflared.exe'
  ; Kill main app if still running
  nsExec::ExecToLog 'taskkill /f /im cardio_cabinet_pro.exe'
  ; Kill local backend so the installed app cannot reuse a stale database on port 8000
  nsExec::ExecToLog 'taskkill /f /im cardio-backend.exe'
  nsExec::ExecToLog 'taskkill /f /im cardio-backend-x86_64-pc-windows-msvc.exe'
  Sleep 2000

  ; Remove previous desktop databases. On next launch the Tauri bootstrap copies
  ; data/cardiologie_template.sqlite3 into the writable data directory.
  !insertmacro DELETE_MEDISMART_RUNTIME_DB "$LOCALAPPDATA\MediSmart\data"
  !insertmacro DELETE_MEDISMART_RUNTIME_DB "$APPDATA\MediSmart\data"
  !insertmacro DELETE_MEDISMART_RUNTIME_DB "$LOCALAPPDATA\dz.cardiocabinet.pro\data"
  !insertmacro DELETE_MEDISMART_RUNTIME_DB "$APPDATA\dz.cardiocabinet.pro\data"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Kill processes before uninstall too
  nsExec::ExecToLog 'taskkill /f /im cloudflared.exe'
  nsExec::ExecToLog 'taskkill /f /im cardio_cabinet_pro.exe'
  nsExec::ExecToLog 'taskkill /f /im cardio-backend.exe'
  nsExec::ExecToLog 'taskkill /f /im cardio-backend-x86_64-pc-windows-msvc.exe'
  Sleep 1000
!macroend
