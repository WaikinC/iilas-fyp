@echo off
setlocal
title IILAS Demo - MSI
cd /d "%~dp0"
set "PATH=C:\Program Files\nodejs;C:\Program Files\Git\cmd;C:\Program Files\Java\jdk-21\bin;%PATH%"
set "IILAS_NODE=C:\Program Files\nodejs\node.exe"
set "IILAS_LAUNCHER=%~dp0demo-launcher\start-demo.mjs"
if not exist "%IILAS_NODE%" (
 echo Node.js is missing. Open the IILAS project setup guide.
 pause
 exit /b 1
)
if /i "%~1"=="--services" goto services
"%IILAS_NODE%" "%IILAS_LAUNCHER%" %*
set "IILAS_LAUNCH_EXIT=%ERRORLEVEL%"
if "%~1"=="" if not "%IILAS_LAUNCH_EXIT%"=="0" goto services
echo.
pause
exit /b %IILAS_LAUNCH_EXIT%

:services
echo.
echo IILAS Service Recovery
echo Choose the service to start or retry. Healthy services keep running.
echo.
echo   1  Blockchain
echo   2  Inventory AI
echo   3  Delivery AI
echo   4  Application backend
echo   5  Website connection
echo   6  Parcel photo AI
echo   7  Local Firebase services
echo   8  Local parcel app
echo   9  Check all services
echo   Q  Close this window
choice /c 123456789Q /n /m "Select an option: "
set "IILAS_OPTION=%ERRORLEVEL%"
if %IILAS_OPTION% GEQ 10 exit /b 0
if %IILAS_OPTION% LEQ 0 exit /b 1
if %IILAS_OPTION% EQU 9 (
 "%IILAS_NODE%" "%IILAS_LAUNCHER%" --check-all
 goto services
)
set "IILAS_TARGET="
if %IILAS_OPTION% EQU 1 set "IILAS_TARGET=chain"
if %IILAS_OPTION% EQU 2 set "IILAS_TARGET=stock"
if %IILAS_OPTION% EQU 3 set "IILAS_TARGET=delivery"
if %IILAS_OPTION% EQU 4 set "IILAS_TARGET=api"
if %IILAS_OPTION% EQU 5 set "IILAS_TARGET=tunnel"
if %IILAS_OPTION% EQU 6 set "IILAS_TARGET=research"
if %IILAS_OPTION% EQU 7 set "IILAS_TARGET=emulators"
if %IILAS_OPTION% EQU 8 set "IILAS_TARGET=app"
"%IILAS_NODE%" "%IILAS_LAUNCHER%" --retry-service %IILAS_TARGET%
goto services
