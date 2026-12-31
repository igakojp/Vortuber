@echo off
title VorTuber
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is needed: https://nodejs.org & pause & exit /b 1)
start "" http://localhost:7420/
node server.js
pause
