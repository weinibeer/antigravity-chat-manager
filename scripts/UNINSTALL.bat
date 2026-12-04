@echo off
setlocal
chcp 65001 >nul
set "ACM_INSTALLER_DIR=%~dp0"
set "ACM_INSTALL_PS1=%~dp0install.ps1"
powershell.exe -NoProfile -Command "& ([ScriptBlock]::Create([IO.File]::ReadAllText($env:ACM_INSTALL_PS1,[Text.Encoding]::UTF8))) -Uninstall %*"
