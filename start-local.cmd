@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo 请先安装 Node.js 24 或以上版本，再双击此文件。
  pause
  exit /b 1
)
echo Tripmate 本机预览即将启动。
echo 网页版：http://127.0.0.1:4173
echo 小程序界面：http://127.0.0.1:4173/tripmate/mobile/
echo 请保持此窗口打开，结束时按 Ctrl+C。
node server/local.mjs
if errorlevel 1 pause
