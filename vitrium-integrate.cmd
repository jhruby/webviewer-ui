@echo off
setlocal
set "source=%~dp0build"
set "target=%~dp0..\public\ui"
if not exist "%source%\webviewer-ui.min.js" exit /b 1
robocopy "%source%" "%target%" /E /XD core /XF index.html /NJH /NJS /NFL /NDL /NP
if errorlevel 8 exit /b %errorlevel%
exit /b 0
