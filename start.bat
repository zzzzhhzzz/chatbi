@echo off
REM ChatBI - Superset Agent Mode Demo
REM Windows batch script

echo ================================================
echo   ChatBI - Superset Agent Mode Demo
echo ================================================
echo.

REM Check Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo Error: Node.js is not installed.
    echo Please install Node.js from https://nodejs.org/
    pause
    exit /b 1
)

echo Node.js version:
node --version
echo.

REM Install dependencies
echo Installing dependencies...
call npm install

echo.
echo ================================================
echo   Installation complete!
echo ================================================
echo.
echo Starting ChatBI server...
echo.

REM Start the server
npm start

pause