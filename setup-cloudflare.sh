#!/bin/bash

# Cloudflare Tunnel Setup Script for Slipstream

set -e

echo "🔒 Slipstream Cloudflare Tunnel Setup"
echo "====================================="

# Check if cloudflared is installed
if ! command -v cloudflared &> /dev/null; then
    echo "❌ cloudflared is not installed. Installing..."
    
    # Detect OS and install cloudflared
    if [[ "$OSTYPE" == "linux-gnu"* ]]; then
        curl -L --output cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
        sudo dpkg -i cloudflared.deb
        rm cloudflared.deb
    elif [[ "$OSTYPE" == "darwin"* ]]; then
        brew install cloudflared
    else
        echo "Please install cloudflared manually from: https://github.com/cloudflare/cloudflared/releases"
        exit 1
    fi
    echo "✅ cloudflared installed successfully"
fi

# Create tunnel credentials directory
mkdir -p tunnel-credentials

echo ""
echo "📋 Setup Steps:"
echo "1. Login to Cloudflare (opens browser)"
echo "2. Create a new tunnel"
echo "3. Configure DNS record"
echo ""

read -p "Press Enter to continue with Cloudflare login..."

# Login to Cloudflare
echo "🔐 Logging in to Cloudflare..."
cloudflared tunnel login

# Prompt for tunnel name and domain
echo ""
read -p "Enter your tunnel name (default: slipstream-secure): " TUNNEL_NAME
TUNNEL_NAME=${TUNNEL_NAME:-slipstream-secure}

read -p "Enter your domain (e.g., transfer.yourdomain.com): " DOMAIN
if [[ -z "$DOMAIN" ]]; then
    echo "❌ Domain is required"
    exit 1
fi

# Create tunnel
echo "🚇 Creating tunnel: $TUNNEL_NAME"
cloudflared tunnel create $TUNNEL_NAME

# Get tunnel ID
TUNNEL_ID=$(cloudflared tunnel list | grep $TUNNEL_NAME | awk '{print $1}')
echo "✅ Tunnel created with ID: $TUNNEL_ID"

# Copy credentials to tunnel-credentials directory
cp ~/.cloudflared/$TUNNEL_ID.json ./tunnel-credentials/tunnel.json
echo "✅ Tunnel credentials copied"

# Update tunnel config with actual domain and tunnel ID
sed -i.bak "s/tunnel: slipstream-secure-transfer/tunnel: $TUNNEL_ID/" cloudflare-tunnel.yml
sed -i.bak "s/\*.your-domain.com/$DOMAIN/" cloudflare-tunnel.yml
rm cloudflare-tunnel.yml.bak

# Create DNS record
echo "🌐 Creating DNS record for $DOMAIN"
cloudflared tunnel route dns $TUNNEL_NAME $DOMAIN

echo ""
echo "✅ Cloudflare Tunnel Setup Complete!"
echo "=================================="
echo "🌐 Domain: https://$DOMAIN"
echo "🚇 Tunnel: $TUNNEL_NAME"
echo "🆔 Tunnel ID: $TUNNEL_ID"
echo ""
echo "Next steps:"
echo "1. Set your AUTH_PASS: export AUTH_PASS=your_secure_password"
echo "2. Start with Cloudflare: ./start-cloudflare.sh"
echo ""
echo "Your application will be accessible at: https://$DOMAIN"