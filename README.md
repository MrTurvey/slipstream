# Slipstream - File Transfer / Data Exfiltrator

A web application for data exfiltration in secure internet enabled environments.

## ✨ Features

- **🌐 Cloudflare Tunnel**: Optional integration for secure remote access
- **🐳 Docker Ready**: Single container deployment with cloudflared included
- **🗂️ File Management**: Upload, download, move, organize files and folders
- **📋 Clipboard Support**: Paste text and images directly from clipboard

## 🚀 Local Install and Setup

### Native Node.js

```bash
# Clone the repository
git clone https://github.com/MrTurvey/slipstream.git
cd slipstream

# Install dependencies
npm install

# Configure environment (edit .env file)
# Set AUTH_PASS=your_secure_password

# Linux/macOS
chmod +x start.sh
./start.sh

# Windows
start.bat
```
### 🛠️ Configuration

#### Environment Variables (.env file)

```bash
# Security Configuration
AUTH_USER=admin                    # Username (default: admin)
AUTH_PASS=changeme123             # Password (CHANGE REQUIRED)
SESSION_SECRET=generate_random    # Session encryption key

# File Upload Configuration  
MAX_FILE_SIZE=104857600           # Max file size in bytes (100MB)

# Server Configuration
PORT=3000                         # Server port
NODE_ENV=production              # Environment mode

# Cloudflare Tunnel (optional)
CLOUDFLARE_TUNNEL_TOKEN=          # Your Cloudflare tunnel token

# HTTPS Configuration (optional)
HTTPS=false                       # Enable HTTPS
SSL_KEY=                         # Path to SSL private key
SSL_CERT=                        # Path to SSL certificate
```

**Important**: Docker environment variables take precedence over .env file values.

## 🚀 Docker Install and Setup


### Option 1: Docker - No Cloudflared

```bash
# Clone and build
git clone https://github.com/MrTurvey/slipstream.git
cd slipstream

# Build container
docker build -t slipstream .

# Run with environment variables
docker run -d \
  -p 3000:3000 \
  -e AUTH_PASS=your_secure_password \
  -e SESSION_SECRET=your_random_secret \
  -v $(pwd)/uploads:/app/uploads \
  --name slipstream \
  slipstream
```

### Option 2: Docker with Cloudflared

```bash
# Run with Cloudflare Tunnel token
docker run -d \
  -p 3000:3000 \
  -e AUTH_PASS=your_secure_password \
  -e SESSION_SECRET=your_random_secret \
  -e CLOUDFLARE_TUNNEL_TOKEN=your_tunnel_token \
  -v $(pwd)/uploads:/app/uploads \
  --name slipstream \
  slipstream
```

## 🌐 Cloudflare Tunnel Setup

1. **Setup cloudflared Account**:
   - Go to https://one.dash.cloudflare.com and setup a team name
   - Networks > Tunnels > Create a Tunnel
   - Select Cloudflared
   - Enter a tunnel name, click next, note Cloudflared token "eyJhIjo...."
   - Set public hostname (reqires a domain to be active in your Cloudflare account)
      - Service Type = HTTP
      - URL = Docker IP:3000

2. **Add token to .env file or use as part of the docker commands**:

5. **Start application** - tunnel will start automatically
6. **Browse** to your domain as configured in Cloudflare 

## 📊 Misc Docker Management

```bash
# Build image
docker build -t slipstream .

# View logs
docker logs slipstream

# Stop container
docker stop slipstream
```

## 🚨 Troubleshooting

### Common Issues

1. **"AUTH_PASS not set"**: Edit .env file and set AUTH_PASS to a secure password
2. **"Session secret required"**: Set SESSION_SECRET in .env to a random string
3. **Upload fails**: Check file size restrictions in .env
4. **Permission denied**: Ensure upload directory has correct permissions

### Logs
```bash
# Native deployment
./start.sh    # Logs shown in terminal

# Docker deployment  
docker logs slipstream
```

## 🔗 Access

After starting:
- **Local**: http://localhost:3000
- **With Tunnel**: Access via your Cloudflare tunnel URL
- **Username**: admin (or your AUTH_USER value)
- **Password**: Your AUTH_PASS value