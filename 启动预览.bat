@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8811

where py >nul 2>nul
if %errorlevel%==0 goto usepy
where python >nul 2>nul
if %errorlevel%==0 goto usepython
where npx >nul 2>nul
if %errorlevel%==0 goto usenpx

echo.
echo   没有检测到 Python 或 Node.js，无法启动本地预览。
echo.
echo   两种解决办法：
echo   1. 安装 Python（python.org），再双击本文件；
echo   2. 直接把整个 cpu-lab 文件夹拖到 https://app.netlify.com/drop 部署。
echo.
pause
exit /b 1

:usepy
start "SILICON ATLAS 本地预览" cmd /k "py -3 -m http.server %PORT%"
goto open

:usepython
start "SILICON ATLAS 本地预览" cmd /k "python -m http.server %PORT%"
goto open

:usenpx
start "SILICON ATLAS 本地预览" cmd /k "npx --yes http-server -p %PORT% -c-1"
goto open

:open
timeout /t 2 >nul
start "" http://127.0.0.1:%PORT%/
exit /b 0
