@echo off
setlocal
cd /d "%~dp0"

echo Starting Kanz ul Akhlaq...
echo.

start "Kanz Agent" cmd /k "cd /d "%~dp0agent" && python api.py"
start "Kanz Game" cmd /k "cd /d "%~dp0" && npm run dev"

REM Give Vite a moment to bind, then open the browser
timeout /t 4 /nobreak >nul
start "" "http://localhost:5173"

echo Agent:  http://localhost:8000
echo Game:   http://localhost:5173
echo.
echo Close the two terminal windows to stop.
endlocal
