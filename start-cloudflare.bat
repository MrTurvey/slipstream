@echo off
REM Start Slipstream with Cloudflare Tunnel (Windows)

echo 🚀 Starting Slipstream with Cloudflare Tunnel
echo =============================================

REM Check if AUTH_PASS is set
if "%AUTH_PASS%"=="" (
    echo ❌ ERROR: AUTH_PASS environment variable must be set
    echo    Example: set AUTH_PASS=your_secure_password
    pause
    exit /b 1
)

REM Check if tunnel credentials exist
if not exist "tunnel-credentials\tunnel.json" (
    echo ❌ ERROR: Tunnel credentials not found
    echo    Please run: setup-cloudflare.bat first
    pause
    exit /b 1
)

REM Generate session secret if not provided
if "%SESSION_SECRET%"=="" (
    echo 🔐 Generating SESSION_SECRET...
    for /f %%i in ('powershell -command "[System.Web.Security.Membership]::GeneratePassword(64, 0)"') do set SESSION_SECRET=%%i
)

REM Create necessary directories
if not exist uploads mkdir uploads
if not exist logs mkdir logs

REM Get domain from config (simplified)
for /f "tokens=2 delims=:" %%a in ('findstr "hostname:" cloudflare-tunnel.yml') do (
    set DOMAIN=%%a
    set DOMAIN=!DOMAIN: "=!
    set DOMAIN=!DOMAIN:"=!
    goto :domain_found
)
:domain_found

echo 🔒 Authentication: admin / [PROTECTED]
echo 🌐 Public Access: https://%DOMAIN%
echo 🏠 Local Access: http://localhost:3000
echo.
echo Starting services...

REM Start with docker-compose
docker-compose -f docker-compose.cloudflare.yml up --build -d

echo.
echo ✅ Services started successfully!
echo 📊 View logs: docker-compose -f docker-compose.cloudflare.yml logs -f
echo 🛑 Stop services: docker-compose -f docker-compose.cloudflare.yml down

REM Show logs
docker-compose -f docker-compose.cloudflare.yml logs -f