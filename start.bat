@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ========================================
echo   Kanz ul Akhlaq: start agent, game, kids
echo ========================================
echo.

REM Do not kill an agent already on 8000 (tests use 8001).
set "AGENT_PORT=8000"
set "GAME_URL=http://localhost:5173"
set "KIDS_URL=http://localhost:5180"
set "HEALTH_URL=http://localhost:%AGENT_PORT%/health"

REM Pick a working Python: "python" can be the Microsoft Store shortcut, then use "py".
set "PY=python"
python --version >nul 2>&1
if errorlevel 1 set "PY=py"

REM Start agent if /health is not already answering
curl -s -m 2 "%HEALTH_URL%" >nul 2>&1
if errorlevel 1 (
  echo Starting agent on port %AGENT_PORT% ...
  start "Kanz Agent" cmd /k "cd /d "%~dp0agent" && set PORT=%AGENT_PORT% && %PY% api.py"
) else (
  echo Agent already answering on port %AGENT_PORT%.
)

REM First run on this computer: install packages
if not exist "%~dp0node_modules" (
  echo Installing game packages, first time only ...
  call npm install
)
if not exist "%~dp0app\node_modules" (
  echo Installing kids app packages, first time only ...
  pushd "%~dp0app" && call npm install && popd
)

REM Start the 3D story player (old game) if needed. It runs in the background;
REM the kids app opens it when a child picks a story.
curl -s -m 2 "%GAME_URL%" >nul 2>&1
if errorlevel 1 (
  echo Starting game ^(Vite^) ...
  start "Kanz Game" cmd /k "cd /d "%~dp0" && npm run dev"
) else (
  echo Game already running at %GAME_URL%.
)

REM Start the kids app if needed
curl -s -m 2 "%KIDS_URL%" >nul 2>&1
if errorlevel 1 (
  echo Starting kids app ^(Vite 5180^) ...
  start "Kanz Kids" cmd /k "cd /d "%~dp0app" && npm run dev"
) else (
  echo Kids app already running at %KIDS_URL%.
)

echo.
echo Waiting for agent /health ...
set /a tries=0
:wait_health
set /a tries+=1
curl -s -m 2 "%HEALTH_URL%" 2>nul | findstr /i "ok" >nul
if not errorlevel 1 goto health_ok
if %tries% GEQ 60 (
  echo.
  echo WARNING: Agent did not answer /health in time.
  echo Open agent window and check python api.py / GROQ_API_KEY.
  goto open_browser
)
timeout /t 1 /nobreak >nul
goto wait_health

:health_ok
echo Agent is ready.

:open_browser
REM Brief wait for Vite
timeout /t 2 /nobreak >nul
REM Open only the kids app. It opens the story player itself when needed,
REM so only one 3D page runs at a time.
start "" "%KIDS_URL%"

echo.
echo Kanz AI (open this):  %KIDS_URL%
echo Agent:                %HEALTH_URL%
echo Story player:         %GAME_URL%
echo Review: %GAME_URL%/review.html
echo.
echo Tip: tests must use port 8001. Never stop the agent on %AGENT_PORT%.
echo Close the Agent / Game / Kids windows to stop.
endlocal
