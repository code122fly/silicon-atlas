@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"
title SILICON ATLAS 本地预览

where curl >nul 2>nul
if !errorlevel!==0 (set "HAS_CURL=1") else (set "HAS_CURL=0")

rem ---------- 1. 已有预览在运行，直接打开 ----------
call :httpcode 8811
if "!CODE!"=="200" (
  echo.
  echo   预览已在运行：http://127.0.0.1:8811/
  start "" "http://127.0.0.1:8811/"
  exit /b 0
)

rem ---------- 2. 选一个空闲端口 ----------
set "PORT="
for /l %%p in (8811,1,8899) do (
  call :isbusy %%p
  if "!BUSY!"=="0" (
    set "PORT=%%p"
    goto :found
  )
)

echo.
echo   8811 到 8899 之间的端口都被占用，请先关闭其他本地服务再试。
echo.
pause
exit /b 1

:found
set "URL=http://127.0.0.1:!PORT!/"

rem ---------- 3. 选择可用的运行时 ----------
set "RUN="
where py >nul 2>nul
if !errorlevel!==0 set "RUN=py -3 -m http.server !PORT!"
if not defined RUN (
  where python >nul 2>nul
  if !errorlevel!==0 set "RUN=python -m http.server !PORT!"
)
if not defined RUN (
  where npx >nul 2>nul
  if !errorlevel!==0 set "RUN=npx --yes http-server -p !PORT! -c-1"
)

if not defined RUN (
  echo.
  echo   没有检测到 Python 或 Node.js，无法启动本地预览。
  echo.
  echo   解决办法：
  echo   1. 安装 Python：https://www.python.org/downloads/
  echo   2. 或安装 Node.js：https://nodejs.org/
  echo   3. 或把整个 cpu-lab 文件夹拖到 https://app.netlify.com/drop
  echo.
  pause
  exit /b 1
)

echo.
echo   端口：!PORT!
echo   命令：!RUN!
start "SILICON ATLAS 本地预览" cmd /k "!RUN!"

rem ---------- 4. 等服务就绪再开浏览器 ----------
set /a TRY=0
:wait
call :httpcode !PORT!
if "!CODE!"=="200" goto :ready
set /a TRY+=1
if !TRY! GEQ 20 goto :slow
ping -n 2 127.0.0.1 >nul
goto :wait

:slow
echo.
echo   服务启动较慢，请手动打开：!URL!
start "" "!URL!"
exit /b 0

:ready
echo.
echo   预览已就绪：!URL!
echo   关闭弹出的服务窗口即可停止预览。
echo.
start "" "!URL!"
exit /b 0

rem ---------- 子程序：探测某端口是否返回 200 ----------
:httpcode
set "CODE=000"
if "!HAS_CURL!"=="1" (
  curl -s -f -o nul --max-time 1 http://127.0.0.1:%1/ >nul 2>nul
  if !errorlevel!==0 set "CODE=200"
) else (
  for /f %%c in ('powershell -NoProfile -Command "try{(Invoke-WebRequest http://127.0.0.1:%1/ -UseBasicParsing -TimeoutSec 1).StatusCode}catch{0}"') do set "CODE=%%c"
)
exit /b

rem ---------- 子程序：探测某端口是否被占用 ----------
:isbusy
set "BUSY=0"
for /f %%l in ('netstat -ano ^| findstr /c:":%1 " ^| findstr /c:"LISTENING"') do set "BUSY=1"
exit /b
