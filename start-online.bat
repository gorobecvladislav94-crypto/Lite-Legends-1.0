@echo off
chcp 65001 >nul
rem Запуск для игры с друзьями из других стран: сервер слушает все сетевые адреса.
rem Дальше выбери способ из файла ONLINE.md (туннель cloudflared/ngrok проще всего).
set HOST=0.0.0.0
set TRUST_PROXY=1
set ALLOW_DEBUG=0
node server.js
pause
