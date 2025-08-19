@echo off
REM Cloudflare Tunnel Setup Script for Slipstream (Windows)

echo 🔒 Slipstream Cloudflare Tunnel Setup
echo =====================================

REM Check if cloudflared is installed
where cloudflared >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ cloudflared is not installed.
    echo Please download and install from: https://github.com/cloudflare/cloudflared/releases
    echo After installation, add it to your PATH and run this script again.
    pause
    exit /b 1
)

REM Create tunnel credentials directory
if not exist tunnel-credentials mkdir tunnel-credentials

echo.
echo 📋 Setup Steps:
echo 1. Login to Cloudflare (opens browser^)
echo 2. Create a new tunnel
echo 3. Configure DNS record
echo.

pause

REM Login to Cloudflare
echo 🔐 Logging in to Cloudflare...
cloudflared tunnel login

REM Prompt for tunnel name and domain
echo.
set /p TUNNEL_NAME="Enter your tunnel name (default: slipstream-secure): "
if "%TUNNEL_NAME%"=="" set TUNNEL_NAME=slipstream-secure

set /p DOMAIN="Enter your domain (e.g., transfer.yourdomain.com): "
if "%DOMAIN%"=="" (
    echo ❌ Domain is required
    pause
    exit /b 1
)

REM Create tunnel
echo 🚇 Creating tunnel: %TUNNEL_NAME%
cloudflared tunnel create %TUNNEL_NAME%

REM Get tunnel ID (simplified for Windows)
echo ℹ️  Please check your tunnel list and note the tunnel ID:
cloudflared tunnel list
echo.
set /p TUNNEL_ID="Enter the tunnel ID for %TUNNEL_NAME%: "

REM Copy credentials to tunnel-credentials directory
copy "%USERPROFILE%\.cloudflared\%TUNNEL_ID%.json" ".\tunnel-credentials\tunnel.json"
echo ✅ Tunnel credentials copied

REM Update tunnel config (using PowerShell for file replacement)
powershell -Command "(Get-Content cloudflare-tunnel.yml) -replace 'tunnel: slipstream-secure-transfer', 'tunnel: %TUNNEL_ID%' | Set-Content cloudflare-tunnel.yml"
powershell -Command "(Get-Content cloudflare-tunnel.yml) -replace '\*.your-domain.com', '%DOMAIN%' | Set-Content cloudflare-tunnel.yml"

REM Create DNS record
echo 🌐 Creating DNS record for %DOMAIN%
cloudflared tunnel route dns %TUNNEL_NAME% %DOMAIN%

echo.
echo ✅ Cloudflare Tunnel Setup Complete!
echo ==================================
echo 🌐 Domain: https://%DOMAIN%
echo 🚇 Tunnel: %TUNNEL_NAME%
echo 🆔 Tunnel ID: %TUNNEL_ID%
echo.
echo Next steps:
echo 1. Set your AUTH_PASS: set AUTH_PASS=your_secure_password
echo 2. Start with Cloudflare: start-cloudflare.bat
echo.
echo Your application will be accessible at: https://%DOMAIN%
pause