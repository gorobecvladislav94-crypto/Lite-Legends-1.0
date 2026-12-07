@echo off
cd /d "%~dp0"
rem Server + Cloudflare tunnel. Put cloudflared.exe in this folder.
rem Friends link: look for https://xxxx.trycloudflare.com in the tunnel window.
set HOST=127.0.0.1
set TRUST_PROXY=1
set ALLOW_DEBUG=0
if not exist cloudflared.exe (
  echo cloudflared.exe not found next to this file.
  pause
  exit /b 1
)
start "Lite Legends server" cmd /k node server.js
timeout /t 3 /nobreak >nul
cloudflared.exe tunnel --no-autoupdate --url http://127.0.0.1:3000
pause
