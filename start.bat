@echo off
REM Slipstream Startup Script (Windows)

echo Starting Slipstream Secure File Transfer
echo ===========================================

REM Check if .env file exists
if not exist ".env" (
    echo ERROR: .env file not found. Creating from template...
    copy .env.example .env >nul 2>&1
    echo Please edit .env file with your settings and run again.
    pause
    exit /b 1
)

echo Validating environment...

REM Load environment variables from .env file
for /f "usebackq delims=" %%a in (".env") do (
    set "%%a" 2>nul
)

REM Check required variables (skip AUTH_PASS validation if authentication is disabled)
if not "%DISABLE_AUTH%"=="true" (
    if "%AUTH_PASS%"=="" (
        echo ERROR: AUTH_PASS must be set to a secure password in .env
        echo        Please edit .env and set AUTH_PASS=your_secure_password
        pause
        exit /b 1
    )

    if "%AUTH_PASS%"=="changeme123" (
        echo ERROR: AUTH_PASS must be changed from default value
        echo        Please edit .env and set AUTH_PASS=your_secure_password
        pause
        exit /b 1
    )
)

if "%SESSION_SECRET%"=="" (
    echo ERROR: SESSION_SECRET must be set in .env
    echo        Please edit .env and set SESSION_SECRET=your_random_secret
    pause
    exit /b 1
)

if "%SESSION_SECRET%"=="generate_a_random_secret_here" (
    echo Please set a random SESSION_SECRET in .env file
    echo You can generate one at: https://www.random.org/strings/
    pause
    exit /b 1
)

REM Check if Node.js is installed
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo ERROR: Node.js not found. Please install Node.js 16+ and try again.
    pause
    exit /b 1
)

REM Check if npm dependencies are installed
if not exist "node_modules" (
    echo Installing dependencies...
    npm install
)

REM Create upload directories
if not exist "uploads" mkdir uploads
if not exist "uploads\pasted" mkdir uploads\pasted
if not exist "uploads\bin" mkdir uploads\bin

REM Check if port is already in use
netstat -an | find ":%PORT% " >nul
if %errorlevel% equ 0 (
    echo ERROR: Port %PORT% is already in use
    echo        Please stop the existing service or change PORT in .env
    echo        To kill process using port %PORT%: netstat -ano ^| findstr :%PORT% 
    pause
    exit /b 1
)

echo.
echo Environment validation passed
if "%DISABLE_AUTH%"=="true" (
    echo WARNING: Authentication is DISABLED - server will be accessible without credentials
)
echo Upload directory: %CD%\uploads

REM Cloudflare tunnel will be handled by the Node.js server

echo.
echo Starting Slipstream server...
echo Access at: http://localhost:%PORT%
echo Press Ctrl+C to stop
echo.

REM Start the application
node server.js