@echo off
REM Docker deployment script for Slipstream (Windows)

REM Check if AUTH_PASS is set
if "%AUTH_PASS%"=="" (
    echo ERROR: AUTH_PASS environment variable must be set
    echo Example: set AUTH_PASS=your_secure_password
    pause
    exit /b 1
)

REM Generate session secret if not provided
if "%SESSION_SECRET%"=="" (
    echo Generating SESSION_SECRET...
    for /f %%i in ('powershell -command "[System.Web.Security.Membership]::GeneratePassword(64, 0)"') do set SESSION_SECRET=%%i
)

REM Create necessary directories
if not exist uploads mkdir uploads
if not exist logs mkdir logs

echo Starting Slipstream with Docker...
echo Authentication: admin / [PROTECTED]
echo Access: http://localhost:3000

REM Start with docker-compose
docker-compose up -d

REM Show logs
docker-compose logs -f