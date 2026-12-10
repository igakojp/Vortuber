@echo off
rem VorTuber launcher for Windows. Double-click to start.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 run.py %* & goto :end)
where python >nul 2>nul && (python run.py %* & goto :end)
echo Python 3 was not found. Install it from https://www.python.org/downloads/
echo (tick "Add python.exe to PATH" during setup), then double-click start.bat again.
:end
pause
