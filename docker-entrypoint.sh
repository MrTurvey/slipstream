#!/bin/sh

# Ensure uploads directories exist and have correct permissions
mkdir -p /app/uploads/pasted /app/uploads/bin 2>/dev/null || true

# Try to set permissions (will work if we have the rights)
chmod 755 /app/uploads 2>/dev/null || true
chmod 755 /app/uploads/pasted 2>/dev/null || true  
chmod 755 /app/uploads/bin 2>/dev/null || true

# Start the application
exec "$@"