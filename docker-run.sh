#!/bin/bash

# Docker deployment script for Slipstream

# Check if AUTH_PASS is set
if [ -z "$AUTH_PASS" ]; then
    echo "ERROR: AUTH_PASS environment variable must be set"
    echo "Example: export AUTH_PASS=your_secure_password"
    exit 1
fi

# Generate session secret if not provided
if [ -z "$SESSION_SECRET" ]; then
    export SESSION_SECRET=$(openssl rand -hex 64)
    echo "Generated SESSION_SECRET: $SESSION_SECRET"
fi

# Create necessary directories
mkdir -p uploads logs

# Set permissions
chmod 755 uploads
chmod 755 logs

echo "Starting Slipstream with Docker..."
echo "Authentication: admin / [PROTECTED]"
echo "Access: http://localhost:3000"

# Start with docker-compose
docker-compose up -d

# Show logs
docker-compose logs -f