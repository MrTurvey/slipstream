#!/bin/bash

# GitHub Preparation Script for Slipstream

echo "🧹 Preparing Slipstream for GitHub..."
echo "===================================="

# Remove sensitive or unnecessary files
echo "Removing sensitive/unnecessary files..."

# Remove node_modules if it exists
if [ -d "node_modules" ]; then
    rm -rf node_modules
    echo "✅ Removed node_modules/"
fi

# Remove any uploaded files but keep directory structure
find uploads -type f ! -name ".gitkeep" -delete
echo "✅ Cleaned uploads directory"

# Remove any log files
rm -f *.log
rm -rf logs
echo "✅ Removed log files"

# Remove any environment files
rm -f .env .env.local .env.production .env.development
echo "✅ Removed environment files"

# Remove Cloudflare credentials if they exist
rm -rf tunnel-credentials .cloudflared
echo "✅ Removed Cloudflare credentials"

# Make scripts executable
chmod +x *.sh
echo "✅ Made shell scripts executable"

echo ""
echo "✅ GitHub preparation complete!"
echo ""
echo "Safe to upload files:"
echo "===================="
ls -la | grep -v "^total" | awk '{print $9}' | grep -v "^$" | sort

echo ""
echo "Files that will be IGNORED by git:"
echo "=================================="
echo "- node_modules/ (will be installed via npm install)"
echo "- uploads/* (except .gitkeep files)"
echo "- .env files (users create their own)"
echo "- tunnel-credentials/ (created during setup)"
echo "- *.log files"
echo ""
echo "🚀 Ready for: git add . && git commit && git push"