@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ========================================
echo   Kanz: agent + kids app + 3D stories
echo ========================================
echo.

set "AGENT_PORT=8000"
set "KIDS_URL=http://localhost:5180"
set "GAME_URL=http://localhost:5173"
set "HEALTH_URL=http://localhost:%AGENT_PORT%/health"

REM Pick a working Python: "python" can be the Microsoft Store shortcut, then use "py".
set "PY=python"
python --version >nul 2>&1
if errorlevel 1 set "PY=py"

REM Install kids app deps once if missing (fixes @vitejs/plugin-react error)
if not exist "%~dp0app\node_modules\@vitejs\plugin-react" (
  echo Installing kids app packages in app\ ...
  pushd "%~dp0app"
  call npm install
  if errorlevel 1 (
    echo ERROR: npm install failed in app\
    popd
    exit /b 1
  )
  popd
)

REM Install root game deps once if missing
if not exist "%~dp0node_modules\vite" (
  echo Installing root game packages ...
  call npm install
  if errorlevel 1 (
    echo ERROR: npm install failed in repo root
    exit /b 1
  )
)

REM Ensure agent Python packages exist (fastapi etc.)
%PY% -c "import fastapi,uvicorn" >nul 2>&1
if errorlevel 1 (
  echo Installing agent Python packages ...
  pushd "%~dp0agent"
  %PY% -m pip install -r requirements.txt
  if errorlevel 1 (
    echo ERROR: pip install failed in agent\
    popd
    exit /b 1
  )
  popd
)

REM Start agent if /health is not already answering
curl -s -m 2 "%HEALTH_URL%" >nul 2>&1
if errorlevel 1 (
  echo Starting agent on port %AGENT_PORT% ...
  start "Kanz Agent" cmd /k "cd /d "%~dp0agent" && set PORT=%AGENT_PORT% && %PY% api.py"
) else (
  echo Agent already answering on port %AGENT_PORT%.
)

REM Start the 3D game (library stories embed this on 5180)
curl -s -m 2 "%GAME_URL%" >nul 2>&1
if errorlevel 1 (
  echo Starting 3D game on port 5173 ...
  start "Kanz Game" cmd /k "cd /d "%~dp0" && npm run dev"
) else (
  echo 3D game already running at %GAME_URL%.
)

REM Start the kids app (one app / one link)
curl -s -m 2 "%KIDS_URL%" >nul 2>&1
if errorlevel 1 (
  echo Starting kids app on port 5180 ...
  start "Kanz Kids" cmd /k "cd /d "%~dp0app" && npm run dev"
) else (
  echo Kids app already running at %KIDS_URL%.
)

echo.
echo Waiting for kids app ...
set /a tries=0
:wait_kids
set /a tries+=1
curl -s -m 2 "%KIDS_URL%" >nul 2>&1
if not errorlevel 1 goto kids_ok
if %tries% GEQ 90 (
  echo.
  echo WARNING: Kids app did not start in time. Check the "Kanz Kids" window.
  goto open_browser
)
timeout /t 1 /nobreak >nul
goto wait_kids

:kids_ok
echo Kids app is ready.

:open_browser
start "" "%KIDS_URL%"

echo.
echo Open this one link:  %KIDS_URL%
echo Agent API:           %HEALTH_URL%
echo 3D stories:          %GAME_URL%  (embedded inside Stories)
echo.
echo Tip: close the "Kanz Agent", "Kanz Game", and "Kanz Kids" windows to stop.
endlocal
