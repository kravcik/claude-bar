@echo off
rem Spusti Claude Code v tomto adresari pod samostatnym uctem
rem (vlastni konfigurace v %USERPROFILE%\.claude-consult-tester).
setlocal
set "CLAUDE_CONFIG_DIR=%USERPROFILE%\.claude-consult-tester"
cd /d "%~dp0"
claude.exe %*
