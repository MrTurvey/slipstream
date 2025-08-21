# slipstream - File Transfer & Data Exfiltrator

A web application for data exfiltration in secure internet enabled environments.

## ✨ Features

- **🌐 Cloudflare Tunnel**: Optional integration for secure remote access that may bypass web proxies
- **🐳 Docker Ready**: Single container deployment with cloudflared included
- **🗂️ File Management**: Upload, download, move, organize files and folders
- **📋 Clipboard Support**: Paste text and images directly from clipboard
- **🔍 Search & Sort**: Search files by name, sort by name/date/size/type
- **📦 Bulk Operations**: Download multiple files as ZIP, bulk move and delete
- **🎨 Dark/Light Theme**: Toggle between themes with persistent preference

## 🖥️ Preview

![alt text](preview.png)

## 🚀 Local Install and Setup (Windows/Linux/MacOS)

### Native Node.js
Host slipstream locally and  have it only accessible via your local network or add a Cloudflared key to serve it remotely.
- **Requires Node.js**: Version 14 or higher
```bash
# Clone the repository
git clone https://github.com/MrTurvey/slipstream.git
cd slipstream

# Install dependencies
npm install

#Configure environment (edit .env file)
Set AUTH_PASS=secure_password
Set SESSION_SECRET=secure_string
DISABLE_AUTH=true #when using something better than Basic Auth e.g cloudflare access 
CLOUDFLARE_TUNNEL_TOKEN= #see below section on how to get a key

# Linux/macOS start script
chmod +x start.sh
./start.sh

# Windows start script
start.bat
```
### 🛠️ Detailed Configuration

#### Environment Variables (.env file)

```bash
# Security Configuration
AUTH_USER=admin                   # Username (default: admin)
AUTH_PASS=changeme123             # Password (CHANGE REQUIRED)
DISABLE_AUTH=false                # Set to 'true' to disable basic auth if you're using something better
SESSION_SECRET=generate_random    # Session encryption key

# File Upload Configuration  
MAX_FILE_SIZE=104857600           # Max file size in bytes (100MB)

# Server Configuration
PORT=3000                         # Server port
NODE_ENV=production               # Environment mode

# Cloudflare Tunnel (optional)
CLOUDFLARE_TUNNEL_TOKEN=          # Your Cloudflare tunnel token, see below section on how to get a key

# HTTPS Configuration (optional)
HTTPS=false                       # Enable HTTPS
SSL_KEY=                          # Path to SSL private key
SSL_CERT=                         # Path to SSL certificate
```

**Important**: Docker environment variables take precedence over .env file values.

## 🚀 Docker Install and Setup
Host slipstream via Docker and have it accessible via your Docker network or add a Cloudflared key to serve it remotely.
- **Requires Docker**: for building and hosting

### Option 1: Docker - No Cloudflared

```bash
# Clone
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
#### Example with more variables from the .env file:
```
  docker run -d \
    -p 3000:3000 \
    -e AUTH_USER=myuser \
    -e AUTH_PASS=secure_password \
    -e DISABLE_AUTH=false \
    -e SESSION_SECRET=random_secret \
    -e MAX_FILE_SIZE=209715200 \
    -e CLOUDFLARE_TUNNEL_TOKEN=your_token \
    -v $(pwd)/uploads:/app/uploads \
    --name slipstream \
    slipstream
```

## 🌐 Cloudflare Tunnel Setup
A cloudflared binary is required to be downloaded and renamed to cloudflared.exe or cloudflared, platform dependant.

Binaries are included in the repo, but they may be outdated.

You will also need a Cloudflare account and to setup Cloudflared (This is free)

### Cloudflared Tunnel Dashboard Setup

1. **Setup Cloudflare Account & Team**:
   - Go to https://one.dash.cloudflare.com and setup a team name
   - Navigate to **Networks > Tunnels > Create a Tunnel**
   - Select **Cloudflared**
   - Enter a tunnel name (e.g slipstream), click **Save tunnel**

2. **Get Tunnel Token**:
   - Copy the tunnel token (starts with "eyJhIjo....")
   - **DO NOT run the installation command** - Slipstream handles this automatically

3. **Configure Public Hostname**:
   - Set public hostname (requires a domain active in your Cloudflare account)
   - **Service Type**: HTTP
   - **URL**: localhost:3000 (or your configured PORT)
   - Save the tunnel configuration

6. **Access Methods**:
   - **Local**: http://localhost:3000 
   - **Via Cloudflared Tunnel**: https://example.com (as configured in Cloudflare)
   - **Via Cloudflared Team URL**  <team_name>.cloudflareaccess.com (requires CF app launcher setup)



### How It Works

- When `CLOUDFLARE_TUNNEL_TOKEN` is set in .env, the start scripts Cloudflared automatically:
  1. Check if `cloudflared` is installed and accessible
  2. Start the tunnel in background pointing to your local server
  3. Continue starting the main application
- **No manual tunnel management needed** - it's fully integrated 

### Up to date binaries

   ```bash
   # Windows - Download cloudflared-windows-amd64.exe from:
    https://github.com/cloudflare/cloudflared/releases
    Rename cloudflared.exe and add to your PATH or add to the project directory
   
   # Linux/macOS -  Download cloudflared-linux-386 from:
    https://github.com/cloudflare/cloudflared/releases
    Rename cloudflared and add to your PATH or add to the project directory
    Make sure to make it executable: chmod +x cloudflared
   ```

## 🚨 Troubleshooting

### Common Issues

1. **"AUTH_PASS not set"**: Edit .env file and set AUTH_PASS to a secure password
2. **"Session secret required"**: Set SESSION_SECRET in .env to a random string
3. **Upload fails**: Check file size restrictions in .env (MAX_FILE_SIZE)
4. **Permission denied**: Ensure upload directory has correct permissions
5. **Paste not working**: Check browser clipboard permissions
6. **App not loading fully via cloudflare URL**: Go to your CF domain settings and disable/lower caching rules 

### Logs
```bash
# Native deployment
./start.sh    # Logs shown in terminal

# Docker deployment  
docker logs slipstream
```

## 🔗 Access

With Cloudflared
- **Local**: http://localhost:3000
- **Via Cloudflared Tunnel**: https://example.com (as configured in Cloudflare)
- **Via Cloudflared Team URL**  <team_name>.cloudflareaccess.com (requires CF app launcher setup)

Without Cloudflared
- **Local**: http://localhost:3000
- **Local Network** http://Local_IP:3000

