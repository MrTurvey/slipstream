#!/bin/bash

# Start Slipstream with Cloudflare Tunnel

set -e

echo "🚀 Starting Slipstream with Cloudflare Tunnel"
echo "============================================="

# Check if AUTH_PASS is set
if [ -z "$AUTH_PASS" ]; then
    echo "❌ ERROR: AUTH_PASS environment variable must be set"
    echo "   Example: export AUTH_PASS=your_secure_password"
    exit 1
fi

# Check if tunnel credentials exist
if [ ! -f "tunnel-credentials/tunnel.json" ]; then
    echo "❌ ERROR: Tunnel credentials not found"
    echo "   Please run: ./setup-cloudflare.sh first"
    exit 1
fi

# Generate session secret if not provided
if [ -z "$SESSION_SECRET" ]; then
    export SESSION_SECRET=$(openssl rand -hex 64)
    echo "🔐 Generated SESSION_SECRET"
fi

# Create necessary directories
mkdir -p uploads logs

# Set permissions
chmod 755 uploads logs

# Get domain from config
DOMAIN=$(grep "hostname:" cloudflare-tunnel.yml | sed 's/.*hostname: "\(.*\)".*/\1/' | head -1)

echo "🔒 Authentication: admin / [PROTECTED]"
echo "🌐 Public Access: https://$DOMAIN"
echo "🏠 Local Access: http://localhost:3000"
echo ""
echo "Starting services..."

# Start with docker-compose
docker-compose -f docker-compose.cloudflare.yml up --build -d

echo ""
echo "✅ Services started successfully!"
echo "📊 View logs: docker-compose -f docker-compose.cloudflare.yml logs -f"
echo "🛑 Stop services: docker-compose -f docker-compose.cloudflare.yml down"

# Show logs
docker-compose -f docker-compose.cloudflare.yml logs -f