@echo off
rem Mo muse2api va noi voi web. Dat file nay trong thu muc muse2api.
cd /d "%~dp0"
netstat -ano | findstr /c:"127.0.0.1:18610" | findstr LISTENING >nul || start "muse2api" /min .venv\Scripts\python.exe -m muse2api
title Muse noi voi web - giu cua so nay mo
.venv\Scripts\python.exe muse_worker.py %*
pause
