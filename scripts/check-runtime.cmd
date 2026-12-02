@echo off
setlocal
set "failed="
call :check "Current terminal PATH"

set "saved_path="
for /f "delims=" %%P in ('powershell.exe -NoProfile -Command "[Environment]::ExpandEnvironmentVariables([Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User'))"') do set "saved_path=%%P"
set "PATH=%saved_path%"
call :check "Saved Windows PATH"

if defined failed (
    echo Install Node.js on the Windows PATH, then open a new terminal.
    echo This check did not change your Windows PATH or Antigravity settings.
    exit /b 1
)
echo Fully quit Antigravity and reopen it normally to confirm the plugin loads.
echo If it is still missing, the desktop launcher may have an older or different environment.
exit /b 0

:check
set "node_exe="
for /f "delims=" %%N in ('"%SystemRoot%\System32\where.exe" $PATH:node.exe 2^>nul') do if not defined node_exe set "node_exe=%%N"
if not defined node_exe (
    echo %~1: node.exe was not found.
    set "failed=1"
    exit /b
)
echo %~1: "%node_exe%"
"%node_exe%" --no-warnings -e "const [major,minor]=process.versions.node.split('.').map(Number); if(major<22||(major===22&&minor<13))process.exit(1); require('node:sqlite').DatabaseSync; console.log(process.version)"
if errorlevel 1 (
    echo Node.js 22.13+ with node:sqlite is required.
    set "failed=1"
)
exit /b
