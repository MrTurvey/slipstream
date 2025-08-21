#!/bin/bash

# Slipstream Startup Script (Linux/macOS)

echo "Starting Slipstream Secure File Transfer"
echo "==========================================="

# Check if .env file exists
if [ ! -f ".env" ]; then
    echo "ERROR: .env file not found. Creating from template..."
    cp .env.example .env 2>/dev/null || echo "No .env.example found"
    echo "Please edit .env file with your settings and run again."
    exit 1
fi

# Load environment variables
set -a
source .env
set +a

# Environment validation
echo "Validating environment..."

# Check required variables (skip AUTH_PASS validation if authentication is disabled)
if [ "$DISABLE_AUTH" != "true" ]; then
    if [ -z "$AUTH_PASS" ] || [ "$AUTH_PASS" = "changeme123" ]; then
        echo "ERROR: AUTH_PASS must be set to a secure password in .env"
        echo "       Please edit .env and set AUTH_PASS=your_secure_password"
        exit 1
    fi
fi

if [ -z "$SESSION_SECRET" ]; then
    echo "ERROR: SESSION_SECRET must be set in .env"
    echo "       Please edit .env and set SESSION_SECRET=your_random_secret"
    exit 1
fi

if [ "$SESSION_SECRET" = "generate_a_random_secret_here" ]; then
    echo "Please set a random SESSION_SECRET in .env file"
    echo "You can generate one at: https://www.random.org/strings/"
    exit 1
fi

# Check if Node.js is installed
if ! command -v node >/dev/null 2>&1; then
    echo "ERROR: Node.js not found. Please install Node.js 16+ and try again."
    exit 1
fi

# Check if npm dependencies are installed
if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
fi

# Create upload directories
mkdir -p uploads/pasted uploads/bin

# Check if port is already in use
if lsof -Pi :$PORT -sTCP:LISTEN -t >/dev/null 2>&1; then
    echo "ERROR: Port $PORT is already in use"
    echo "       Please stop the existing service or change PORT in .env"
    echo "       To see what's using the port: lsof -i :$PORT"
    exit 1
fi

echo ""
echo "Environment validation passed"
if [ "$DISABLE_AUTH" = "true" ]; then
    echo "WARNING: Authentication is DISABLED - server will be accessible without credentials"
fi
echo "Upload directory: $(pwd)/uploads"

# Cloudflare tunnel will be handled by the Node.js server

echo ""
echo "Starting Slipstream server..."
echo "Access at: http://localhost:$PORT"
echo "Press Ctrl+C to stop"
echo ""

# Start the application
exec node server.js