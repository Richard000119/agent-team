@echo off
setlocal
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
set "TEAM_PYTHON="
if defined AGENT_TEAM_PYTHON if exist "%AGENT_TEAM_PYTHON%" set "TEAM_PYTHON=%AGENT_TEAM_PYTHON%"
if not defined TEAM_PYTHON if exist "%LocalAppData%\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe" set "TEAM_PYTHON=%LocalAppData%\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
if defined TEAM_PYTHON goto run
py -3 -c "import sys; assert sys.version_info >= (3,10)" >nul 2>nul
if not errorlevel 1 goto launcher
python -c "import sys; assert sys.version_info >= (3,10)" >nul 2>nul
if not errorlevel 1 goto system
 echo Python 3.10+ not found. Install Python or set AGENT_TEAM_PYTHON to python.exe.
exit /b 2
:run
"%TEAM_PYTHON%" -X utf8 "%~dp0agent_team.py" %*
exit /b %errorlevel%
:launcher
py -3 -X utf8 "%~dp0agent_team.py" %*
exit /b %errorlevel%
:system
python -X utf8 "%~dp0agent_team.py" %*
exit /b %errorlevel%
