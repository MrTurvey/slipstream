#!/bin/bash

# Slipstream Startup Script (Linux/macOS)

echo "🔒 Starting Slipstream Secure File Transfer"
echo "==========================================="

# Check if .env file exists
if [ ! -f ".env" ]; then
    echo "❌ .env file not found. Creating from template..."
    cp .env.example .env 2>/dev/null || echo "No .env.example found"
    echo "Please edit .env file with your settings and run again."
    exit 1
fi

# Load environment variables
set -a
source .env
set +a

# Environment validation
echo "🔧 Validating environment..."

# Check required variables
if [ -z "$AUTH_PASS" ] || [ "$AUTH_PASS" = "changeme123" ]; then
    echo "❌ ERROR: AUTH_PASS must be set to a secure password in .env"
    echo "   Please edit .env and set AUTH_PASS=your_secure_password"
    exit 1
fi

if [ -z "$SESSION_SECRET" ] || [ "$SESSION_SECRET" = "generate_a_random_secret_here" ]; then
    echo "🔐 Generating random SESSION_SECRET..."
    if command -v openssl >/dev/null 2>&1; then
        SESSION_SECRET=$(openssl rand -hex 32)
        export SESSION_SECRET
        # Update .env file
        sed -i "s/SESSION_SECRET=.*/SESSION_SECRET=$SESSION_SECRET/" .env
    else
        echo "❌ ERROR: Please set SESSION_SECRET in .env to a random string"
        exit 1
    fi
fi

# Check if Node.js is installed
if ! command -v node >/dev/null 2>&1; then
    echo "❌ Node.js not found. Please install Node.js 16+ and try again."
    exit 1
fi

# Check if npm dependencies are installed
if [ ! -d "node_modules" ]; then
    echo "📦 Installing dependencies..."
    npm install
fi

# Create upload directories
mkdir -p uploads/pasted uploads/bin

# Check if port is already in use
if lsof -Pi :$PORT -sTCP:LISTEN -t >/dev/null 2>&1; then
    echo "❌ ERROR: Port $PORT is already in use"
    echo "   Please stop the existing service or change PORT in .env"
    echo "   To see what's using the port: lsof -i :$PORT"
    exit 1
fi

echo ""
echo "✅ Environment validation passed"
echo "🔒 Username: $AUTH_USER"
echo "🔒 Password: [PROTECTED]"
echo "🌐 Port: $PORT"
echo "📁 Upload directory: $(pwd)/uploads"

# Start cloudflared tunnel if token is provided
if [ ! -z "$CLOUDFLARE_TUNNEL_TOKEN" ]; then
    echo "🌐 Starting Cloudflare Tunnel..."
    if command -v cloudflared >/dev/null 2>&1; then
        cloudflared tunnel --url http://localhost:$PORT run --token $CLOUDFLARE_TUNNEL_TOKEN &
        TUNNEL_PID=$!
        echo "✅ Cloudflare Tunnel started (PID: $TUNNEL_PID)"
        
        # Trap to kill tunnel on exit
        trap "echo 'Stopping Cloudflare Tunnel...'; kill $TUNNEL_PID 2>/dev/null" EXIT
    else
        echo "⚠️  cloudflared not found. Install from: https://developers.cloudflare.com/cloudflare-one/connections/connect-apps/install-and-setup/installation/"
        echo "    Continuing without tunnel..."
    fi
fi

echo ""
echo "🚀 Starting Slipstream server..."
echo "   Access at: http://localhost:$PORT"
echo "   Press Ctrl+C to stop"
echo ""

# Start the application
exec node server.js