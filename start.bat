@echo off
REM ChatBI - Superset Agent Mode Demo

echo ================================================
echo   ChatBI - Superset Agent Mode Demo
echo ================================================
echo.

REM Get current directory (handle Chinese paths)
set "PROJECT_DIR=%~dp0"
set "PROJECT_DIR=%PROJECT_DIR:~0,-1%"

REM Check Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed.
    echo Please install Node.js from https://nodejs.org/
    pause
    exit /b 1
)

echo Node.js version:
node --version
echo.

REM Navigate to project directory
cd /d "%PROJECT_DIR%"

REM Check if node_modules exists
if exist "node_modules" (
    echo Dependencies already installed.
) else (
    echo Installing dependencies...
    call npm install
)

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