@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
node server\tryon-local.mjs
if errorlevel 1 pause
