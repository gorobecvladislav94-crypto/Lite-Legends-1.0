@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден. Установи его с https://nodejs.org ^(версия LTS^),
  echo затем перезагрузи компьютер и запусти этот файл снова.
  echo.
  pause
  exit /b 1
)

rem Открываем браузер через 2 секунды, когда сервер уже успеет запуститься
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
node server.js

echo.
echo Сервер остановлен.
pause
